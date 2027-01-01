// The Overseer: the open conversation and its composer. Calls as the GPUI mod
// made them: overseer.open (with the chosen model) when none is open,
// overseer.say, overseer.end for a new one, overseer.willing to turn it on.
// What waits on you is Coming in, at the sidebar's top (panels/comingin); your
// follow-ups and the runs going out are the right column (panels/goingout).
import { invoke } from '@tauri-apps/api/core';
import {
  ArrowDownIcon,
  CheckIcon,
  ChevronRightIcon,
  CircleAlertIcon,
  EyeIcon,
  FileIcon,
  FlagIcon,
  PanelRightIcon,
  RotateCwIcon,
  ShieldQuestionIcon,
  SparklesIcon,
  SquarePenIcon,
  WrenchIcon,
} from 'lucide-react';
import { Fragment, memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';

import { AskCard } from '@/components/AskCard';
import { askView, isAsk } from '@/components/asks';
import { answer, AttentionCard, type Refs, SubjectLink, useNamer } from '@/components/attention';
import { returnToMessageBox } from '@/components/message-box';
import { StopButton } from '@/components/StopRun';
import { RunContext, type RunFrom } from '@/components/run-context';
import { IdMarkdown, LinkedText, useNamed } from '@/components/IdText';
import { useLinking } from '@/components/links';
import { ProjectMark } from '@/components/project-color';
import { call, inTauri, type Item, type Line, useCoreState, useOverseer, useProjects } from '@/core/store';
import { keepSame } from '@/lib/same';
import { clearOffer, notNow, useOffer } from '@/onboarding/offer';
import { cn } from '@/lib/utils';
import { clientName, legacyLive, SESSION_STATE } from '@/lib/names';
import { runInPanel } from '@/panels/terminal/open';
import { show, usePanelArgs } from '@/shell/nav';
import { Alert, AlertDescription, AlertTitle } from '@/ui/alert';
import { PanelHeader } from '@/shell/layout';
import { useFrame } from '@/shell/frame';
import {
  choiceForConversation,
  choiceOf,
  offeredWith,
  openParams,
  storeChoice,
  storedChoice,
} from '@/shell/overseer-choice';
import { IconButton } from '@/ui/ai/icon-button';
import { Pill, PillButton } from '@/ui/ai/pill';
import { type PromptBarAttachment, type PromptBarHandle, PromptBar } from '@/ui/ai/prompt-bar';
import { ShimmerLabel } from '@/ui/ai/shimmer';
import { StreamingCaret } from '@/ui/ai/streaming-text';
import { Button } from '@/ui/button';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/ui/tooltip';

import { admit, isImage, mimeOf, toBase64 } from './attach';
import type { Brief } from './brief';
import { BriefCard } from './BriefCard';
import { type Exchange, exchangeOf, foldAnswer } from './delegation';
import { HistoryMenu, openScope, ScopeMenu } from './Scope';
import { offered } from './replies';
import { useShown } from './shown';
import { type Tidied, tidy } from './tidy';
import { stepsLine } from './tools';
import { firstWords, type MessageState, messageStates, retryHow } from './turn';
import { watchFired } from './watch';

const STARTERS = ['What needs me?', 'Plan a milestone', 'What blocks the release?', 'What landed today?'];

/** A file a person attached to a line, as the core saved it. */
type Attachment = NonNullable<Line['attachments']>[number];

type Entry =
  | { key: string; kind: 'you'; n: number; delivered: boolean; text: string; files: Attachment[]; at: number }
  | {
      key: string;
      kind: 'says' | 'flag' | 'quiet' | 'error';
      text: string;
      at: number;
      writing?: boolean;
    }
  | { key: string; kind: 'card'; refs: Refs; at: number }
  | { key: string; kind: 'brief'; brief: Brief; at: number }
  | { key: string; kind: 'watch'; head: string; output: string; at: number }
  | { key: string; kind: 'ask'; x: Exchange; at: number }
  | { key: string; kind: 'steps'; steps: { name: string; refused: boolean }[]; at: number };

/** The log's lines as entries, as the GPUI mod reads them (`entries` in
 *  defaults/mods/overseer/main.js), with runs of tool calls joined into one row. */
/** Whether a line is an agent's sign-in failing, which the banner says once. */
export const signInFailed = (text: string) =>
  /not logged in|failed to authenticate|please run \/login|invalid api key|authentication_error/i.test(text);

/** The core's notes about the Overseer's own asks (`asked a person (m-…): …`,
 *  `Bash: a person answered approve`): the pinned ask card says these. */
export const askNote = (text: string) => /^(?:System: )?(?:asked a person\b|\S+: a person answered \w)/.test(text);

/** `hidden`: lines said elsewhere (an error under the message it failed). */
export function entries(
  lines: Tidied<Line>[],
  main = true,
  hidden: ReadonlySet<number> = new Set()
): Entry[] {
  const out: Entry[] = [];
  const asks: Exchange[] = [];
  const step = (key: string, at: number, name: string, refused = false) => {
    const last = out.at(-1);
    if (last?.kind === 'steps') last.steps.push({ name, refused });
    else out.push({ key, kind: 'steps', at, steps: [{ name, refused }] });
  };
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    // How a command went is on the block it was run from.
    if (l.role === 'command') continue;
    if (hidden.has(l.n) || (l.role !== 'user' && askNote(l.text))) continue;
    const key = `l-${l.n}`;
    const x = exchangeOf(l, main);
    if (x) {
      asks.push(x);
      out.push({ key, kind: 'ask', x, at: l.atMs });
      continue;
    }
    if (l.role === 'answer') {
      if (!foldAnswer(asks, l)) out.push({ key, kind: 'says', text: l.text, at: l.atMs });
      continue;
    }
    if (l.role === 'brief') {
      const brief = l.refs?.brief;
      out.push(brief ? { key, kind: 'brief', brief, at: l.atMs } : { key, kind: 'says', text: l.text, at: l.atMs });
    } else if (l.role === 'watch') out.push({ key, kind: 'watch', ...watchFired(l.text), at: l.atMs });
    else if (l.role === 'user')
      out.push({ key, kind: 'you', n: l.n, delivered: l.delivered, text: l.text, files: l.attachments ?? [], at: l.atMs });
    else if (l.role === 'report') {
      if (l.refs) out.push({ key, kind: 'card', refs: l.refs, at: l.atMs });
      else if (legacyLive(l.text)) out.push({ key, kind: 'flag', text: l.text, at: l.atMs });
    } else if ((l.role === 'error' || l.role === 'assistant') && signInFailed(l.text)) continue;
    else if (l.role === 'error') {
      // The same failure again is one line, not one per turn.
      const last = out.at(-1);
      if (last?.kind === 'error' && last.text === l.text) continue;
      out.push({ key, kind: 'error', text: l.text, at: l.atMs });
    } else if (l.role === 'tool' || /^mcp__\w+ /.test(l.text)) {
      const name = (/^(\S+)/.exec(l.text)?.[1] ?? l.text).replace(/^mcp__[^_]+__/, '');
      const next = lines[i + 1];
      if (next && next.role !== 'user' && next.text.startsWith(`${name} said: `)) i++;
      // An ask shows as its exchange, not as a step too. A refused call
      // (`tidy` marked it) is a quiet "not allowed".
      if (name !== 'overseer_ask' || l.refused) step(key, l.atMs, name, l.refused === true);
    } else if (l.role === 'refusal') {
      // A refusal no call line matched: its own quiet step.
      step(key, l.atMs, l.text, true);
    } else if (/^[\w.]+ said: [{[]/.test(l.text)) {
      if (l.text.startsWith('overseer_ask said: ')) continue;
      step(key, l.atMs, l.text.slice(0, l.text.indexOf(' said: ')));
    } else if (l.role === 'assistant') out.push({ key, kind: 'says', text: l.text, at: l.atMs });
    else if (!/started/i.test(l.text))
      out.push({ key, kind: 'quiet', text: l.text.replace(/^System: /, ''), at: l.atMs });
  }
  // A task's newer card of the same kind replaces its older ones.
  const seen = new Set<string>();
  return out
    .reverse()
    .filter((e) => {
      if (e.kind !== 'card' || !e.refs.task) return true;
      const k = `${e.refs.kind}:${e.refs.task}`;
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    })
    .reverse();
}

/** A fired watch: one quiet line, opening to what it saw. */
function WatchLine({ head, output }: { head: string; output: string }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="self-stretch text-[12px]">
      <button
        type="button"
        aria-expanded={open}
        disabled={!output}
        onClick={() => setOpen((o) => !o)}
        className="text-muted-foreground font-book hover:bg-surface-hover rounded-control -mx-1.5 flex w-[calc(100%+12px)] items-center gap-1.5 px-1.5 py-0.5 text-left"
      >
        <EyeIcon className="size-3 shrink-0" />
        <span className="min-w-0 truncate">{head}</span>
      </button>
      {open && output && (
        <pre className="border-border text-muted-foreground ml-[7px] max-h-40 overflow-auto border-l py-1 pl-3 font-mono text-[11px] whitespace-pre-wrap">
          {output}
        </pre>
      )}
    </div>
  );
}

const time = (ms: number) => new Date(ms).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

/** Where an ask stood in the conversation, while the pinned card answers it. */
function AskedLine({ it }: { it: Item }) {
  return (
    <div className="text-state-waiting font-book flex items-center gap-1.5 self-start text-[12px]">
      <ShieldQuestionIcon aria-hidden className="size-3.5 shrink-0" />
      <span className="text-foreground">{askView(it).title}</span>
      <span className="text-muted-foreground">· answer it below</span>
    </div>
  );
}

/** What became of a message, right under it. Never nothing while it waits. */
function MessageStatus({
  state,
  last,
  gate,
  onRetry,
}: {
  state: MessageState | undefined;
  /** Whether this is the newest message: only it says Answered. */
  last: boolean;
  /** The ask the turn waits on, when it is in Needs you. */
  gate: Item | null;
  onRetry: () => Promise<unknown>;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ask = useRef<HTMLDivElement>(null);
  if (!state) return null;
  const retry = (label: string) => (
    <Button
      size="xs"
      variant="secondary"
      className="h-5"
      disabled={busy}
      onClick={() => {
        setBusy(true);
        setError(null);
        onRetry()
          .catch((e) => setError(String((e as { message?: string })?.message ?? e)))
          .finally(() => setBusy(false));
      }}
    >
      <RotateCwIcon /> {label}
    </Button>
  );
  const row = 'font-book flex flex-wrap items-center justify-end gap-1.5 self-end text-[12px] -mt-1.5';
  switch (state.kind) {
    case 'answered':
      return last ? (
        <div className={cn(row, 'text-muted-foreground')}>
          <CheckIcon className="size-3" /> Answered
        </div>
      ) : null;
    case 'sent':
      return <ShimmerLabel className={cn(row, 'text-[12px]')}>Sending…</ShimmerLabel>;
    case 'queued':
      return <div className={cn(row, 'text-muted-foreground')}>Goes when the current reply finishes</div>;
    case 'thinking':
      return <ShimmerLabel className={cn(row, 'text-[12px]')}>The Overseer is thinking…</ShimmerLabel>;
    case 'waiting':
      return (
        <div ref={ask} className={cn(row, 'text-state-waiting')}>
          <ShieldQuestionIcon className="size-3.5" />
          <span className="text-foreground">Waiting for you: {gate ? askView(gate).title : 'an answer'}</span>
          {gate && (
            <StopButton
              className="h-5"
              stop={() => {
                returnToMessageBox(ask.current);
                return answer(gate.item, 'deny');
              }}
            />
          )}
        </div>
      );
    case 'failed':
      return (
        <div className={cn(row, 'text-state-failed')}>
          <CircleAlertIcon className="size-3.5" />
          <span>{state.failure.words}</span>
          {state.failure.kind !== 'signed-out' && retry('Try again')}
          {error && <span className="basis-full text-right">Not sent: {error}</span>}
        </div>
      );
    case 'unanswered':
      return (
        <div className={cn(row, 'text-muted-foreground')}>
          <CircleAlertIcon className="text-state-waiting size-3.5" />
          Not answered yet
          {retry('Retry')}
          {error && <span className="text-state-failed basis-full text-right">Not sent: {error}</span>}
        </div>
      );
  }
}

/** A care report: a session that holds a task went quiet, waits or finished. */
function SessionReport({ refs }: { refs: Refs }) {
  const subject = useNamer()({ ...refs });
  return (
    <div className="text-state-waiting flex items-start gap-2 self-stretch text-[13px]">
      <FlagIcon className="mt-[3px] size-3.5 shrink-0" />
      <p className="font-book text-foreground">
        <SubjectLink subject={subject} /> {SESSION_STATE[refs.state ?? ''] ?? refs.state}.
      </p>
    </div>
  );
}

/** Main and a project's Overseer talking, in one line: `→ web: rebase APP-3`
 *  in Main, `← Main: rebase APP-3` in the project. Opens to the reply and a
 *  way to the other conversation. */
function Ask({ x, onOpen }: { x: Exchange; onOpen?: (conversation: string) => void }) {
  const projects = useProjects();
  const text = useNamed(x.text);
  const [open, setOpen] = useState(false);
  const name = x.side === 'from' ? 'Main' : (projects.find((p) => p.id === x.project)?.name ?? 'A project');
  const waiting = x.side === 'to' && x.reply === null;
  return (
    <div className="self-stretch text-[13px]">
      <div className="hover:bg-surface-hover rounded-control -mx-1.5 flex w-[calc(100%+12px)] items-center gap-1.5 px-1.5 py-0.5">
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen((o) => !o)}
          className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
        >
          <ChevronRightIcon className={cn('text-muted-foreground size-3 shrink-0 transition-transform', open && 'rotate-90')} />
          <span className="text-muted-foreground shrink-0">{x.side === 'to' ? '→' : '←'}</span>
          {x.side === 'to' && <ProjectMark id={x.project} />}
          <span className="shrink-0 font-medium">{name}:</span>
          <span className="font-book min-w-0 truncate">{text}</span>
          {waiting && <ShimmerLabel className="ml-auto shrink-0 text-[12px]">Working</ShimmerLabel>}
        </button>
        {/* Stops the project's turn: its conversation ends (History can continue it). */}
        {waiting && x.conversation && (
          <StopButton className="h-5 shrink-0" stop={() => call('overseer.end', { conversation: x.conversation! })} />
        )}
      </div>
      {open && (
        <div className="border-border ml-[7px] flex flex-col gap-1.5 border-l py-1 pl-3">
          {/* The row above shows a short ask whole; only a long one repeats here. */}
          {x.text.length > 90 && <p className="font-book whitespace-pre-wrap"><LinkedText text={x.text} /></p>}
          {x.reply !== null && <IdMarkdown content={x.reply} />}
          {x.conversation && onOpen && (
            <Button size="xs" variant="ghost" className="-ml-2 self-start" onClick={() => onOpen(x.conversation!)}>
              Open {name}
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

// An attached image's bytes, read once per path for the page's life: the
// app reads them from the core's folder (`overseer_attachment`), since the
// core answers no bytes. `null` when it cannot (outside the app, or gone).
const images = new Map<string, Promise<string | null>>();
function imageUrl(path: string, mime: string): Promise<string | null> {
  let url = images.get(path);
  if (url === undefined) {
    url = inTauri
      ? invoke<ArrayBuffer>('overseer_attachment', { path })
          .then((bytes) => URL.createObjectURL(new Blob([bytes], { type: mime })))
          .catch(() => null)
      : Promise.resolve(null);
    images.set(path, url);
  }
  return url;
}

/** A file sent with a line: an image as its thumbnail once read, anything
 *  else (or an image that cannot be read) as a named chip. */
function SentFile({ a }: { a: Attachment }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!isImage(a.mime)) return;
    let live = true;
    void imageUrl(a.path, a.mime).then((u) => live && setUrl(u));
    return () => {
      live = false;
    };
  }, [a.path, a.mime]);
  return url !== null ? (
    <img
      src={url}
      alt={a.name}
      title={a.name}
      className="rounded-control shadow-hairline max-h-40 max-w-60 object-contain"
    />
  ) : (
    <Pill title={a.name}>
      <FileIcon aria-hidden className="size-3" />
      <span className="max-w-48 min-w-0 truncate">{a.name}</span>
    </Pill>
  );
}

/** A plain line with its known ids read as names. */
function Named({ text }: { text: string }) {
  return <>{useNamed(text)}</>;
}

/** A run of tool calls as one muted line: what it did, then its lookups as a
 *  count (each phrase in the hover). */
function Steps({ steps }: { steps: { name: string; refused: boolean }[] }) {
  const { did, failed, checked, all } = stepsLine(steps.map((s) => ({ name: s.name, failed: s.refused })));
  const refused = failed.length > 0 ? `${failed.join(', ')} not allowed` : null;
  return (
    <div title={all} className="text-muted-foreground font-book flex items-center gap-1.5 self-start text-[12px]">
      <WrenchIcon aria-hidden className="size-3 shrink-0" />
      {[...did, checked, refused].filter(Boolean).join(' · ')}
    </div>
  );
}

const Row = memo(function Row({
  e,
  live,
  speaks = false,
  talk,
  over = false,
  scope = null,
  onOpen,
}: {
  e: Entry;
  /** For a card: what waits on it now (`useLiveItems`), or null once answered. */
  live?: Item | null;
  /** The Overseer's first words since you spoke: its mark goes beside them. */
  speaks?: boolean;
  /** The conversation, whose commands can be run; left out while the words are still being written. */
  talk?: string;
  /** Whether it ended: then nobody hears how a command went. */
  over?: boolean;
  scope?: string | null;
  onOpen?: (conversation: string) => void;
}) {
  const text = e.kind === 'says' ? e.text : null;
  const from = useMemo<RunFrom | null>(
    () =>
      talk !== undefined && text !== null
        ? { message: `${talk}/${e.key}`, conversation: over ? null : talk, scope, text }
        : null,
    [talk, over, scope, text, e.key]
  );
  switch (e.kind) {
    case 'ask':
      return <Ask x={e.x} onOpen={onOpen} />;
    case 'card': {
      if (e.refs.kind === 'session') return <SessionReport refs={e.refs} />;
      // An ask waiting now is the pinned card above the composer; here it is one line.
      if (live && isAsk(live)) return <AskedLine it={live} />;
      return <AttentionCard refs={e.refs} live={live ?? null} at={e.at} />;
    }
    case 'brief':
      return <BriefCard brief={e.brief} />;
    case 'watch':
      return <WatchLine head={e.head} output={e.output} />;
    case 'you':
      return (
        <div title={time(e.at)} className="flex max-w-[80%] flex-col items-end gap-1.5 self-end">
          {e.files.length > 0 && (
            <ul aria-label="Attachments" className="flex flex-wrap justify-end gap-1.5">
              {e.files.map((a) => (
                <li key={a.path}>
                  <SentFile a={a} />
                </li>
              ))}
            </ul>
          )}
          {e.text !== '' && (
            <div className="bg-you-tint rounded-card font-book px-3 py-1.5 text-[13px] whitespace-pre-wrap">
              <LinkedText text={e.text} />
            </div>
          )}
        </div>
      );
    case 'says':
      return (
        <div title={time(e.at)} className="relative self-stretch">
          {speaks && (
            <span
              role="img"
              aria-label="The Overseer"
              className="bg-overseer-tint text-overseer absolute top-0 -left-7 flex size-5 items-center justify-center rounded-[6px]"
            >
              <SparklesIcon className="size-3" />
            </span>
          )}
          <RunContext value={from}>
            <IdMarkdown content={e.text} />
          </RunContext>
          {e.writing && <StreamingCaret />}
        </div>
      );
    case 'steps':
      return <Steps steps={e.steps} />;
    case 'flag':
      return (
        <div className="text-state-waiting flex items-start gap-2 self-stretch text-[13px]">
          <FlagIcon className="mt-[3px] size-3.5 shrink-0" />
          <p className="font-book text-foreground">
            <Named text={e.text} />
          </p>
        </div>
      );
    case 'error':
      return (
        <div className="text-state-failed font-book flex items-start gap-2 self-stretch text-[12px]">
          <CircleAlertIcon className="mt-[2px] size-3.5 shrink-0" />
          <Named text={e.text} />
        </div>
      );
    case 'quiet':
      return (
        <div className="text-muted-foreground font-book self-start text-[12px]">
          <Named text={e.text} />
        </div>
      );
  }
});

/** Each card's live item by entry key. Every Overseer read sends fresh
 *  objects, so an item whose contents did not change keeps the object the
 *  last render had (`keepSame`), and only the cards whose item moved redraw. */
function useLiveItems(list: Entry[], items: Item[]): ReadonlyMap<string, Item | null> {
  const kept = useRef<ReadonlyMap<string, Item | null>>(new Map());
  return useMemo(() => {
    const next = new Map<string, Item | null>();
    for (const e of list) {
      if (e.kind !== 'card' || e.refs.kind === 'session') continue;
      next.set(e.key, items.find((i) => i.item === e.refs.item && i.kind === e.refs.kind) ?? null);
    }
    return (kept.current = keepSame(kept.current, next));
  }, [list, items]);
}

/** The command that signs an agent in, run in a terminal the person sees. */
const SIGN_IN: Record<string, string[]> = { claude: ['claude', 'auth', 'login'], codex: ['codex', 'login'] };

/** One banner while the Overseer's agent is signed out: sign in, then try again.
 *  The core starts no turn on its own until then. */
function SignIn({ agent, conversation }: { agent: string; conversation: string }) {
  const [error, setError] = useState<string | null>(null);
  const name = clientName(agent === 'claude' ? 'claude-code' : agent) ?? agent;
  const signIn = async () => {
    setError(null);
    try {
      await runInPanel({
        argv: SIGN_IN[agent] ?? [agent, 'login'],
        name: `${agent}-sign-in-${Date.now().toString(36)}`,
      });
    } catch (e) {
      setError(String(e));
    }
  };
  return (
    <Alert className="py-2">
      <CircleAlertIcon className="text-state-waiting" />
      <AlertTitle className="text-[13px]">{name} isn't signed in</AlertTitle>
      <AlertDescription className="text-[12px]">
        The Overseer waits until it is. {error}
        <div className="mt-1.5 flex gap-1">
          <Button size="xs" onClick={() => void signIn()}>
            Sign in
          </Button>
          <Button
            size="xs"
            variant="ghost"
            onClick={() =>
              void call('overseer.retry', { conversation } as never).catch((e) => setError(String(e)))
            }
          >
            Try again
          </Button>
        </div>
      </AlertDescription>
    </Alert>
  );
}

/** Shows or hides the right column: your follow-ups, then runs. Hidden, it says how many wait there. */
function SideToggle() {
  const s = useFrame().right;
  if (!s.present) return null;
  const does = `${s.collapsed ? 'Show' : 'Hide'} follow-ups and runs`;
  const waits = s.collapsed && s.count > 0 ? s.count : null;
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <IconButton
            label={waits ? `${does} (${waits})` : does}
            active={!s.collapsed}
            className={cn(waits && 'w-auto gap-1 px-2 text-[12px] tabular-nums')}
            data-bench="toggle-right"
            onClick={s.toggle}
          />
        }
      >
        <PanelRightIcon />
        {waits}
      </TooltipTrigger>
      <TooltipContent>
        {does} <span className="text-tooltip-muted ml-1">⌥⌘]</span>
      </TooltipContent>
    </Tooltip>
  );
}

/** The asks pinned above the composer: the one asked for first, then oldest
 *  first, two at most; the rest are a count. */
const PINNED = 2;

/** Panel arguments whose `say` was sent already. */
const sentSay = new WeakSet<object>();
function pinnedAsks(items: Item[], first?: string) {
  const all = items.filter(isAsk).sort((a, b) => (a.item === first ? -1 : b.item === first ? 1 : a.atMs - b.atMs));
  return { shown: all.slice(0, PINNED), more: Math.max(0, all.length - PINNED) };
}

/** The time, ticking while a message waits out its grace (so "Not answered
 *  yet" comes on its own), still otherwise. */
function useNow(lines: Line[]) {
  const [now, setNow] = useState(() => Date.now());
  const last = lines.findLast((l) => l.role === 'user')?.atMs ?? 0;
  useEffect(() => {
    setNow(Date.now());
    const left = last + 6500 - Date.now();
    if (left <= 0) return;
    const t = setTimeout(() => setNow(Date.now()), left);
    return () => clearTimeout(t);
  }, [last, lines.length]);
  return now;
}

/** A file waiting to go with the next message. */
type Waiting = PromptBarAttachment & { file: File };

/** The files waiting to go with the next message: what the core's limits let
 *  in (`refused` says why not, in one line), images with a preview. */
function useWaitingFiles() {
  const [files, setFiles] = useState<Waiting[]>([]);
  const [refused, setRefused] = useState<string | null>(null);
  const held = useRef<Waiting[]>([]);
  held.current = files;
  // Previews are object URLs: let go of them with the panel.
  useEffect(() => () => held.current.forEach(unpreview), []);
  const attach = (incoming: File[]) => {
    const { take, refused } = admit(held.current.length, incoming);
    setRefused(refused);
    const added = take.map((file) => ({
      id: crypto.randomUUID(),
      name: file.name || 'file',
      file,
      previewUrl: isImage(mimeOf(file.type)) ? URL.createObjectURL(file) : undefined,
    }));
    setFiles((f) => [...f, ...added]);
  };
  const remove = (id: string) => {
    setRefused(null);
    setFiles((f) => {
      f.filter((w) => w.id === id).forEach(unpreview);
      return f.filter((w) => w.id !== id);
    });
  };
  return { files, setFiles, refused, setRefused, attach, remove };
}

const unpreview = (w: Waiting) => w.previewUrl !== undefined && URL.revokeObjectURL(w.previewUrl);

/** Files as `overseer.say` takes them. */
const encoded = (files: Waiting[]) =>
  Promise.all(
    files.map(async (w) => ({
      name: w.name,
      mime: mimeOf(w.file.type),
      dataBase64: toBase64(new Uint8Array(await w.file.arrayBuffer())),
    }))
  );

/** The agent and model the next conversation opens with (setup's choice, or the menu's). */
function useModel() {
  const [model, setModel] = useState(() => storedChoice().id);
  const choose = (id: string) => {
    setModel(id);
    storeChoice(id);
  };
  return [model, choose] as const;
}

export default function Overseer() {
  const core = useCoreState();
  const o = useOverseer();
  const frame = useFrame();
  const [draft, setDraft] = useState('');
  const waiting = useWaitingFiles();
  const [model, setModel] = useModel();
  // `show('overseer', { draft })` puts words in the box (setup's first prompt).
  // `show('overseer', { project })` opens that project's conversation, null Main's.
  // `{ ask }` (a notification, Needs you) puts that ask first above the composer.
  // `{ say }` sends those words at once (the Team page's Let an agent set it up).
  const args = usePanelArgs<{ draft?: string; project?: string | null; ask?: string; say?: string }>('overseer');
  useEffect(() => {
    if (args.draft) setDraft(args.draft);
  }, [args]);
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [atEnd, setAtEnd] = useState(true);
  const log = useRef<HTMLDivElement>(null);
  const box = useRef<PromptBarHandle>(null);
  const shown = useShown();
  const { choose } = shown;
  useEffect(() => {
    if (args.project !== undefined) void openScope(args.project, choose);
  }, [args, choose]);
  const lines = useMemo(() => tidy(shown.lines), [shown.lines]);
  const c = shown.conversation;
  const now = useNow(lines);
  const turn = useMemo(() => messageStates(lines, c, now), [lines, c, now]);
  const list = useMemo(() => entries(lines, shown.scope === null, turn.said), [lines, shown.scope, turn.said]);
  const live = useLiveItems(list, o.items);
  const speaks = useMemo(() => firstWords(list), [list]);
  const lastYou = useMemo(() => list.findLast((e) => e.kind === 'you')?.key, [list]);
  const asks = useMemo(() => pinnedAsks(o.items, args.ask), [o.items, args.ask]);
  const gate = (s: MessageState | undefined) =>
    s?.kind === 'waiting' ? (o.items.find((i) => i.item === s.gate) ?? null) : null;
  // A turn with no message of the person's (it woke on its own) still shows it thinks.
  const unprompted = ![...turn.states.values()].some((s) => s.kind === 'thinking' || s.kind === 'waiting');
  const openConversation = useCallback((id: string) => choose({ id }), [choose]);
  const replies = offered(lines, c?.state);
  const open = c !== null && c.state !== 'ended';
  const ended = c !== null && c.state === 'ended';
  const thinking = c?.state === 'thinking';
  const retry = (e: Extract<Entry, { kind: 'you' }>) =>
    c && retryHow(e, c) === 'retry' ? call('overseer.retry', { conversation: c.id }) : send(e.text, true);
  const switching = open && c !== null && choiceForConversation(c.agent, c.model).id !== choiceOf(model).id;
  // The core marks it (`signedOut`); an older core only left the error line.
  const lastError = [...lines].reverse().find((l) => l.role === 'error' || l.role === 'assistant');
  const signedOut = Boolean(
    open &&
    ((c as { signedOut?: boolean })?.signedOut ||
      (lastError && lastError.role === 'error' && signInFailed(lastError.text)))
  );

  // Stays on the newest line unless the person scrolled up to read.
  useLayoutEffect(() => {
    const el = log.current;
    if (el && atEnd) el.scrollTop = el.scrollHeight;
  }, [list.length, thinking, shown.typing, atEnd]);
  useEffect(() => setError(null), [c?.id]);

  const offer = useOffer();
  const send = async (text = draft, again = false) => {
    const t = text.trim();
    // Saying a message again sends its words alone, and leaves the box as it is.
    const files = again ? [] : waiting.files;
    if ((t === '' && files.length === 0) || sending) return;
    setSending(true);
    setError(null);
    waiting.setRefused(null);
    if (!again) {
      setDraft('');
      waiting.setFiles([]);
    }
    setAtEnd(true);
    try {
      let conv = c;
      // Another model picked mid-conversation: this one ends and the message
      // starts a new conversation on it (a conversation keeps its model).
      if (conv !== null && conv.state !== 'ended' && switching) {
        await call('overseer.end', { conversation: conv.id });
        conv = null;
      }
      if (conv === null || conv.state === 'ended') {
        const scope = shown.scope ? { project: shown.scope } : {};
        conv = await call('overseer.open', { ...openParams(choiceOf(model)), ...scope } as never);
        shown.choose({ id: conv.id });
      }
      await call('overseer.say', {
        text: t,
        conversation: conv.id,
        ...(files.length > 0 ? { files: await encoded(files) } : {}),
      });
      files.forEach(unpreview);
      // Setup's prompt went, picked from under the empty chat.
      if (offer && t.includes(offer.text.trim())) clearOffer();
    } catch (e) {
      if (again) throw e;
      setError(`Not sent: ${e}`);
      setDraft(t);
      // Back in the box with their previews, to send again.
      waiting.setFiles((f) => [...files, ...f]);
    } finally {
      setSending(false);
    }
  };

  // Sent once per `show`: the panel keeps its arguments, and a remount must
  // not say them again. Only `args` starts it; `send` is this render's.
  useEffect(() => {
    if (!args.say || sentSay.has(args)) return;
    sentSay.add(args);
    void send(args.say, true).catch((e: unknown) => setError(`Not sent: ${e}`));
  }, [args]);

  // Setup's prompt, offered in Main until it is sent.
  const setup = shown.scope === null ? offer : null;
  const suggestSetup = () => {
    if (!offer) return;
    clearOffer();
    void send(offer.text);
  };

  const linking = useLinking(shown.scope);
  const connected = core.state === 'connected';
  return (
    <div className="flex h-full min-h-0 flex-col">
      <PanelHeader inset={frame.sidebarHidden} title="Overseer">
        <ScopeMenu scope={shown.scope} choose={shown.choose} />
        {/* The menu under the box says the model; here only when this
            conversation is on another. */}
        {switching && (
          <span className="text-muted-foreground font-book truncate text-[12px] tabular-nums">
            {choiceForConversation(c.agent, c.model).label}
          </span>
        )}
        <div className="flex-1" />
        <HistoryMenu shownId={c?.id ?? null} choose={shown.choose} />
        {c && (
          <Tooltip>
            <TooltipTrigger
              render={
                <IconButton
                  label="New conversation"
                  onClick={() => {
                    // The ended one stays in History.
                    if (open)
                      void call('overseer.end', { conversation: c.id }).catch((e) => setError(String(e)));
                    shown.choose({ new: true, project: shown.scope });
                  }}
                />
              }
            >
              <SquarePenIcon />
            </TooltipTrigger>
            <TooltipContent>New conversation</TooltipContent>
          </Tooltip>
        )}
        <SideToggle />
      </PanelHeader>

      {!connected ? (
        <p className="text-muted-foreground font-book m-auto text-[13px]">Waiting for the core…</p>
      ) : (
        <div className="relative flex min-h-0 flex-1 flex-col">
          <div
            ref={log}
            role="log"
            aria-label="Overseer conversation"
            onScroll={(e) => {
              const el = e.currentTarget;
              setAtEnd(el.scrollHeight - el.scrollTop - el.clientHeight < 24);
            }}
            className="@container min-h-0 flex-1 overflow-x-hidden overflow-y-auto [overflow-wrap:anywhere]"
          >
            <div className="mx-auto flex min-h-full w-full max-w-[720px] flex-col gap-3 px-4 pt-2 pb-4 @max-[776px]:pl-11 [&>*]:shrink-0">
              {list.length === 0 ? (
                <div className="my-auto flex flex-col gap-2 py-8">
                  {setup && !setup.asked && (
                    <div className="bg-surface-quaternary rounded-card shadow-card mb-4 flex flex-col gap-2 p-3">
                      <p className="text-[13px] font-medium">Let the Overseer look around and suggest a setup?</p>
                      <div className="flex gap-1">
                        <Button size="xs" onClick={suggestSetup}>
                          Yes
                        </Button>
                        <Button size="xs" variant="ghost" onClick={notNow}>
                          Not now
                        </Button>
                      </div>
                    </div>
                  )}
                  <h2 className="text-[15px] font-semibold">What should we work on?</h2>
                  <div className="mt-1 flex flex-wrap gap-1.5">
                    {setup?.asked && (
                      <PillButton disabled={sending} onClick={() => box.current?.add(setup.text)}>
                        Suggest a setup
                      </PillButton>
                    )}
                    {STARTERS.map((s) => (
                      <PillButton key={s} disabled={sending} onClick={() => box.current?.add(s)}>
                        {s}
                      </PillButton>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="mt-auto" />
              )}
              {list.map((e) =>
                e.kind === 'you' ? (
                  <Fragment key={e.key}>
                    <Row e={e} />
                    <MessageStatus
                      state={turn.states.get(e.n)}
                      last={e.key === lastYou}
                      gate={gate(turn.states.get(e.n))}
                      onRetry={() => retry(e)}
                    />
                  </Fragment>
                ) : (
                  <Row
                    key={e.key}
                    e={e}
                    live={live.get(e.key)}
                    speaks={speaks.has(e.key)}
                    talk={c?.id}
                    over={ended}
                    scope={shown.scope}
                    onOpen={openConversation}
                  />
                )
              )}
              {sending && <ShimmerLabel className="self-end text-[12px]">Sending…</ShimmerLabel>}
              {/* The reply being written, until its line arrives. */}
              {shown.typing !== '' ? (
                <Row
                  e={{ key: 'typing', kind: 'says', text: shown.typing, at: Date.now(), writing: true }}
                  speaks={!list.slice(list.findLastIndex((e) => e.kind === 'you') + 1).some((e) => e.kind === 'says')}
                />
              ) : (
                thinking && unprompted && <ShimmerLabel className="self-start text-[13px]">Thinking…</ShimmerLabel>
              )}
            </div>
          </div>
          {!atEnd && (
            <Button
              size="xs"
              variant="outline"
              className="bg-background absolute bottom-[92px] left-1/2 -translate-x-1/2 shadow-sm"
              onClick={() => setAtEnd(true)}
            >
              <ArrowDownIcon /> Latest
            </Button>
          )}
          <div className="mx-auto flex w-full max-w-[720px] flex-col gap-1.5 px-4 pb-3">
            {asks.shown.length > 0 && (
              <section aria-label="Needs you" className="flex flex-col gap-1.5">
                {asks.shown.map((it) => (
                  <AskCard key={it.item} it={it} pinned who={it.item === c?.waitingOn ? 'The Overseer' : undefined} />
                ))}
                {asks.more > 0 && (
                  <Button size="xs" variant="ghost" className="self-start" onClick={() => show('comingin', {})}>
                    {asks.more} more in Needs you
                  </Button>
                )}
              </section>
            )}
            {signedOut && c && <SignIn agent={c.agent} conversation={c.id} />}
            {o.willing === false && (
              <div className="text-muted-foreground font-book flex items-center gap-2 text-[12px]">
                <CircleAlertIcon className="text-state-waiting size-3.5" />
                The Overseer is off.
                <Button
                  size="xs"
                  variant="ghost"
                  onClick={() => void call('overseer.willing', { willing: true })}
                >
                  Turn it on
                </Button>
              </div>
            )}
            {[error, waiting.refused].map(
              (line) =>
                line !== null && (
                  <div key={line} className="text-state-failed font-book flex items-start gap-1.5 text-[12px]">
                    <CircleAlertIcon className="mt-[2px] size-3.5 shrink-0" />
                    {line}
                  </div>
                )
            )}
            {replies.length > 0 && !sending && shown.typing === '' && (
              <div role="group" aria-label="Suggested replies" className="flex flex-wrap gap-1.5">
                {replies.map((r) => (
                  <PillButton
                    key={r}
                    className="h-auto min-h-7 text-left whitespace-normal"
                    onClick={() => box.current?.add(r)}
                  >
                    {r}
                  </PillButton>
                ))}
              </div>
            )}
            {/* An ended chat nobody spoke in has nothing to continue: its starters need the box. */}
            {ended && c && list.length > 0 ? (
              <Button
                size="sm"
                variant="outline"
                className="self-center"
                onClick={() =>
                  void call('overseer.continue', { conversation: c.id } as never).catch((e) =>
                    setError(String(e))
                  )
                }
              >
                Continue
              </Button>
            ) : (
              <PromptBar
                ref={box}
                value={draft}
                onChange={setDraft}
                onSubmit={() => void send()}
                disabled={sending}
                placeholder={
                  switching
                    ? `Sending starts a new conversation on ${choiceOf(model).label}`
                    : thinking
                      ? 'Working · what you send goes when it finishes'
                      : 'Ask, or tell it what to do'
                }
                ariaLabel="Message the Overseer"
                {...linking}
                models={offeredWith(model)}
                modelId={model}
                onModelChange={setModel}
                onAttachFiles={waiting.attach}
                attachments={waiting.files}
                onRemoveAttachment={waiting.remove}
              />
            )}
          </div>
        </div>
      )}
    </div>
  );
}
