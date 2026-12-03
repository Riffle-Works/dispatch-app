// The Overseer: the open conversation and its composer in the middle, and
// "Needs you" beside it (what waits on the person, each with its answers as
// buttons). Same calls as defaults/mods/overseer and comingin: overseer.open,
// overseer.say, overseer.answer, overseer.willing. Drawn with the old
// desktop app's chat look (ui/ai: PromptBar, ToolChip, Pill).
import {
  BellIcon,
  CheckIcon,
  CircleAlertIcon,
  FlagIcon,
  MessageCircleQuestionIcon,
  PlaneLandingIcon,
  ShieldCheckIcon,
  SparklesIcon,
  WrenchIcon,
} from 'lucide-react';
import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react';

import { Markdown } from '@/components/Markdown';
import { call, type Item, type Line, useCoreState, useOverseer } from '@/core/store';
import { cn } from '@/lib/utils';
import { PillButton } from '@/ui/ai/pill';
import { PromptBar } from '@/ui/ai/prompt-bar';
import { ShimmerLabel } from '@/ui/ai/shimmer';
import { ToolChip } from '@/ui/ai/tool-chips';
import { Alert, AlertDescription, AlertTitle } from '@/ui/alert';
import { Button } from '@/ui/button';
import { ScrollArea } from '@/ui/scroll-area';

const MODELS = [
  { id: 'claude-opus-5-5', label: 'Opus 5.5' },
  { id: 'claude-sonnet-5-5', label: 'Sonnet 5.5' },
  { id: 'claude-haiku-5-5', label: 'Haiku 5.5' },
  { id: 'default', label: "Agent's default" },
];
const STARTERS = ['What needs me?', 'Plan a milestone', 'What blocks the release?', 'What landed today?'];

type Entry =
  | { key: string; kind: 'you' | 'says' | 'flag' | 'quiet'; text: string; at: number }
  | { key: string; kind: 'step'; name: string; at: number; failed: boolean };

/** The log's lines as entries, as the GPUI mod reads them (overseer/main.js `entries`). */
function entries(lines: Line[]): Entry[] {
  const out: Entry[] = [];
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    const base = { key: `l-${l.n}`, at: l.atMs };
    if (l.role === 'user') out.push({ ...base, kind: 'you', text: l.text });
    else if (l.role === 'report') out.push({ ...base, kind: 'flag', text: l.text });
    else if (l.role === 'tool' || /^mcp__\w+ /.test(l.text)) {
      const name = (/^(\S+)/.exec(l.text)?.[1] ?? l.text).replace(/^mcp__[^_]+__/, '');
      const next = lines[i + 1];
      const said = next && next.role !== 'user' && next.text.startsWith(`${name} said: `);
      if (said) i++;
      out.push({ ...base, kind: 'step', name, failed: said ? /error/i.test(next.text.slice(0, 80)) : false });
    } else if (/^[\w.]+ said: [{[]/.test(l.text)) {
      out.push({ ...base, kind: 'step', name: l.text.slice(0, l.text.indexOf(' said: ')), failed: false });
    } else if (l.role === 'assistant') out.push({ ...base, kind: 'says', text: l.text });
    else if (!/started/i.test(l.text)) out.push({ ...base, kind: 'quiet', text: l.text.replace(/^System: /, '') });
  }
  return out;
}

const time = (ms: number) => new Date(ms).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

function Row({ e }: { e: Entry }) {
  switch (e.kind) {
    case 'you':
      return (
        <div
          title={time(e.at)}
          className="bg-surface-secondary shadow-hairline rounded-card font-book max-w-[85%] self-end px-3 py-1.5 text-[13px] whitespace-pre-wrap"
        >
          {e.text}
        </div>
      );
    case 'says':
      return (
        <div title={time(e.at)} className="self-stretch px-1">
          <Markdown content={e.text} />
        </div>
      );
    case 'flag':
      return (
        <div className="bg-state-waiting-surface rounded-card flex flex-col gap-1 self-stretch border-[0.5px] border-(--state-waiting-edge) px-3 py-2">
          <div className="text-state-waiting flex items-center gap-1.5 text-[12px] font-medium">
            <FlagIcon className="size-3.5" /> Flagged for you
            <span className="text-muted-foreground font-book">{time(e.at)}</span>
          </div>
          <p className="font-book text-[13px] whitespace-pre-wrap">{e.text}</p>
        </div>
      );
    case 'step':
      return (
        <div className="self-start">
          <ToolChip icon={WrenchIcon} label={e.name} state={e.failed ? 'failed' : 'done'} />
        </div>
      );
    case 'quiet':
      return <div className="text-muted-foreground font-book self-start px-1 text-[12px]">{e.text}</div>;
  }
}

function Conversation() {
  const o = useOverseer();
  const [draft, setDraft] = useState('');
  const [model, setModel] = useState(() => {
    try {
      return localStorage.getItem('overseer.modelId') ?? MODELS[0].id;
    } catch {
      return MODELS[0].id;
    }
  });
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const log = useRef<HTMLDivElement>(null);
  const list = useMemo(() => entries(o.lines), [o.lines]);
  const thinking = o.conversation?.state === 'thinking';

  useEffect(() => {
    const el = log.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [list.length, thinking]);

  const send = async (text = draft) => {
    const t = text.trim();
    if (t === '') return;
    setSending(true);
    setError(null);
    setDraft('');
    try {
      let c = o.conversation;
      if (c === null || c.state === 'ended') {
        c = await call('overseer.open', model === 'default' ? { agent: 'claude' } : { agent: 'claude', model });
      }
      await call('overseer.say', { text: t, conversation: c.id });
    } catch (e) {
      setError(`Not sent: ${e}`);
      setDraft(t);
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="mx-auto flex h-full min-h-0 w-full max-w-[680px] flex-col gap-3 px-4 pb-4">
      {o.willing === false && (
        <Alert className="mt-3">
          <CircleAlertIcon />
          <AlertTitle>The Overseer is off</AlertTitle>
          <AlertDescription className="flex items-center justify-between gap-3">
            It neither thinks nor wakes for what needs you.
            <Button size="sm" onClick={() => void call('overseer.willing', { willing: true })}>
              Turn it on
            </Button>
          </AlertDescription>
        </Alert>
      )}
      <div
        ref={log}
        role="log"
        aria-label="Overseer conversation"
        className="flex min-h-0 flex-1 flex-col gap-2 overflow-x-hidden overflow-y-auto pt-4 [overflow-wrap:anywhere] [&>*]:shrink-0"
      >
        {list.length === 0 && (
          <div className="mt-auto flex flex-col gap-1.5 pb-2">
            <div className="flex items-center gap-2 text-[17px] font-semibold">
              <SparklesIcon className="text-primary size-4" /> What should we work on?
            </div>
            <p className="text-muted-foreground font-book text-[13px]">
              Ask about runs, tasks or the code. Anything that changes the project waits for your approval.
            </p>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {STARTERS.map((s) => (
                <PillButton key={s} onClick={() => void send(s)}>
                  {s}
                </PillButton>
              ))}
            </div>
          </div>
        )}
        {list.length > 0 && <div className="flex-1" />}
        {list.map((e) => (
          <Row key={e.key} e={e} />
        ))}
        {thinking && (
          <div className="bg-surface-quaternary text-muted-foreground rounded-control font-book flex items-center gap-2 self-start px-3 py-2 text-[13px]">
            <ShimmerLabel>Thinking…</ShimmerLabel>
          </div>
        )}
      </div>
      <div className="flex flex-col gap-1.5">
        {error !== null && (
          <div className="bg-state-failed-surface text-state-failed rounded-control flex items-start gap-2 px-3 py-2 text-[13px]">
            <CircleAlertIcon className="size-3.5 shrink-0 translate-y-0.5" />
            {error}
          </div>
        )}
        <div className="text-muted-foreground font-book truncate text-[12px]">
          {thinking
            ? 'Working · what you send now goes when it finishes'
            : 'Ask a follow-up. Actions always wait for your approval.'}
          {o.conversation && o.conversation.spentUsd > 0 && ` · $${o.conversation.spentUsd.toFixed(2)} so far`}
        </div>
        <PromptBar
          value={draft}
          onChange={setDraft}
          onSubmit={() => void send()}
          disabled={sending}
          placeholder="Ask about runs, tasks, the code — or ask it to act…"
          ariaLabel="Message the Overseer"
          models={MODELS}
          modelId={model}
          onModelChange={(id) => {
            setModel(id);
            try {
              localStorage.setItem('overseer.modelId', id);
            } catch {}
          }}
        />
      </div>
    </div>
  );
}

const KIND: Record<string, { label: string; icon: typeof BellIcon; tone: string }> = {
  gate: { label: 'Approval', icon: ShieldCheckIcon, tone: 'text-state-waiting' },
  question: { label: 'Question', icon: MessageCircleQuestionIcon, tone: 'text-state-waiting' },
  review: { label: 'Ready to land', icon: PlaneLandingIcon, tone: 'text-state-review' },
  failed: { label: 'Failed', icon: CircleAlertIcon, tone: 'text-state-failed' },
};

const choiceLabel = (c: string) => (c[0]?.toUpperCase() ?? '') + c.slice(1).replace(/[-_]/g, ' ');

function NeedsItem({ it }: { it: Item }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const k = KIND[it.kind] ?? { label: it.kind, icon: BellIcon, tone: 'text-muted-foreground' };
  const Icon = k.icon;
  const answer = async (choice: string) => {
    setBusy(choice);
    try {
      await call('overseer.answer', { item: it.item, choice });
      setDone(choice);
    } catch {
      setBusy(null);
    }
  };
  return (
    <div className="bg-card shadow-card rounded-card flex flex-col gap-2 px-3 py-2.5">
      <div className={cn('flex items-center gap-1.5 text-[12px] font-medium', k.tone)}>
        <Icon className="size-3.5" />
        {k.label}
        <span className="text-muted-foreground font-book ml-auto">{time(it.atMs)}</span>
      </div>
      <p className="font-book text-[13px] leading-snug">{it.asked?.text ?? it.todo}</p>
      {it.asked?.tool && <code className="text-muted-foreground font-mono text-[11px] break-all">{it.asked.tool}</code>}
      {done ? (
        <div className="text-muted-foreground flex items-center gap-1 text-[12px]">
          <CheckIcon className="size-3.5" /> {choiceLabel(done)}
        </div>
      ) : (
        it.choices.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {it.choices.map((c, i) => (
              <Button
                key={c}
                size="xs"
                variant={i === 0 ? 'default' : 'outline'}
                disabled={busy !== null}
                onClick={() => void answer(c)}
              >
                {choiceLabel(c)}
              </Button>
            ))}
          </div>
        )
      )}
    </div>
  );
}

function Column({ title, count, children }: { title: string; count?: number; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2">
      <div className="text-muted-foreground flex h-7 items-center gap-1.5 px-1 text-[12px] font-medium">
        {title}
        {count !== undefined && <span className="font-book tabular-nums">{count}</span>}
      </div>
      {children}
    </section>
  );
}

function ComingIn() {
  const o = useOverseer();
  const items = [...o.items].sort((a, b) => a.atMs - b.atMs);
  const flags = o.lines.filter((l) => l.role === 'report').slice(-5).reverse();
  return (
    <ScrollArea className="h-full">
      <div className="flex flex-col gap-4 p-3">
        <Column title="Needs you" count={items.length}>
          {items.length === 0 ? (
            <p className="text-muted-foreground font-book px-1 text-[13px]">Nothing waits on you.</p>
          ) : (
            items.map((it) => <NeedsItem key={it.item} it={it} />)
          )}
        </Column>
        <Column title="Coming in">
          {flags.length === 0 ? (
            <p className="text-muted-foreground font-book px-1 text-[13px]">No new notifications.</p>
          ) : (
            flags.map((l) => (
              <div key={l.n} className="hover:bg-surface-hover rounded-control flex gap-2 px-2 py-1.5 text-[13px]">
                <BellIcon className="text-muted-foreground mt-0.5 size-3.5 shrink-0" />
                <span className="font-book line-clamp-3">{l.text}</span>
              </div>
            ))
          )}
        </Column>
      </div>
    </ScrollArea>
  );
}

export function Overseer() {
  const core = useCoreState();
  if (core.state !== 'connected') {
    return (
      <div className="text-muted-foreground p-6 text-[13px]">
        Waiting for the core. The Overseer appears once it is connected.
      </div>
    );
  }
  return (
    <div className="flex h-full min-h-0">
      <div className="min-w-0 flex-1">
        <Conversation />
      </div>
      <aside className="bg-surface-secondary/40 w-80 shrink-0 shadow-hairline-left">
        <ComingIn />
      </aside>
    </div>
  );
}
