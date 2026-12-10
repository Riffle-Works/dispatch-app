// Sessions: every session on this machine and what it is doing, then
// teammates' sessions in the projects you share (defaults/mods/sessions).
// Blocked ones come first, because a blocked agent waits on you. A row opens
// its terminal; a teammate's runs on their machine, so it opens their task.
// One virtualized list of 32px rows: a hundred agents cost what ten do.
import { useVirtualizer } from '@tanstack/react-virtual';
import { ListTodoIcon, SearchIcon } from 'lucide-react';
import { memo, useCallback, useDeferredValue, useMemo, useRef, useState } from 'react';

import { Empty } from '@/components/Empty';
import { useOpenBySession } from '@/components/followups';
import { StateDot, stateTone } from '@/components/session-state';
import { useCoreState, useList, useRuns, useTasks } from '@/core/store';
import { cn } from '@/lib/utils';
import { PanelHeader } from '@/shell/layout';
import { show } from '@/shell/nav';
import { useFrame } from '@/shell/frame';
import { GroupHeader } from '@/ui/ai/group-header';
import { ListRow } from '@/ui/ai/list-row';
import { InputGroup, InputGroupAddon, InputGroupInput } from '@/ui/input-group';

import {
  ago,
  GROUPS,
  groupOf,
  type RowModel,
  rowsOf,
  type Session,
  type Terminal,
  theirs,
  waitingOn,
} from './model';

type Row = { kind: 'group'; group: number; count: number } | { kind: 'session'; m: RowModel };

/** Collapsed groups, kept per viewer; Ended starts collapsed. */
function savedCollapsed(): Set<string> {
  try {
    const v = localStorage.getItem('sessions.collapsed');
    return new Set(v === null ? ['ended'] : (JSON.parse(v) as string[]));
  } catch {
    return new Set(['ended']);
  }
}

const noop = () => {};

export default function Sessions() {
  const frame = useFrame();
  const core = useCoreState();
  const sessions = useList<Session>('sessions');
  const terminals = useList<Terminal>('terminals');
  const tasks = useTasks();
  const runs = useRuns();
  const [words, setWords] = useState('');
  const query = useDeferredValue(words.trim().toLowerCase());
  const [collapsed, setCollapsed] = useState(savedCollapsed);
  const followups = useOpenBySession();

  const all = useMemo(() => rowsOf(sessions, terminals, tasks, runs), [sessions, terminals, tasks, runs]);
  const live = useMemo(() => sessions.filter((s) => !theirs(s) && s.state !== 'ended').length, [sessions]);
  const blocked = useMemo(() => sessions.filter((s) => groupOf(s) === 0).length, [sessions]);
  const rows = useMemo(() => {
    const shown =
      query === ''
        ? all
        : all.filter(
            (m) =>
              m.title.toLowerCase().includes(query) ||
              m.s.id.includes(query) ||
              (m.s.client ?? '').toLowerCase().includes(query)
          );
    const out: Row[] = [];
    GROUPS.forEach((_, i) => {
      const members = shown.filter((m) => groupOf(m.s) === i);
      if (members.length === 0) return;
      out.push({ kind: 'group', group: i, count: members.length });
      // A filter looks through collapsed groups too.
      if (!collapsed.has(GROUPS[i].key) || query !== '')
        for (const m of members) out.push({ kind: 'session', m });
    });
    return out;
  }, [all, query, collapsed]);

  const toggle = useCallback((key: string) => {
    setCollapsed((c) => {
      const n = new Set(c);
      if (n.has(key)) n.delete(key);
      else n.add(key);
      try {
        localStorage.setItem('sessions.collapsed', JSON.stringify([...n]));
      } catch {}
      return n;
    });
  }, []);

  const connected = core.state === 'connected';
  return (
    <div className="flex h-full min-h-0 flex-col">
      <PanelHeader inset={frame.sidebarHidden} title="Sessions">
        {connected && (
          <span className="text-muted-foreground font-book text-[12px] tabular-nums">{live} live</span>
        )}
        {connected && blocked > 0 && (
          <span className="text-state-waiting flex items-center gap-1.5 text-[12px] tabular-nums">
            <StateDot state="blocked" className="size-1.5" />
            {blocked} need{blocked === 1 ? 's' : ''} you
          </span>
        )}
        <div data-tauri-drag-region className="h-full flex-1" />
        {sessions.length > 0 && (
          <InputGroup className="h-7 w-48">
            <InputGroupAddon>
              <SearchIcon aria-hidden />
            </InputGroupAddon>
            <InputGroupInput
              data-bench="sessions-filter"
              value={words}
              onChange={(e) => setWords(e.target.value)}
              placeholder="Filter"
              aria-label="Filter sessions"
            />
          </InputGroup>
        )}
      </PanelHeader>
      {!connected ? (
        <Empty className="m-auto">Sessions appear once a core is connected.</Empty>
      ) : sessions.length === 0 ? (
        <Empty className="m-auto">
          No sessions yet. Tell the Overseer what you want, or start an agent from a task.
        </Empty>
      ) : rows.length === 0 ? (
        <Empty className="m-auto">No session matches.</Empty>
      ) : (
        <List rows={rows} collapsed={query === '' ? collapsed : none} onToggle={toggle} followups={followups} />
      )}
    </div>
  );
}

const none = new Set<string>();

const List = memo(function List({
  rows,
  collapsed,
  onToggle,
  followups,
}: {
  rows: Row[];
  collapsed: Set<string>;
  onToggle: (key: string) => void;
  followups: Map<string, number>;
}) {
  const scroller = useRef<HTMLDivElement>(null);
  const v = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scroller.current,
    estimateSize: (i) => (rows[i].kind === 'group' ? (i > 0 ? 36 : 32) : 32),
    getItemKey: (i) => {
      const r = rows[i];
      return r.kind === 'group' ? `g:${r.group}` : r.m.s.id;
    },
    overscan: 8,
    useFlushSync: false,
  });
  return (
    <div
      ref={scroller}
      data-bench-scroll
      className="min-h-0 flex-1 overflow-y-auto px-1.5 pb-2 [contain:strict]"
      role="list"
    >
      <div style={{ height: v.getTotalSize(), position: 'relative' }}>
        {v.getVirtualItems().map((item) => {
          const row = rows[item.index];
          return (
            <div
              key={item.key}
              className={cn(row.kind === 'group' && item.index > 0 && 'pt-1')}
              style={{
                position: 'absolute',
                top: 0,
                left: 0,
                right: 0,
                height: item.size,
                transform: `translateY(${item.start}px)`,
              }}
            >
              {row.kind === 'group' ? (
                <Group
                  group={row.group}
                  count={row.count}
                  collapsed={collapsed.has(GROUPS[row.group].key)}
                  onToggle={onToggle}
                />
              ) : (
                <SessionRow m={row.m} followups={followups.get(row.m.s.id) ?? 0} />
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
});

const Group = memo(function Group({
  group,
  count,
  collapsed,
  onToggle,
}: {
  group: number;
  count: number;
  collapsed: boolean;
  onToggle: (key: string) => void;
}) {
  const g = GROUPS[group];
  // The whole bar toggles (the chevron's click bubbles up to it).
  return (
    <div className="cursor-pointer" data-group={g.key} onClick={() => onToggle(g.key)}>
      <GroupHeader
        className="h-8 rounded-[6px]"
        tint={g.tint}
        name={<span className={cn(g.key === 'needs' && 'text-state-waiting')}>{g.title}</span>}
        count={count}
        collapsed={collapsed}
        onToggle={noop}
      />
    </div>
  );
});

// Memoized on its model: the list's identity changes only when an event does.
const SessionRow = memo(function SessionRow({ m, followups }: { m: RowModel; followups: number }) {
  const { s, title, said, task } = m;
  const other = theirs(s);
  const tone = stateTone(s.state);
  const waiting = waitingOn(s);
  const open = !other
    ? s.terminal
      ? () => show('terminal', { terminal: s.terminal })
      : undefined
    : task
      ? () => show('task', { project: task.project, id: task.id })
      : undefined;
  const pct = s.status?.progress != null ? Math.max(0, Math.min(100, s.status.progress)) : null;
  return (
    <ListRow
      role="listitem"
      data-session={s.id}
      className="h-8 px-2"
      leading={<StateDot state={s.state} ring={other} />}
      title={
        <span className="flex min-w-0 items-baseline gap-2">
          <span className="truncate">{title}</span>
          {said && (
            <span className="text-muted-foreground font-book min-w-0 truncate text-[12px]">{said}</span>
          )}
        </span>
      }
      trailing={
        <span className="font-book flex shrink-0 items-center gap-2.5 text-[12px]">
          {waiting && <span className="text-state-waiting max-w-48 truncate">waiting on {waiting}</span>}
          {followups > 0 && (
            <button
              type="button"
              data-followups={followups}
              className="text-muted-foreground hover:text-foreground flex items-center gap-1 tabular-nums"
              title="Its follow-ups"
              onClick={(e) => {
                e.stopPropagation();
                show('followups', { session: s.id });
              }}
            >
              <ListTodoIcon className="size-3" />
              {followups}
            </button>
          )}
          {other && (
            <span className="text-muted-foreground max-w-40 truncate">
              {s.who ? `by ${s.who}` : `on ${s.machine ?? 'another machine'}`}
            </span>
          )}
          {pct !== null && (
            <span className="bg-surface-active h-1 w-12 overflow-hidden rounded-full" title={`${pct}%`}>
              <span className={cn('block h-full rounded-full', tone.dot)} style={{ width: `${pct}%` }} />
            </span>
          )}
          <span className={cn('w-14 text-right', tone.ink)}>{s.state ?? 'no status'}</span>
          <span className="text-muted-foreground w-20 truncate font-mono text-[11px]">
            {s.client ?? s.kind}
          </span>
          <span className="text-muted-foreground w-7 text-right tabular-nums">{ago(s.startedAtMs)}</span>
        </span>
      }
      onClick={open}
    />
  );
});
