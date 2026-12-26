import { describe, expect, test } from 'bun:test';

import type { Conversation, ConversationLine, CoreEvent } from '../src/core';
import { buildThread } from '../src/overseer';
import { applyTalk, type Talk, TalkFeed } from '../src/overseerFeed';
import { CoreClient } from '../src/rpc';
import { random, tick } from './fakeCore';

const talking = (id: string, over: Partial<Conversation> = {}): Conversation => ({
  id,
  agent: 'claude',
  state: 'idle',
  turns: 0,
  createdAtMs: 1,
  updatedAtMs: 1,
  ...over,
});

const line = (n: number, text = `line ${n}`): ConversationLine => ({
  n,
  role: 'assistant',
  text,
  delivered: true,
  atMs: n,
});

const said = (conversation: string, l: ConversationLine): CoreEvent => ({
  seq: 1,
  type: 'overseer.line',
  conversation,
  line: l,
});

/** The Overseer's side of a core, and its link a step at a time. */
class Mac {
  conversations: Conversation[] = [];
  lines = new Map<string, ConversationLine[]>();
  items: { item: string }[] = [];
  calls: string[] = [];
  private now = 1;
  private inbox: string[] = [];
  private events: object[] = [];
  private out: string[] = [];
  readonly client = new CoreClient({ send: (t) => this.inbox.push(t) });

  private emit(type: string, data: object) {
    this.events.push({ seq: 1, type, ...data });
  }

  change(id: string, over: Partial<Conversation> = {}) {
    // Two changes may fall in the same millisecond.
    this.now += this.now % 3 === 0 ? 0 : 1;
    const at = this.conversations.findIndex((c) => c.id === id);
    const next = {
      ...(this.conversations[at] ?? talking(id)),
      ...over,
      updatedAtMs: this.now,
    };
    if (at === -1) this.conversations.push(next);
    else this.conversations[at] = next;
    this.emit('overseer.changed', { conversation: next });
    this.now++;
  }

  say(id: string) {
    const lines = this.lines.get(id) ?? [];
    const next = line(lines.length + 1);
    this.lines.set(id, [...lines, next]);
    this.emit('overseer.line', { conversation: id, line: next });
  }

  private answer(method: string, p: { conversation?: string }): unknown {
    this.calls.push(method);
    if (method === 'overseer.conversations')
      return { conversations: this.conversations };
    if (method === 'overseer.attention')
      return { items: this.items, reviews: [] };
    if (method === 'overseer.say') {
      if (p.conversation === undefined) this.change('new');
      this.say(p.conversation ?? 'new');
      this.change(p.conversation ?? 'new', { state: 'thinking' });
      return this.conversations.find((c) => c.id === (p.conversation ?? 'new'));
    }
    if (method === 'overseer.end') {
      this.change(p.conversation!, { state: 'ended' });
      return {};
    }
    return {
      conversation: this.conversations.find((c) => c.id === p.conversation),
      lines: this.lines.get(p.conversation!) ?? [],
    };
  }

  serve() {
    const text = this.inbox.shift();
    if (text === undefined) return false;
    const { id, method, params } = JSON.parse(text);
    this.out.push(JSON.stringify({ id, result: this.answer(method, params) }));
    return true;
  }
  forward() {
    const event = this.events.shift();
    if (event === undefined) return false;
    this.out.push(JSON.stringify({ method: 'event', params: event }));
    return true;
  }
  deliver() {
    const text = this.out.shift();
    if (text === undefined) return false;
    this.client.receive(text);
    return true;
  }
  lose() {
    this.events = [];
  }
  async idle() {
    for (let still = 0; still < 6; ) {
      let moved = false;
      while (this.forward() || this.serve() || this.deliver()) moved = true;
      await tick();
      still = moved ? 0 : still + 1;
    }
  }
  /** What a phone opened now shows. */
  fresh(): Talk {
    const open = this.conversations
      .filter((c) => c.state !== 'ended')
      .sort((a, b) => b.updatedAtMs - a.updatedAtMs)[0];
    return {
      conversations: this.conversations,
      shown: open?.id ?? null,
      lines: open === undefined ? [] : (this.lines.get(open.id) ?? []),
    };
  }
}

async function opened() {
  const mac = new Mac();
  mac.change('c-1');
  for (let i = 0; i < 5; i++) mac.say('c-1');
  const feed = new TalkFeed(mac.client, () => {}, 0);
  mac.client.onEvent((e) => feed.push(e));
  void feed.refresh();
  await mac.idle();
  mac.calls = [];
  return { mac, feed };
}

describe('the Overseer’s conversation, kept by events', () => {
  test('a line is added from its event, and the lines are not read', async () => {
    const { mac, feed } = await opened();
    mac.change('c-1', { state: 'thinking' });
    mac.say('c-1');
    mac.say('c-1');
    await mac.idle();
    expect(feed.view.talk).toEqual(mac.fresh());
    expect(new Set(mac.calls)).toEqual(new Set(['overseer.attention']));
  });

  test('a line missing before it, or another conversation, is read', () => {
    const talk: Talk = {
      conversations: [talking('c-1')],
      shown: 'c-1',
      lines: [line(1)],
    };
    expect(applyTalk(talk, said('c-1', line(3)))).toBeUndefined();
    expect(applyTalk(talk, said('c-1', line(1)))).toBe(talk);
    expect(applyTalk(talk, said('c-2', line(9)))).toBe(talk);
    const newer = talking('c-2', { updatedAtMs: 5 });
    expect(
      applyTalk(talk, {
        seq: 1,
        type: 'overseer.changed',
        conversation: newer,
      })
    ).toBeUndefined();
  });

  test('an ask that comes with an event shows', async () => {
    const { mac, feed } = await opened();
    mac.items = [{ item: 'g-1' }];
    mac.change('c-1', { state: 'thinking' });
    await mac.idle();
    expect(feed.view.waiting).toEqual(mac.items as never);
  });

  test('what the person says shows once, without a read of the lines', async () => {
    const { mac, feed } = await opened();
    const done = feed.say('hi');
    await tick();
    mac.serve();
    while (mac.forward());
    await mac.idle();
    await done;
    expect(feed.view.talk).toEqual(mac.fresh());
    expect(mac.calls).toContain('overseer.say');
  });

  test('a line said with no events coming is read', async () => {
    const { mac, feed } = await opened();
    const done = feed.say('hi');
    await tick();
    mac.serve();
    mac.lose();
    await mac.idle();
    await done;
    expect(feed.view.talk).toEqual(mac.fresh());
  });

  test('after starting over, the next line opens a new conversation', async () => {
    const { mac, feed } = await opened();
    const ended = feed.end();
    await mac.idle();
    await ended;
    expect(feed.view.talk.shown).toBeNull();
    const done = feed.say('again');
    await mac.idle();
    await done;
    await mac.idle();
    expect(feed.view.talk).toEqual(mac.fresh());
    expect(buildThread(undefined, feed.view.talk.lines, [])).toHaveLength(1);
  });

  for (let seed = 1; seed <= 200; seed++)
    test(`any sequence, seed ${seed}`, async () => {
      const rnd = random(seed);
      const mac = new Mac();
      const feed = new TalkFeed(mac.client, () => {}, 0);
      mac.client.onEvent((e) => feed.push(e));
      void feed.refresh();
      for (let i = 0; i < 120; i++) {
        const step = rnd();
        const id = `c-${Math.floor(rnd() * 3)}`;
        if (step < 0.2 && mac.conversations.some((c) => c.id === id))
          mac.say(id);
        else if (step < 0.3)
          mac.change(id, {
            state: (['idle', 'thinking', 'ended'] as const)[
              Math.floor(rnd() * 3)
            ]!,
          });
        else if (step < 0.5) mac.forward();
        else if (step < 0.7) mac.serve();
        else if (step < 0.96) {
          mac.deliver();
          await tick();
        } else if (step < 0.98) {
          // Dropped events: what the hook does when told of it.
          mac.lose();
          void feed.refresh();
        } else await mac.idle();
      }
      await mac.idle();
      const want = mac.fresh();
      expect(feed.view.talk.conversations).toEqual(want.conversations);
      expect(feed.view.talk).toEqual(want);
    });
});
