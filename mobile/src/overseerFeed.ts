import type {
  Conversation,
  ConversationLine,
  CoreEvent,
  Waiting,
} from './core';
import { current } from './overseer';
import type { CoreClient } from './rpc';

// Keeps the Overseer tab's conversation current: read whole once, then each
// line added from the event that carries it. What waits on the person comes
// with no event of its own, so it is read again after any of the
// Overseer's. No React here, so tests drive it directly.

/** Every conversation, and the lines of the one the tab shows. */
export interface Talk {
  conversations: Conversation[];
  /** The conversation shown, by id: the newest open one, or none. */
  shown: string | null;
  lines: ConversationLine[];
}

export interface TalkView {
  talk: Talk;
  waiting: Waiting[];
  /** False until the first read has answered. */
  loaded: boolean;
  error: string | null;
}

export const NOTHING: TalkView = {
  talk: { conversations: [], shown: null, lines: [] },
  waiting: [],
  loaded: false,
  error: null,
};

const OVERSEER_EVENTS = new Set([
  'overseer.line',
  'overseer.changed',
  'overseer.flagged',
  'overseer.action',
]);

/** How long a burst of events collects before a read. */
const SETTLE_MS = 200;

const shownOf = (talk: Talk): string | null =>
  current(talk.conversations)?.id ?? null;

/** `talk` after an event, or undefined when it must be read again: another
 *  conversation is the one to show, or a line is missing. The same answer
 *  however often the event is applied. */
export function applyTalk(talk: Talk, event: CoreEvent): Talk | undefined {
  if (event.type === 'overseer.changed') {
    const now = event.conversation;
    if (typeof now !== 'object' || now === null) return undefined;
    const at = talk.conversations.findIndex((c) => c.id === now.id);
    const had = talk.conversations[at];
    if (had !== undefined && had.updatedAtMs > now.updatedAtMs) return talk;
    const conversations = talk.conversations.slice();
    conversations[at === -1 ? conversations.length : at] = now;
    const next = { ...talk, conversations };
    return shownOf(next) === talk.shown ? next : undefined;
  }
  if (event.type !== 'overseer.line' || event.conversation !== talk.shown)
    return talk;
  const line = event.line as ConversationLine | undefined;
  if (typeof line?.n !== 'number') return undefined;
  // Lines are numbered from 1 and never change or go.
  const last = talk.lines.at(-1)?.n ?? 0;
  if (line.n <= last) return talk;
  return line.n === last + 1
    ? { ...talk, lines: [...talk.lines, line] }
    : undefined;
}

export class TalkFeed {
  view: TalkView = NOTHING;
  /** For each read of the conversation in flight, the events since it. */
  private readonly reads = new Set<CoreEvent[]>();
  private timer: ReturnType<typeof setTimeout> | null = null;
  /** Whether the next read must be of the conversation too. */
  private whole = false;
  private stopped = false;

  constructor(
    private readonly client: Pick<CoreClient, 'call'>,
    private readonly onChange: (view: TalkView) => void,
    private readonly settleMs = SETTLE_MS
  ) {}

  push(event: CoreEvent): void {
    if (this.stopped || !OVERSEER_EVENTS.has(event.type)) return;
    for (const since of this.reads) since.push(event);
    const next = applyTalk(this.view.talk, event);
    if (next !== undefined) this.show({ talk: next });
    // A read in flight takes the event in itself, and says if it must.
    else if (this.reads.size === 0) this.whole = true;
    this.timer ??= setTimeout(() => {
      this.timer = null;
      void (this.whole ? this.refresh() : this.readWaiting());
    }, this.settleMs);
  }

  stop(): void {
    this.stopped = true;
    if (this.timer !== null) clearTimeout(this.timer);
  }

  /** Reads the conversations, the lines of the one to show and what waits. */
  async refresh(): Promise<void> {
    this.whole = false;
    const since: CoreEvent[] = [];
    this.reads.add(since);
    try {
      const [{ conversations }, attention] = await Promise.all([
        this.client.call('overseer.conversations', {}),
        this.client.call('overseer.attention', {}),
      ]);
      const open = current(conversations);
      let talk: Talk = { conversations, shown: open?.id ?? null, lines: [] };
      if (open !== undefined) {
        const read = await this.client.call('overseer.conversation', {
          conversation: open.id,
        });
        talk.lines = read.lines;
        talk = this.apply(talk, {
          seq: 0,
          type: 'overseer.changed',
          conversation: read.conversation,
        });
      }
      // They may have come before the answers or tell of what came after.
      for (const event of since) talk = this.apply(talk, event);
      this.show({ talk, waiting: attention.items, error: null });
      if (this.whole && !this.stopped && this.timer === null)
        this.timer = setTimeout(() => {
          this.timer = null;
          void this.refresh();
        }, this.settleMs);
    } catch (err) {
      this.show({ error: err instanceof Error ? err.message : String(err) });
    } finally {
      this.reads.delete(since);
      this.show({ loaded: true });
    }
  }

  /** Reads what waits on the person, and nothing else. */
  async readWaiting(): Promise<void> {
    try {
      const { items } = await this.client.call('overseer.attention', {});
      this.show({ waiting: items, error: null });
    } catch (err) {
      this.show({ error: err instanceof Error ? err.message : String(err) });
    }
  }

  /** Says a line. Its own event shows it; without one it is read. */
  async say(text: string): Promise<void> {
    const { shown, lines } = this.view.talk;
    const said = await this.client.call('overseer.say', {
      text,
      ...(shown === null ? {} : { conversation: shown }),
    });
    const now = this.view.talk;
    if (now.shown !== said.id || now.lines.length <= lines.length)
      await this.refresh();
  }

  /** Ends the conversation shown. */
  async end(): Promise<void> {
    const { shown } = this.view.talk;
    if (shown === null) return;
    await this.client.call('overseer.end', { conversation: shown });
    const { talk } = this.view;
    if (talk.shown !== shown) return;
    const conversations = talk.conversations.filter((c) => c.id !== shown);
    this.show({ talk: { conversations, shown: null, lines: [] } });
  }

  private apply(talk: Talk, event: CoreEvent): Talk {
    const next = applyTalk(talk, event);
    if (next === undefined) this.whole = true;
    return next ?? talk;
  }

  private show(change: Partial<TalkView>): void {
    if (this.stopped) return;
    this.view = { ...this.view, ...change };
    this.onChange(this.view);
  }
}
