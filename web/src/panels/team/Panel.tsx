// Team: what your coworkers' agents are doing in the projects you share. One
// group per coworker (from `team.members`, else their sessions grouped by who
// runs them): who they are, whether they are around, what they wrote to you,
// and their live sessions with the latest thing each did. Per session: Follow
// (its run), Open task, Message (to their agent, `message.send`) and Note on
// task (`task.comment`, which reaches them through the shared board). Their
// core runs their agents: this view watches and writes, never takes over.
// Same data and words as defaults/mods/team; `show('team', {session})`
// opens a session's message box. Above them, the team itself (`Setup.tsx`):
// who is on it, Invite and Leave; not on one, Create a team and Join with a
// link (`show('team', {invite})` fills the link in).
import { CheckIcon, CircleAlertIcon } from 'lucide-react';
import { memo, useEffect, useMemo, useState } from 'react';

import { Empty } from '@/components/Empty';
import {
  ago,
  callAny,
  type InboxItem,
  initials,
  lasted,
  type Message,
  type Presence,
  refusal,
  sender,
  sentence,
  type Team as TeamList,
  plain,
  useFailed,
  useInbox,
} from '@/components/mail';
import { applyRunLog } from '@/core/runlog';
import { call, followRunLog, type Task, useList, useTasks } from '@/core/store';
import { cn } from '@/lib/utils';
import { sessionName } from '@/lib/names';
import { PanelHeader } from '@/shell/layout';
import { useInvite } from '@/shell/invite';
import { show, usePanelArgs } from '@/shell/nav';
import { useFrame } from '@/shell/frame';
import { panels } from '@/shell/registry';
import { RowCell } from '@/ui/ai/columns';
import { GroupHeader } from '@/ui/ai/group-header';
import { Button } from '@/ui/button';
import { InputGroup, InputGroupInput } from '@/ui/input-group';
import { openTaskModal } from '@/shell/task-modal';

import { ConnectionsLine } from './Connections';
import { wasRemoved } from './model';
import { Phrase, Start, TeamBlock, usePhrase, useTeams } from './Setup';

type Session = {
  id: string;
  address?: string;
  who?: string | null;
  device?: string;
  machine?: string;
  state?: string;
  task?: string | null;
  run?: string | null;
  label?: string | null;
  client?: string | null;
  waitingOn?: string | null;
  startedAtMs?: number;
  endedAtMs?: number | null;
};
type Person = {
  key: string;
  name: string;
  presence: Presence | null;
  /** Their team's server is out of reach, so whether they are here is not known. */
  unknown: boolean;
  live: Session[];
  today: Session[];
  mail: Message[];
  lost: InboxItem[];
  addresses: string[];
  seenMs: number;
};
type Box = { id: string; kind: 'message' | 'note' };
type Said = { ok: boolean; text: string };

// The longest latest-step line, in characters.
const LATEST = 160;

const has = (name: string) => panels.some((p) => p.name === name);

/** Opens a task in the task modal. */
function openTask(t: Task) {
  openTaskModal(t.project, t.id);
}

function rank(state?: string | null) {
  return ({ online: 3, connected: 3, away: 2, offline: 1 } as Record<string, number>)[state ?? ''] ?? 0;
}

/** A person's presence word and since when: from the team list, else from their sessions. */
function presenceOf(p: Person): [string, string] {
  if (p.presence?.state) {
    const word = p.presence.state === 'connected' ? 'online' : p.presence.state;
    return [word, p.presence.sinceMs ? `for ${lasted(p.presence.sinceMs)}` : ''];
  }
  if (p.unknown) return ['', ''];
  if (p.live.length) return ['online', 'agents working'];
  return ['offline', p.seenMs ? `last seen ${ago(p.seenMs)}` : ''];
}

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-');

/**
 * Coworkers with their sessions and what they wrote to you: from the team
 * list when the core has one (a person's devices together by name), else from
 * the sessions and mail by who sent them. Ended sessions older than today are
 * left out. Those who wrote to you come first, then those with live
 * sessions, then by name.
 */
function gather(theirs: Session[], teams: TeamList[], mail: Message[]): Person[] {
  const people = new Map<string, Person>();
  const byDevice = new Map<string, Person>();
  const person = (name: string) => {
    if (!people.has(name))
      people.set(name, {
        key: slug(name),
        name,
        presence: null,
        unknown: false,
        live: [],
        today: [],
        mail: [],
        lost: [],
        addresses: [],
        seenMs: 0,
      });
    return people.get(name)!;
  };
  for (const tm of teams) {
    for (const d of tm.devices ?? []) {
      if (d.me) continue;
      const p = person(d.name || d.id);
      byDevice.set(d.id, p);
      p.addresses.push(`human:${d.id}`);
      if (tm.unreachable) p.unknown = true;
      if (d.presence && rank(d.presence.state) > rank(p.presence?.state)) p.presence = d.presence;
    }
  }
  const midnight = new Date().setHours(0, 0, 0, 0);
  for (const s of theirs) {
    const name = s.who || (s.machine ? `on ${s.machine}` : 'A teammate');
    const p = (s.device && byDevice.get(s.device)) || person(name);
    if (s.address) p.addresses.push(s.address);
    p.seenMs = Math.max(p.seenMs, s.endedAtMs ?? Date.now(), s.startedAtMs ?? 0);
    if (s.state !== 'ended') p.live.push(s);
    else if ((s.endedAtMs ?? s.startedAtMs ?? 0) >= midnight) p.today.push(s);
  }
  for (const m of mail) {
    const device = m.from.replace(/^(agent|human):/, '').split('/')[0];
    (byDevice.get(device) ?? person(m.who ?? m.from)).mail.push(m);
  }
  for (const p of people.values()) {
    p.live.sort((a, b) => (b.startedAtMs ?? 0) - (a.startedAtMs ?? 0));
    p.today.sort((a, b) => (b.endedAtMs ?? 0) - (a.endedAtMs ?? 0));
  }
  const busy = (p: Person) => Number(p.mail.length > 0) * 2 + Number(p.live.length > 0);
  return [...people.values()].sort((a, b) => busy(b) - busy(a) || a.name.localeCompare(b.name));
}

/** Whom a blocked session waits on, in words: a name, never an id. */
function waitingOn(s: Session) {
  const w = String(s.waitingOn ?? '').replace(/^human:/, '');
  if (!w || /^(?:m|g|d)-[0-9a-f]{6,}$/.test(w) || /^agent:/.test(w)) return `${s.who ?? 'their person'}'s answer`;
  return w;
}

export default function Team() {
  const frame = useFrame();
  const args = usePanelArgs<{ session?: string; invite?: string }>('team');
  const waiting = useInvite();
  const invite = args.invite ?? waiting;
  const theirs = useList<Session>('teammates');
  const tasks = useTasks();
  const { teams: mine, error: missing, refresh: reread } = useTeams();
  const teams = useMemo(() => (mine ?? []) as TeamList[], [mine]);
  const phrase = usePhrase();
  const inbox = useInbox(100);
  // Messages from teammates not answered yet, minus the ones handled here
  // until the inbox says so.
  const [gone, setGone] = useState<Set<string>>(new Set());
  const mail = useMemo(
    () =>
      (inbox.items ?? [])
        .filter(({ delivery, message }) => message.who && ['notified', 'held'].includes(delivery.state) && !gone.has(message.id))
        .map((x) => x.message),
    [inbox.items, gone]
  );
  const base = useMemo(() => gather(theirs, teams, mail), [theirs, teams, mail]);
  const lost = useFailed(useMemo(() => base.flatMap((p) => p.addresses), [base]));
  // With the members listed above, someone with nothing going on is left
  // out here rather than shown twice.
  const off = !!mine?.length && mine.every(wasRemoved);
  const people = useMemo(
    () =>
      (off ? [] : base)
        .map((p) => ({ ...p, lost: lost.filter((x) => p.addresses.includes(x.delivery.recipient)) }))
        .filter((p) => !teams.length || p.live.length + p.today.length + p.mail.length + p.lost.length > 0),
    [base, lost, teams, off]
  );
  const [box, setBox] = useState<Box | null>(null);
  useEffect(() => {
    if (args.session) setBox({ id: args.session, kind: 'message' });
  }, [args]);
  const taskOf = useMemo(() => {
    const by = new Map(tasks.map((t) => [t.id, t]));
    return (s: Session) => (s.task ? (by.get(s.task) ?? null) : null);
  }, [tasks]);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <PanelHeader inset={frame.sidebarHidden} title="Team">
        <div data-tauri-drag-region className="h-full flex-1" />
      </PanelHeader>
      <div className="min-h-0 flex-1 overflow-y-auto px-1.5 pb-2">
        {phrase ? (
          <div className="px-2 pt-1">
            <Phrase />
          </div>
        ) : mine && !mine.length && !people.length ? (
          <div className="mx-auto flex max-w-[480px] flex-col gap-4 px-4 pt-20">
            <div>
              <h1 className="text-[15px] font-semibold">Work with your team</h1>
              <p className="text-muted-foreground font-book mt-1 text-[13px] leading-[1.5]">
                Share projects, see what teammates’ agents are doing, and write to them.
              </p>
            </div>
            <Start invite={invite} onDone={reread} />
          </div>
        ) : (
          <div className="flex flex-col gap-2">
            {missing && !mine && <Empty>Team unavailable: {missing}</Empty>}
            {(mine ?? []).map((t) => (
              <TeamBlock key={t.team} team={t} all={mine ?? []} onChange={reread}>
                <ConnectionsLine team={t.team} />
              </TeamBlock>
            ))}
            {people.length > 0 && (mine?.length ?? 0) > 0 && (
              <h2 className="text-muted-foreground flex h-8 items-center px-2 text-[11px] font-medium">At work</h2>
            )}
            {people.map((p) => (
              <PersonGroup
                key={p.key}
                p={p}
                taskOf={taskOf}
                box={box}
                setBox={setBox}
                onHandled={(id) => setGone((g) => new Set(g).add(id))}
                refresh={inbox.refresh}
              />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

const DOT: Record<string, string> = {
  online: 'bg-state-review',
  away: 'bg-state-waiting',
  offline: 'border border-(--text-ghost) bg-transparent',
};

/** One coworker: name and presence, what they wrote to you, their live
 * sessions, and the ones that ended today folded under "Earlier today". */
function PersonGroup({
  p,
  taskOf,
  box,
  setBox,
  onHandled,
  refresh,
}: {
  p: Person;
  taskOf: (s: Session) => Task | null;
  box: Box | null;
  setBox: (b: Box | null) => void;
  onHandled: (id: string) => void;
  refresh: () => void;
}) {
  const [earlier, setEarlier] = useState(false);
  const [word, since] = presenceOf(p);
  const sessionAddresses = [...p.live, ...p.today].map((s) => s.address);
  return (
    <section className="flex flex-col" data-person={p.key}>
      <GroupHeader
        icon={
          <span className="bg-surface-control flex size-3.5 items-center justify-center rounded-full text-[7px] font-semibold">
            {initials(p.name)}
          </span>
        }
        name={p.name}
        count={p.live.length || undefined}
        actions={
          <span className="text-muted-foreground font-book flex items-center gap-1.5 pr-1 text-[12px]">
            {word && <span className={cn('size-1.5 rounded-full', DOT[word] ?? DOT.away)} />}
            <span className={cn(word === 'online' && 'text-state-review')}>{word}</span>
            {since && <span>{since}</span>}
          </span>
        }
      />
      {p.lost
        .filter((x) => !sessionAddresses.includes(x.delivery.recipient))
        .map((x) => (
          <Undelivered key={x.message.id} x={x} />
        ))}
      {p.mail.map((m) => (
        <MailRow key={m.id} m={m} onHandled={onHandled} refresh={refresh} />
      ))}
      {p.live.length === 0 && p.mail.length === 0 && (
        <p className="text-muted-foreground font-book px-2 py-1.5 text-[12px]">No agents working right now.</p>
      )}
      {p.live.map((s) => (
        <SessionRow key={s.id} s={s} p={p} task={taskOf(s)} box={box} setBox={setBox} />
      ))}
      {p.today.length > 0 && (
        <button
          type="button"
          onClick={() => setEarlier((e) => !e)}
          aria-expanded={earlier}
          className="text-muted-foreground hover:bg-surface-hover rounded-control flex h-7 items-center gap-1.5 px-2 text-[12px]"
        >
          Earlier today <span className="font-book tabular-nums">{p.today.length}</span>
          <span className="ml-auto">{earlier ? 'Hide' : 'Show'}</span>
        </button>
      )}
      {earlier && p.today.map((s) => <SessionRow key={s.id} s={s} p={p} task={taskOf(s)} box={box} setBox={setBox} />)}
    </section>
  );
}

function Undelivered({ x }: { x: InboxItem }) {
  return (
    <div className="font-book flex flex-col gap-0.5 px-2 py-1 text-[12px]">
      <span className="text-state-failed flex items-center gap-1.5">
        <CircleAlertIcon className="size-3" /> Not delivered: {x.delivery.reason ?? 'their core refused it'}
      </span>
      <span className="text-muted-foreground truncate">“{x.message.body}”</span>
    </div>
  );
}

/** A message a teammate wrote to you: their words, its choices, Reply and Mark handled. */
function MailRow({ m, onHandled, refresh }: { m: Message; onHandled: (id: string) => void; refresh: () => void }) {
  const [replying, setReplying] = useState(false);
  const [text, setText] = useState('');
  const [said, setSaid] = useState<Said | null>(null);
  const [busy, setBusy] = useState(false);
  const step = async (words: string, fn: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await fn();
      setSaid({ ok: true, text: words });
      onHandled(m.id);
      refresh();
    } catch (e) {
      setSaid({ ok: false, text: `Not sent: ${refusal(e)}` });
    } finally {
      setBusy(false);
    }
  };
  const reply = (body: string, choice?: string) => {
    const b = body.trim() || (choice ? sentence(choice) : '');
    if (!b) return;
    void step(`Replied to ${m.who}.`, () =>
      call('message.reply', choice ? { message: m.id, body: b, choice } : { message: m.id, body: b })
    );
  };
  return (
    <div className="hover:bg-surface-hover rounded-control flex flex-col gap-1.5 px-2 py-1.5">
      <div className="flex items-center gap-1.5 text-[12px]">
        <span className="bg-state-waiting size-1.5 rounded-full" />
        <span className="font-medium">{sender(m)}</span>
        <span className="text-muted-foreground font-book">wrote to you</span>
        <span className="text-muted-foreground font-book ml-auto text-[11px] tabular-nums">{ago(m.createdAtMs)}</span>
      </div>
      <p className="font-book border-border-strong border-l-2 pl-2 text-[13px] leading-snug text-(--text-secondary)">
        {m.body}
      </p>
      <div className="flex flex-wrap items-center gap-1">
        {(m.choices ?? []).map((c, i) => (
          <Button key={c} size="xs" variant={i === 0 ? 'default' : 'ghost'} disabled={busy} onClick={() => reply('', c)}>
            {sentence(c)}
          </Button>
        ))}
        <Button size="xs" variant="ghost" onClick={() => setReplying((r) => !r)}>
          Reply
        </Button>
        <Button
          size="xs"
          variant="ghost"
          disabled={busy}
          onClick={() => void step('Marked handled.', () => callAny('message.markRead', { message: m.id }))}
        >
          Mark handled
        </Button>
      </div>
      {replying && (
        <Inline
          value={text}
          onChange={setText}
          placeholder="Your reply, then Enter"
          action="Send"
          busy={busy}
          onSend={() => reply(text)}
          onCancel={() => setReplying(false)}
        />
      )}
      {said && <SaidLine said={said} />}
    </div>
  );
}

function SaidLine({ said }: { said: Said }) {
  return (
    <p className={cn('font-book flex items-center gap-1 text-[12px]', said.ok ? 'text-state-review' : 'text-state-failed')}>
      {said.ok ? <CheckIcon className="size-3" /> : <CircleAlertIcon className="size-3" />}
      {said.text}
    </p>
  );
}

/** The one-line box under a session or a message. */
function Inline({
  value,
  onChange,
  placeholder,
  action,
  busy,
  onSend,
  onCancel,
  hint,
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder: string;
  action: string;
  busy: boolean;
  onSend: () => void;
  onCancel: () => void;
  hint?: string;
}) {
  return (
    <div className="flex flex-col gap-1 pt-0.5">
      <div className="flex items-center gap-1">
        <InputGroup className="h-7 flex-1">
          <InputGroupInput
            autoFocus
            value={value}
            onChange={(e) => onChange(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') onSend();
              if (e.key === 'Escape') onCancel();
            }}
            placeholder={placeholder}
            aria-label={placeholder}
          />
        </InputGroup>
        <Button size="sm" disabled={busy || !value.trim()} onClick={onSend}>
          {action}
        </Button>
        <Button size="sm" variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
      </div>
      {hint && <p className="text-muted-foreground font-book text-[11px]">{hint}</p>}
    </div>
  );
}

/** The latest thing a run did, as one line: its log's last entry with words.
 *  The log is followed while the row shows, and only new entries are read. */
function useLatest(run: string | null | undefined, who: string | null | undefined) {
  const [line, setLine] = useState<string | null>(null);
  useEffect(() => {
    if (!run) return;
    let log: { n?: number; text?: string }[] | null = null;
    return followRunLog<{ n?: number; text?: string }>(run, (msg) => {
      log = applyRunLog(log, msg);
      const entries = log ?? [];
      for (let i = entries.length - 1; i >= 0; i--) {
        const text = plain(entries[i].text ?? '', who);
        if (text) {
          setLine(text.length > LATEST ? `${text.slice(0, LATEST - 1)}…` : text);
          return;
        }
      }
    });
  }, [run, who]);
  return line;
}

/** One session: its task, state, client and age, the latest thing it did,
 * what you can do with it, and the inline box when one is open. */
const SessionRow = memo(function SessionRow({
  s,
  p,
  task,
  box,
  setBox,
}: {
  s: Session;
  p: Person;
  task: Task | null;
  box: Box | null;
  setBox: (b: Box | null) => void;
}) {
  const ended = s.state === 'ended';
  const title = (task?.fields?.title as string | undefined) ?? sessionName(s);
  const latest = useLatest(!ended ? s.run : null, s.who);
  const open = box?.id === s.id ? box.kind : null;
  const [text, setText] = useState('');
  const [said, setSaid] = useState<Said | null>(null);
  const [busy, setBusy] = useState(false);
  const who = s.who ?? 'your teammate';
  const toggle = (kind: Box['kind']) => {
    setBox(open === kind ? null : { id: s.id, kind });
    setText('');
    setSaid(null);
  };
  const send = async () => {
    const body = text.trim();
    if (!body || !open) return;
    setBusy(true);
    try {
      if (open === 'note' && task) {
        await call('task.comment', { project: task.project, id: task.id, text: body });
        setSaid({ ok: true, text: `Noted on the task. It reaches ${s.who ?? 'them'} through the shared board.` });
      } else {
        await call('message.send', { to: [s.address!], body });
        setSaid({ ok: true, text: `Sent to ${s.who ? `${s.who}'s` : 'their'} agent.` });
      }
      setBox(null);
      setText('');
    } catch (e) {
      const why = refusal(e);
      setSaid({ ok: false, text: /needs to update Dispatch/.test(why) ? why : `Not sent: ${why}` });
    } finally {
      setBusy(false);
    }
  };
  const waiting = p.mail.some((m) => m.from === s.address);
  return (
    <div data-session={s.id} className="hover:bg-surface-hover rounded-control flex flex-col gap-0.5 px-2 py-1.5">
      <div data-columns-row="session" className="flex h-5 items-center gap-2 text-[13px]">
        <span className="min-w-0 flex-1 truncate font-medium">{title}</span>
        <span className="flex shrink-0 items-center gap-0.5">
          {s.run && has('run') && (
            <Button size="xs" variant="ghost" onClick={() => show('run', { run: s.run! })}>
              Follow
            </Button>
          )}
          {task && (
            <Button data-col="open" size="xs" variant="ghost" onClick={() => openTask(task)}>
              Open task
            </Button>
          )}
          {/* Not offered, each of these two keeps its place. */}
          {(!ended && s.address) || task ? (
            <Button
              data-col="message"
              size="xs"
              variant="ghost"
              className={cn((ended || !s.address) && 'invisible')}
              data-on={open === 'message' || undefined}
              onClick={() => toggle('message')}
            >
              Message
            </Button>
          ) : null}
          {(task || s.run || (!ended && s.address)) && (
            <Button
              data-col="note"
              size="xs"
              variant="ghost"
              className={cn(!task && 'invisible')}
              data-on={open === 'note' || undefined}
              onClick={() => toggle('note')}
            >
              Note on task
            </Button>
          )}
        </span>
      </div>
      <div data-columns-row="about" className="text-muted-foreground font-book flex items-center gap-2.5 text-[12px]">
        <span className={cn(STATE[s.state ?? ''] ?? '')}>{s.state ?? 'no status'}</span>
        {waiting ? (
          <span className="text-state-waiting">waiting on you</span>
        ) : (
          s.state === 'blocked' && <span className="min-w-0 truncate">waiting on {waitingOn(s)}</span>
        )}
        <span className="flex-1" />
        <RowCell col="client" className="w-20 font-mono text-[11px]">
          {s.client}
        </RowCell>
        <RowCell col="time" className="w-20 text-right tabular-nums">
          {ended ? `ran ${lasted(s.startedAtMs, s.endedAtMs)}` : lasted(s.startedAtMs)}
        </RowCell>
      </div>
      {latest && <p className="font-book truncate text-[12px] text-(--text-secondary)">{latest}</p>}
      {open && (
        <Inline
          value={text}
          onChange={setText}
          placeholder={open === 'note' ? 'A note on the task, then Enter' : 'Write to their agent, then Enter'}
          action={open === 'note' ? 'Add note' : 'Send'}
          busy={busy}
          onSend={() => void send()}
          onCancel={() => setBox(null)}
          hint={
            open === 'note'
              ? `Adds a note on the task; ${who} sees it on the shared board.`
              : `Goes to ${who}'s agent as a message. Their core runs it; you cannot take it over.`
          }
        />
      )}
      {p.lost
        .filter((x) => x.delivery.recipient === s.address)
        .map((x) => (
          <Undelivered key={x.message.id} x={x} />
        ))}
      {said && <SaidLine said={said} />}
    </div>
  );
});

const STATE: Record<string, string> = {
  working: 'text-state-working',
  blocked: 'text-state-waiting',
  failed: 'text-state-failed',
  done: 'text-state-review',
};
