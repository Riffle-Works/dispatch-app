// Sessions: every session on this machine and what it is doing, then
// teammates' sessions in the projects you share (defaults/mods/sessions).
// Blocked ones come first, because a blocked agent waits on you. A row opens
// its run, its terminal or its session page; a teammate's runs on their
// machine, so it opens their task.
// One virtualized list of 32px rows: a hundred agents cost what ten do.
import { useVirtualizer } from '@tanstack/react-virtual';
import { DownloadIcon, HistoryIcon, ListTodoIcon, SearchIcon } from 'lucide-react';
import { memo, useCallback, useDeferredValue, useMemo, useRef, useState } from 'react';

import { Empty } from '@/components/Empty';
import { ago, useOpenBySession } from '@/components/followups';
import { StateDot, stateTone } from '@/components/session-state';
import { type Imported, useImports } from '@/core/imports';
import { useCoreState, useList, useOverseer, useProjects, useRuns, useTasks } from '@/core/store';
import { groupChats } from '@/lib/chats';
import { cn } from '@/lib/utils';
import { PanelHeader } from '@/shell/layout';
import { openImport } from '@/shell/import-chats';
import { show } from '@/shell/nav';
import { openTarget as go } from '@/shell/task-modal';
import { useFrame } from '@/shell/frame';
import { GroupHeader } from '@/ui/ai/group-header';
import { IconButton } from '@/ui/ai/icon-button';
import { ListRow } from '@/ui/ai/list-row';
import { Button } from '@/ui/button';
import { InputGroup, InputGroupAddon, InputGroupInput } from '@/ui/input-group';

import { Chats } from './Chats';
import {
  GROUPS,
  groupOf,
  openTarget,
  type RowModel,
  rowsOf,
  type Session,
  type Terminal,
  theirs,
  waitingOn,
} from './model';

type Row =
  | { kind: 'group'; group: number; count: number }
  | { kind: 'project'; group: number; name: string }
  | { kind: 'session'; m: RowModel }
  | { kind: 'chat'; c: Imported };

/** Collapsed groups, kept per viewer; Quiet and Ended start collapsed. */
const FOLDED = 'sessions.folded';
function savedCollapsed(): Set<string> {
  try {
    const v = localStorage.getItem(FOLDED);
    return new Set(v === null ? ['quiet', 'ended'] : (JSON.parse(v) as string[]));
  } catch {
    return new Set(['quiet', 'ended']);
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
  const projects = useProjects();
  const [words, setWords] = useState('');
  const query = useDeferredValue(words.trim().toLowerCase());
  const [collapsed, setCollapsed] = useState(savedCollapsed);
  const followups = useOpenBySession();
  // Sessions an open question or approval names: only these need you.
  const items = useOverseer().items;
  const asks = useMemo(() => new Set(items.flatMap((i) => (i.session ? [i.session] : []))), [items]);

  const imports = useImports();
  const titles = useMemo(
    () => new Map(imports.flatMap((c) => (c.session ? [[c.session, c.title] as const] : []))),
    [imports]
  );
  const all = useMemo(
    () => rowsOf(sessions, terminals, tasks, runs, projects, asks, titles),
    [sessions, terminals, tasks, runs, projects, asks, titles]
  );
  const live = useMemo(() => sessions.filter((s) => !theirs(s) && s.state !== 'ended').length, [sessions]);
  const blocked = useMemo(() => sessions.filter((s) => groupOf(s, asks) === 0).length, [sessions, asks]);
  const rows = useMemo(() => {
    const shown =
      query === ''
        ? all
        : all.filter(
            (m) =>
              m.title.toLowerCase().includes(query) ||
              (m.project ?? '').toLowerCase().includes(query) ||
              (m.s.client ?? '').toLowerCase().includes(query)
          );
    // One that runs is the session it runs as, above.
    const resting = groupChats(
      imports.filter((c) => !c.session),
      projects
    ).flatMap((g) => {
      const chats = g.name.toLowerCase().includes(query)
        ? g.chats
        : g.chats.filter((c) => c.title.toLowerCase().includes(query));
      return chats.length === 0 ? [] : [{ ...g, chats }];
    });
    const out: Row[] = [];
    GROUPS.forEach((g, i) => {
      if (g.key === 'imported') {
        if (resting.length === 0) return;
        out.push({ kind: 'group', group: i, count: resting.reduce((n, p) => n + p.chats.length, 0) });
        if (collapsed.has(g.key) && query === '') return;
        for (const p of resting) {
          if (resting.length > 1) out.push({ kind: 'project', group: i, name: p.name });
          for (const c of p.chats) out.push({ kind: 'chat', c });
        }
        return;
      }
      const members = shown.filter((m) => groupOf(m.s, asks) === i);
      if (members.length === 0) return;
      out.push({ kind: 'group', group: i, count: members.length });
      // A filter looks through collapsed groups too.
      if (!collapsed.has(GROUPS[i].key) || query !== '') {
        // Within a group, by project: each project's sessions under its name.
        const byProject = [...members].sort((a, b) =>
          (a.project ?? '\uffff').localeCompare(b.project ?? '\uffff')
        );
        const several = new Set(members.map((m) => m.project)).size > 1;
        let last: string | null | undefined;
        for (const m of byProject) {
          if (several && m.project !== last)
            out.push({ kind: 'project', group: i, name: m.project ?? 'No project' });
          last = m.project;
          out.push({ kind: 'session', m });
        }
      }
    });
    return out;
  }, [all, query, collapsed, asks, imports, projects]);

  const toggle = useCallback((key: string) => {
    setCollapsed((c) => {
      const n = new Set(c);
      if (n.has(key)) n.delete(key);
      else n.add(key);
      try {
        localStorage.setItem(FOLDED, JSON.stringify([...n]));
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
        {connected && (
          <IconButton label="Import Claude sessions" title="Import Claude sessions" onClick={openImport}>
            <DownloadIcon />
          </IconButton>
        )}
        {connected && (
          <InputGroup className="h-7 w-48">
            <InputGroupAddon>
              <SearchIcon aria-hidden />
            </InputGroupAddon>
            <InputGroupInput
              data-bench="sessions-filter"
              value={words}
              onChange={(e) => setWords(e.target.value)}
              placeholder="Search"
              aria-label="Search sessions and past chats"
            />
          </InputGroup>
        )}
      </PanelHeader>
      {!connected ? (
        <Empty className="m-auto">Waiting for the core…</Empty>
      ) : sessions.length === 0 && imports.length === 0 ? (
        <div className="m-auto flex flex-col items-center gap-2">
          <Empty>No sessions</Empty>
          <Button size="sm" onClick={openImport}>
            Import from Claude
          </Button>
        </div>
      ) : rows.length === 0 ? (
        <Empty className="m-auto">No matches.</Empty>
      ) : (
        <List
          rows={rows}
          collapsed={query === '' ? collapsed : none}
          onToggle={toggle}
          followups={followups}
        />
      )}
      {connected && query.length > 1 && <Chats query={query} />}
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
    estimateSize: (i) =>
      rows[i].kind === 'group' ? (i > 0 ? 36 : 32) : rows[i].kind === 'project' ? 24 : 32,
    getItemKey: (i) => {
      const r = rows[i];
      return r.kind === 'group'
        ? `g:${r.group}`
        : r.kind === 'project'
          ? `p:${r.group}:${r.name}`
          : r.kind === 'chat'
            ? `c:${r.c.id}`
            : r.m.s.id;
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
              ) : row.kind === 'project' ? (
                <div className="text-muted-foreground font-book flex h-6 items-end px-2 pb-0.5 text-[11px]">
                  {row.name}
                </div>
              ) : row.kind === 'chat' ? (
                <ChatRow c={row.c} />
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

/** An imported session nobody runs now: a click opens what was said in it. */
const ChatRow = memo(function ChatRow({ c }: { c: Imported }) {
  return (
    <ListRow
      role="listitem"
      data-chat={c.id}
      className="h-8 px-2"
      leading={<HistoryIcon />}
      title={c.title}
      date={ago(c.updatedAtMs)}
      onClick={() => show('chat', { chat: c.id })}
    />
  );
});

// Memoized on its model: the list's identity changes only when an event does.
const SessionRow = memo(function SessionRow({ m, followups }: { m: RowModel; followups: number }) {
  const { s, title, said } = m;
  const other = theirs(s);
  const tone = stateTone(s.state);
  const waiting = waitingOn(s);
  const target = openTarget(m);
  const open = target ? () => go(target) : undefined;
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
          {waiting && <span className="text-state-waiting max-w-48 truncate">needs {waiting}</span>}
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
          {!waiting && <span className={cn('w-14 text-right', tone.ink)}>{s.state ?? ''}</span>}
        </span>
      }
      onClick={open}
    />
  );
});
