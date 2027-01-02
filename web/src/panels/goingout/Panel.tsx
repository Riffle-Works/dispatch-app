// Beside the Overseer: your open follow-ups, then what is going out: runs at
// work, ready to land, and failed. From the core's `followups` and `runs`
// lists (streamed; nothing is fetched). A part with nothing in it is left out.
import { PanelRightCloseIcon } from 'lucide-react';
import { memo, type ReactNode, useMemo } from 'react';

import { Empty } from '@/components/Empty';
import { isAsk } from '@/components/asks';
import { type Followup, FollowupRow, openFollowup, useFollowups } from '@/components/followups';
import { ProjectMark } from '@/components/project-color';
import { StopRun } from '@/components/StopRun';
import { VirtualList } from '@/components/VirtualList';
import { failedNow, WORK, type WorkState, workState } from '@/components/work-state';
import { type Run, useList, useOverseer, useRuns, useTasks } from '@/core/store';
import { isOutOfUsage } from '@/lib/usage';
import { notDoneLabel } from '@/lib/completion';
import { cn } from '@/lib/utils';
import type { Session } from '@/panels/sessions/model';
import { PanelHeader } from '@/shell/layout';
import { show } from '@/shell/nav';
import { openTaskModal } from '@/shell/task-modal';
import { useFrame } from '@/shell/frame';
import { RowCell } from '@/ui/ai/columns';
import { GroupHeader } from '@/ui/ai/group-header';
import { IconButton } from '@/ui/ai/icon-button';
import { ListRow } from '@/ui/ai/list-row';
import { Button } from '@/ui/button';

/** As work goes. What needs you is Coming in's to say, and the ask is in the conversation. */
const ORDER: WorkState[] = ['working', 'ready', 'failed'];

// What a run's section does not say already.
const STATE_WORDS: Record<string, string> = {
  starting: 'starting',
  working: '',
  fixing: 'fixing',
  waiting: 'waits on you',
  checking: 'checking',
  reviewing: 'in review',
  ready: '',
  'pr-open': 'PR open',
  failed: '',
  'checks-failed': 'checks failed',
};

/** A run's row, by its project's colour: its section says its state. Opens its task. */
function RunRow({ r, title, state }: { r: Run; title: string; state: WorkState }) {
  const says = isOutOfUsage(r) ? 'out of usage' : (notDoneLabel(r)?.toLowerCase() ?? STATE_WORDS[r.state] ?? r.state);
  return (
    <ListRow
      role="button"
      className="h-8 px-2"
      onClick={() => openTaskModal(r.project, r.task)}
      leading={<ProjectMark named id={r.project} />}
      title={title}
      trailing={
        // One column for both: what the run is doing, and Stop over it on hover.
        (says || state === 'working') && (
          <RowCell col="state" className="grid w-24 items-center overflow-visible *:[grid-area:1/1]">
            <span
              className={cn(
                'font-book text-muted-foreground truncate text-[11px]',
                state === 'working' && 'group-focus-within/row:opacity-0 group-hover/row:opacity-0'
              )}
            >
              {says}
            </span>
            {state === 'working' && (
              <span className="flex justify-end opacity-0 transition-opacity duration-100 group-hover/row:opacity-100 focus-within:opacity-100">
                <StopRun run={r.id} className="h-5" />
              </span>
            )}
          </RowCell>
        )
      }
    />
  );
}

/** The runs in one state, under its glyph and colour; nothing when there are none. */
function Section({ state, count, children }: { state: WorkState; count: number; children: ReactNode }) {
  if (count === 0) return null;
  const { says } = WORK[state];
  return (
    <section aria-label={says} className="flex flex-col">
      <GroupHeader state={state} name={says} count={count} className="mt-1.5 mb-0.5" />
      {children}
    </section>
  );
}

/** Your open follow-ups, newest first. Memoised, its openers too: runs change often, these need not redraw. */
const Followups = memo(function Followups({ items }: { items: Followup[] }) {
  const sessions = useList<Session>('sessions');
  const opens = useMemo(() => {
    const by = new Map(sessions.map((s) => [s.id, s.terminal]));
    return new Map(items.map((f) => [f.id, openFollowup(f, (id) => by.get(id))]));
  }, [items, sessions]);
  return (
    <VirtualList
      measured
      tabStops
      label="Follow-ups"
      // As tall as its rows, and scrolling once the runs under it leave no more room.
      className="min-h-24 flex-initial px-1.5 pb-2 [contain:content]"
      items={items}
      size={() => 52}
      itemKey={(f) => f.id}
      render={(f, i) => <FollowupRow wrap f={f} open={opens.get(f.id)} at={i + 1} of={items.length} />}
    />
  );
});

export default function GoingOut() {
  const followups = useFollowups();
  const runs = useRuns();
  const tasks = useTasks();
  const frame = useFrame();
  const titles = useMemo(() => new Map(tasks.map((t) => [t.id, String(t.fields.title ?? t.key ?? 'Untitled')])), [tasks]);
  const items = useOverseer().items;
  const groups = useMemo(() => {
    const asking = new Set(items.filter(isAsk).map((i) => i.run));
    const by: Record<WorkState, Run[]> = { needs: [], working: [], ready: [], failed: [] };
    for (const r of runs) {
      const state = workState(r, asking.has(r.id));
      if (state) by[state].push(r);
    }
    by.failed = by.failed.filter(failedNow(runs, tasks)).slice(-10);
    return by;
  }, [runs, items, tasks]);
  const waits = followups.length > 0;
  const going = ORDER.reduce((n, state) => n + groups[state].length, 0);
  return (
    <div className="flex h-full min-h-0 flex-col">
      <PanelHeader title={waits ? 'Follow-ups' : 'Going out'}>
        {waits && (
          <span className="text-muted-foreground font-book text-[12px] tabular-nums">{followups.length}</span>
        )}
        <div className="flex-1" />
        {waits && (
          <Button size="xs" variant="ghost" className="text-muted-foreground" onClick={() => show('followups', {})}>
            All
          </Button>
        )}
        <IconButton label="Hide (⌥⌘])" onClick={frame.right.toggle}>
          <PanelRightCloseIcon />
        </IconButton>
      </PanelHeader>
      {waits && <Followups items={followups} />}
      {going > 0 ? (
        <div
          className={cn(
            'min-h-0 overflow-y-auto px-1.5 pb-2',
            waits ? 'border-border-subtle max-h-1/2 shrink-0 border-t' : 'flex-1'
          )}
        >
          {ORDER.map((state) => (
            <Section key={state} state={state} count={groups[state].length}>
              {groups[state].map((r) => (
                <RunRow key={r.id} r={r} state={state} title={titles.get(r.task) ?? r.task} />
              ))}
            </Section>
          ))}
        </div>
      ) : (
        !waits && <Empty className="m-auto">Nothing going out.</Empty>
      )}
    </div>
  );
}
