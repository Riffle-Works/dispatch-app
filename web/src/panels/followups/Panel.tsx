// Follow-ups: the todo items your sessions and runs left you, so they stop
// getting lost in chat. Grouped by the session that produced them, each
// group showing that session's live state; a row finishes, snoozes, becomes
// a task or opens its session in one click. Agents file them with the
// `followup_add` tool, and the core captures the "Follow-ups" / "Next steps"
// list from every final message.
import { XIcon } from 'lucide-react';
import { useCallback, useMemo, useState } from 'react';

import { Empty } from '@/components/Empty';
import { FollowupRow, openSource, useFollowups } from '@/components/followups';
import { groupsOf, rowsOf } from '@/components/followups-model';
import { VirtualList } from '@/components/VirtualList';
import { StateDot, stateTone } from '@/components/session-state';
import type { CoreMethods } from '@/core/methods.gen';
import { useCoreState, useList, useRuns, useTasks } from '@/core/store';
import { sessionName as namedSession } from '@/lib/names';
import { cn } from '@/lib/utils';
import { PanelHeader } from '@/shell/layout';
import { show, usePanelArgs } from '@/shell/nav';
import { useFrame } from '@/shell/frame';
import { GroupHeader } from '@/ui/ai/group-header';
import { IconButton } from '@/ui/ai/icon-button';
import { ToggleGroup, ToggleGroupItem } from '@/ui/toggle-group';

type Session = CoreMethods['session.list']['result']['sessions'][number];
type Terminal = CoreMethods['terminal.list']['result']['terminals'][number];
type Args = { session?: string };
type Show = 'open' | 'snoozed';

/** Collapsed groups, kept per viewer. */
function savedCollapsed(): Set<string> {
  try {
    return new Set(JSON.parse(localStorage.getItem('followups.collapsed') ?? '[]') as string[]);
  } catch {
    return new Set();
  }
}

/** A session's name as the Sessions list says it: its run's task, its label, what it last
 * said, its terminal's name. */
function sessionTitle(
  s: Session | null,
  id: string | null,
  names: { terminal: Map<string, string>; runTask: Map<string, string> }
): string {
  if (!s) return id ? 'A session' : 'Filed by you';
  return (
    names.runTask.get(s.id) ||
    (s.terminal && !s.label && !s.purpose ? names.terminal.get(s.terminal) : undefined) ||
    namedSession(s)
  );
}


export default function Followups() {
  const frame = useFrame();
  const core = useCoreState();
  const args = usePanelArgs<Args>('followups');
  const [showing, setShowing] = useState<Show>('open');
  const [collapsed, setCollapsed] = useState(savedCollapsed);
  const sessions = useList<Session>('sessions');
  const bySession = useMemo(() => new Map(sessions.map((s) => [s.id, s])), [sessions]);
  const terminals = useList<Terminal>('terminals');
  const tasks = useTasks();
  const runs = useRuns();
  const names = useMemo(() => {
    const titles = new Map(tasks.map((t) => [t.id, String(t.fields.title ?? t.key ?? 'Untitled')]));
    const runTask = new Map<string, string>();
    for (const r of runs) if (r.session && titles.has(r.task)) runTask.set(r.session, titles.get(r.task)!);
    return { terminal: new Map(terminals.map((t) => [t.id, t.name || t.argv.join(' ')])), runTask };
  }, [terminals, tasks, runs]);
  const all = useFollowups({ session: args.session, snoozed: true });
  const now = Date.now();
  const shown = useMemo(
    () => all.filter((f) => (showing === 'snoozed') === (f.state === 'snoozed' && (f.snoozedUntilMs ?? 0) > now)),
    [all, showing, now]
  );
  const snoozedCount = all.length - all.filter((f) => f.state !== 'snoozed' || (f.snoozedUntilMs ?? 0) <= now).length;
  const groups = useMemo(() => groupsOf(shown, bySession), [shown, bySession]);
  const rows = useMemo(() => rowsOf(groups, collapsed), [groups, collapsed]);
  const listed = rows.reduce((n, r) => n + (r.kind === 'followup' ? 1 : 0), 0);
  // The same opener until the follow-ups or sessions change, so a run's update redraws no row.
  const opens = useMemo(
    () => new Map(all.map((f) => [f.id, openSource(f, (id) => bySession.get(id)?.terminal)])),
    [all, bySession]
  );

  const toggle = useCallback((key: string) => {
    setCollapsed((c) => {
      const n = new Set(c);
      if (n.has(key)) n.delete(key);
      else n.add(key);
      try {
        localStorage.setItem('followups.collapsed', JSON.stringify([...n]));
      } catch {}
      return n;
    });
  }, []);

  const connected = core.state === 'connected';
  const only = args.session ? bySession.get(args.session) : undefined;
  return (
    <div className="flex h-full min-h-0 flex-col">
      <PanelHeader inset={frame.sidebarHidden} title="Follow-ups">
        {connected && (
          <span className="text-muted-foreground font-book text-[12px] tabular-nums">
            {all.length - snoozedCount} open
          </span>
        )}
        {args.session && (
          <span className="bg-surface-control font-book flex h-6 items-center gap-1 rounded-full pr-0.5 pl-2 text-[12px]">
            <span className="max-w-48 truncate">{sessionTitle(only ?? null, args.session, names)}</span>
            <IconButton label="Show every session's" className="size-5" onClick={() => show('followups', {})}>
              <XIcon />
            </IconButton>
          </span>
        )}
        <div data-tauri-drag-region className="h-full flex-1" />
        <ToggleGroup
          value={[showing]}
          onValueChange={(v) => v[0] && setShowing(v[0] as Show)}
          aria-label="Show"
          size="sm"
        >
          <ToggleGroupItem value="open" className="px-2 text-[12px]">
            Open
          </ToggleGroupItem>
          <ToggleGroupItem value="snoozed" className="px-2 text-[12px]">
            Snoozed{snoozedCount > 0 ? ` ${snoozedCount}` : ''}
          </ToggleGroupItem>
        </ToggleGroup>
      </PanelHeader>
      {!connected ? (
        <Empty className="m-auto">Follow-ups appear once a core is connected.</Empty>
      ) : groups.length === 0 ? (
        <Empty className="m-auto">
          {showing === 'snoozed'
            ? 'Nothing snoozed.'
            : 'No follow-ups. When a session ends a turn with a "Follow-ups" or "Next steps" list, its items land here.'}
        </Empty>
      ) : (
        <VirtualList
          tabStops
          className="px-1.5 pb-2"
          items={rows}
          size={(r) => (r.kind === 'group' && !r.first ? 36 : 32)}
          itemKey={(r) => r.key}
          render={(r) => {
            if (r.kind === 'followup')
              return <FollowupRow f={r.f} open={opens.get(r.f.id)} at={r.at} of={listed} />;
            const g = r.group;
            const s = g.session;
            return (
              <div className={cn(!r.first && 'pt-1')}>
                <div className="cursor-pointer" onClick={() => toggle(g.key)}>
                  <GroupHeader
                    className="h-8 rounded-[6px]"
                    icon={g.id ? <StateDot state={s?.state ?? 'ended'} /> : undefined}
                    name={<span className="truncate">{sessionTitle(s, g.id, names)}</span>}
                    count={g.items.length}
                    collapsed={collapsed.has(g.key)}
                    onToggle={() => {}}
                    actions={
                      g.id ? (
                        <span className={cn('font-book text-[12px]', stateTone(s?.state ?? 'ended').ink)}>
                          {s?.state ?? 'gone'}
                        </span>
                      ) : undefined
                    }
                  />
                </div>
              </div>
            );
          }}
        />
      )}
    </div>
  );
}
