// The Overseer: the open conversation and its composer. Calls as the GPUI mod
// made them: overseer.open (with the chosen model) when none is open,
// overseer.say, overseer.end for a new one, overseer.willing to turn it on.
// "Needs you" and "Coming in" are the left column (panels/comingin), runs going
// out the right one (panels/goingout).
import {
  ArrowDownIcon,
  CircleAlertIcon,
  FlagIcon,
  PanelLeftIcon,
  PanelRightIcon,
  SquarePenIcon,
  WrenchIcon,
} from 'lucide-react';
import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';

import { Markdown } from '@/components/Markdown';
import { call, type Line, useCoreState, useOverseer } from '@/core/store';
import { PanelHeader } from '@/shell/layout';
import { useFrame } from '@/shell/frame';
import { usePanelArgs } from '@/shell/nav';
import {
  CHOICES,
  choiceForConversation,
  choiceOf,
  openParams,
  storeChoice,
  storedChoice,
} from '@/shell/overseer-choice';
import { IconButton } from '@/ui/ai/icon-button';
import { PillButton } from '@/ui/ai/pill';
import { PromptBar } from '@/ui/ai/prompt-bar';
import { ShimmerLabel } from '@/ui/ai/shimmer';
import { ToolChip } from '@/ui/ai/tool-chips';
import { Button } from '@/ui/button';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/ui/tooltip';

const MODELS = CHOICES.map(({ id, label }) => ({ id, label }));
const STARTERS = ['What needs me?', 'Plan a milestone', 'What blocks the release?', 'What landed today?'];

type Entry =
  | { key: string; kind: 'you' | 'says' | 'flag' | 'quiet' | 'error'; text: string; at: number }
  | { key: string; kind: 'steps'; steps: { name: string; failed: boolean }[]; at: number };

/** The log's lines as entries, as the GPUI mod reads them (`entries` in
 *  defaults/mods/overseer/main.js), with runs of tool calls joined into one row. */
export function entries(lines: Line[]): Entry[] {
  const out: Entry[] = [];
  const step = (key: string, at: number, name: string, failed: boolean) => {
    const last = out.at(-1);
    if (last?.kind === 'steps') last.steps.push({ name, failed });
    else out.push({ key, kind: 'steps', at, steps: [{ name, failed }] });
  };
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    const key = `l-${l.n}`;
    if (l.role === 'user') out.push({ key, kind: 'you', text: l.text, at: l.atMs });
    else if (l.role === 'report') out.push({ key, kind: 'flag', text: l.text, at: l.atMs });
    else if (l.role === 'error') out.push({ key, kind: 'error', text: l.text, at: l.atMs });
    else if (l.role === 'tool' || /^mcp__\w+ /.test(l.text)) {
      const name = (/^(\S+)/.exec(l.text)?.[1] ?? l.text).replace(/^mcp__[^_]+__/, '');
      const next = lines[i + 1];
      const said = next && next.role !== 'user' && next.text.startsWith(`${name} said: `);
      const refused = next && next.role === 'system' && next.text.startsWith(`${name}: refused`);
      if (said || refused) i++;
      step(key, l.atMs, name, Boolean(refused));
    } else if (/^[\w.]+ said: [{[]/.test(l.text)) {
      step(key, l.atMs, l.text.slice(0, l.text.indexOf(' said: ')), false);
    } else if (l.role === 'assistant') out.push({ key, kind: 'says', text: l.text, at: l.atMs });
    else if (!/started/i.test(l.text))
      out.push({ key, kind: 'quiet', text: l.text.replace(/^System: /, ''), at: l.atMs });
  }
  return out;
}

const time = (ms: number) => new Date(ms).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

const Row = memo(function Row({ e }: { e: Entry }) {
  switch (e.kind) {
    case 'you':
      return (
        <div
          title={time(e.at)}
          className="bg-surface-secondary rounded-card font-book max-w-[80%] self-end px-3 py-1.5 text-[13px] whitespace-pre-wrap"
        >
          {e.text}
        </div>
      );
    case 'says':
      return (
        <div title={time(e.at)} className="self-stretch">
          <Markdown content={e.text} />
        </div>
      );
    case 'steps':
      return (
        <div className="flex flex-wrap gap-1 self-start">
          {e.steps.map((s, i) => (
            <ToolChip key={i} icon={WrenchIcon} label={s.name} state={s.failed ? 'failed' : 'done'} />
          ))}
        </div>
      );
    case 'flag':
      return (
        <div className="text-state-waiting flex items-start gap-2 self-stretch text-[13px]">
          <FlagIcon className="mt-[3px] size-3.5 shrink-0" />
          <p className="font-book text-foreground">{e.text}</p>
        </div>
      );
    case 'error':
      return (
        <div className="text-state-failed font-book flex items-start gap-2 self-stretch text-[12px]">
          <CircleAlertIcon className="mt-[2px] size-3.5 shrink-0" />
          {e.text}
        </div>
      );
    case 'quiet':
      return <div className="text-muted-foreground font-book self-start text-[12px]">{e.text}</div>;
  }
});

function SideToggle({ side }: { side: 'left' | 'right' }) {
  const f = useFrame();
  const s = f[side];
  // With Coming in hidden, what waits on you still shows: as a count by its toggle.
  const waiting = useOverseer().items.length;
  if (!s.present) return null;
  const name = side === 'left' ? 'Coming in' : 'Going out';
  const Icon = side === 'left' ? PanelLeftIcon : PanelRightIcon;
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <IconButton
            label={`${s.collapsed ? 'Show' : 'Hide'} ${name}`}
            active={!s.collapsed}
            className={side === 'left' && s.collapsed && waiting > 0 ? 'w-auto gap-1 px-1.5' : undefined}
            data-bench={`toggle-${side}`}
            onClick={s.toggle}
          />
        }
      >
        <Icon />
        {side === 'left' && s.collapsed && waiting > 0 && (
          <span className="text-primary text-[11px] font-medium tabular-nums">{waiting}</span>
        )}
      </TooltipTrigger>
      <TooltipContent>
        {s.collapsed ? 'Show' : 'Hide'} {name}
        {side === 'left' && waiting > 0 && ` · ${waiting} need you`}{' '}
        <span className="text-tooltip-muted ml-1">⌘{side === 'left' ? '[' : ']'}</span>
      </TooltipContent>
    </Tooltip>
  );
}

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
  const [model, setModel] = useModel();
  // `show('overseer', { draft })` puts words in the box (setup's first prompt).
  const args = usePanelArgs<{ draft?: string }>('overseer');
  useEffect(() => {
    if (args.draft) setDraft(args.draft);
  }, [args]);
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [atEnd, setAtEnd] = useState(true);
  const log = useRef<HTMLDivElement>(null);
  const list = useMemo(() => entries(o.lines), [o.lines]);
  const c = o.conversation;
  const open = c !== null && c.state !== 'ended';
  const thinking = c?.state === 'thinking';
  const switching = open && c !== null && choiceForConversation(c.agent, c.model).id !== choiceOf(model).id;

  // Stays on the newest line unless the person scrolled up to read.
  useLayoutEffect(() => {
    const el = log.current;
    if (el && atEnd) el.scrollTop = el.scrollHeight;
  }, [list.length, thinking, atEnd]);
  useEffect(() => setError(null), [c?.id]);

  const send = async (text = draft) => {
    const t = text.trim();
    if (t === '' || sending) return;
    setSending(true);
    setError(null);
    setDraft('');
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
        conv = await call('overseer.open', openParams(choiceOf(model)));
      }
      await call('overseer.say', { text: t, conversation: conv.id });
    } catch (e) {
      setError(`Not sent: ${e}`);
      setDraft(t);
    } finally {
      setSending(false);
    }
  };

  const connected = core.state === 'connected';
  return (
    <div className="flex h-full min-h-0 flex-col">
      <PanelHeader
        inset={frame.sidebarHidden && !(frame.left.present && !frame.left.collapsed)}
        title="Overseer"
      >
        {open && c && (
          <span className="text-muted-foreground font-book truncate text-[12px] tabular-nums">
            {choiceForConversation(c.agent, c.model).label}
            {c.spentUsd > 0 && ` · $${c.spentUsd.toFixed(2)}`}
          </span>
        )}
        <div className="flex-1" />
        {open && (
          <Tooltip>
            <TooltipTrigger
              render={
                <IconButton
                  label="New conversation"
                  onClick={() =>
                    void call('overseer.end', { conversation: c!.id }).catch((e) => setError(String(e)))
                  }
                />
              }
            >
              <SquarePenIcon />
            </TooltipTrigger>
            <TooltipContent>New conversation</TooltipContent>
          </Tooltip>
        )}
        <SideToggle side="left" />
        <SideToggle side="right" />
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
            className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto [overflow-wrap:anywhere]"
          >
            <div className="mx-auto flex min-h-full w-full max-w-[720px] flex-col gap-3 px-4 pt-2 pb-4 [&>*]:shrink-0">
              {list.length === 0 ? (
                <div className="my-auto flex flex-col gap-2 py-8">
                  <h2 className="text-[15px] font-semibold">What should we work on?</h2>
                  <div className="mt-1 flex flex-wrap gap-1.5">
                    {STARTERS.map((s) => (
                      <PillButton key={s} onClick={() => void send(s)}>
                        {s}
                      </PillButton>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="mt-auto" />
              )}
              {list.map((e) => (
                <Row key={e.key} e={e} />
              ))}
              {thinking && <ShimmerLabel className="self-start text-[13px]">Thinking…</ShimmerLabel>}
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
            {error !== null && (
              <div className="text-state-failed font-book flex items-start gap-1.5 text-[12px]">
                <CircleAlertIcon className="mt-[2px] size-3.5 shrink-0" />
                {error}
              </div>
            )}
            <PromptBar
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
              models={MODELS}
              modelId={model}
              onModelChange={setModel}
            />
          </div>
        </div>
      )}
    </div>
  );
}
