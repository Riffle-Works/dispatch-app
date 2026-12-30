// Beside the Overseer: your open follow-ups, then what is going out: runs at
// work, runs ready to land, and runs that failed. From the core's `followups`
// and `runs` lists (streamed; nothing is fetched). A part with nothing in it
// is left out.
import { CircleAlertIcon, LoaderCircleIcon, PanelRightCloseIcon, PlaneLandingIcon } from 'lucide-react';
import { memo, type ReactNode, useMemo } from 'react';

import { Empty } from '@/components/Empty';
import { isAsk } from '@/components/asks';
import { type Followup, FollowupRow, openFollowup, useFollowups } from '@/components/followups';
import { StopRun } from '@/components/StopRun';
import { VirtualList } from '@/components/VirtualList';
import { type Run, useList, useOverseer, useRuns, useTasks } from '@/core/store';
import { isOutOfUsage } from '@/lib/usage';
import { cn } from '@/lib/utils';
import type { Session } from '@/panels/sessions/model';
import { PanelHeader } from '@/shell/layout';
import { show } from '@/shell/nav';
import { openTaskModal } from '@/shell/task-modal';
import { useFrame } from '@/shell/frame';
import { IconButton } from '@/ui/ai/icon-button';
import { ListRow } from '@/ui/ai/list-row';
import { Button } from '@/ui/button';

const WORKING = new Set(['starting', 'working', 'fixing', 'waiting', 'checking', 'reviewing']);
const READY = new Set(['ready', 'pr-open']);
const FAILED = new Set(['failed', 'checks-failed']);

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

/** A run's row; a run held on an ask says Needs you, and opens on it (the ask itself is pinned
 *  in the conversation beside this). */
function RunRow({ r, title, asks }: { r: Run; title: string; asks: boolean }) {
  const Icon = WORKING.has(r.state)
    ? LoaderCircleIcon
    : READY.has(r.state)
      ? PlaneLandingIcon
      : CircleAlertIcon;
  return (
    <ListRow
      role="button"
      className="h-8 px-2"
      onClick={() => openTaskModal(r.project, r.task)}
      leading={
        <Icon
          className={cn(
            WORKING.has(r.state)
              ? 'text-state-working'
              : READY.has(r.state)
                ? 'text-state-ready'
                : 'text-state-failed',
            r.state === 'waiting' && 'text-state-waiting'
          )}
        />
      }
      title={title}
      trailing={
        <span className="flex items-center gap-1.5">
          <span
            className={cn('font-book text-[11px] tabular-nums', asks ? 'text-state-waiting font-medium' : 'text-muted-foreground')}
          >
            {asks ? 'Needs you' : isOutOfUsage(r) ? 'out of usage' : (STATE_WORDS[r.state] ?? r.state)}
          </span>
          {WORKING.has(r.state) && <StopRun run={r.id} className="h-5" />}
        </span>
      }
    />
  );
}

/** Runs in one state; nothing when there are none. */
function Section({ title, count, children }: { title: string; count: number; children: ReactNode }) {
  if (count === 0) return null;
  return (
    <section aria-label={title} className="flex flex-col">
      <div className="text-muted-foreground flex h-7 items-center gap-1.5 px-2 text-[11px] font-medium">
        {title}
        <span className="font-book tabular-nums">{count}</span>
      </div>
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
  const groups = useMemo(
    () => ({
      working: runs.filter((r) => WORKING.has(r.state)),
      ready: runs.filter((r) => READY.has(r.state)),
      failed: runs.filter((r) => FAILED.has(r.state)).slice(-10),
    }),
    [runs]
  );
  const items = useOverseer().items;
  const row = (r: Run) => (
    <RunRow
      key={r.id}
      r={r}
      title={titles.get(r.task) ?? r.task}
      asks={items.some((i) => i.run === r.id && isAsk(i))}
    />
  );
  const waits = followups.length > 0;
  const going = groups.working.length + groups.ready.length + groups.failed.length;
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
            waits ? 'border-border-subtle max-h-1/2 shrink-0 border-t pt-1' : 'flex-1'
          )}
        >
          <Section title="Working" count={groups.working.length}>
            {groups.working.map(row)}
          </Section>
          <Section title="Ready to land" count={groups.ready.length}>
            {groups.ready.map(row)}
          </Section>
          <Section title="Failed" count={groups.failed.length}>
            {groups.failed.map(row)}
          </Section>
        </div>
      ) : (
        !waits && <Empty className="m-auto">Nothing going out.</Empty>
      )}
    </div>
  );
}
