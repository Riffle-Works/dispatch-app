// Going out, beside the Overseer: runs at work, runs ready to land, and runs
// that failed, from the core's `runs` list (streamed; nothing is fetched).
import { CircleAlertIcon, LoaderCircleIcon, PanelRightCloseIcon, PlaneLandingIcon } from 'lucide-react';
import { type ReactNode, useMemo } from 'react';

import { Empty } from '@/components/Empty';
import { AskCard } from '@/components/AskCard';
import { isAsk } from '@/components/asks';
import { StopRun } from '@/components/StopRun';
import { type Item, type Run, useOverseer, useRuns, useTasks } from '@/core/store';
import { isOutOfUsage } from '@/lib/usage';
import { cn } from '@/lib/utils';
import { PanelHeader } from '@/shell/layout';
import { openTaskModal } from '@/shell/task-modal';
import { useFrame } from '@/shell/frame';
import { IconButton } from '@/ui/ai/icon-button';
import { ListRow } from '@/ui/ai/list-row';

const WORKING = new Set(['starting', 'working', 'fixing', 'waiting', 'checking', 'reviewing']);
const READY = new Set(['ready', 'pr-open']);
const FAILED = new Set(['failed', 'checks-failed']);

const STATE_WORDS: Record<string, string> = {
  starting: 'starting',
  working: 'working',
  fixing: 'fixing',
  waiting: 'waits on you',
  checking: 'checking',
  reviewing: 'in review',
  ready: 'ready',
  'pr-open': 'PR open',
  failed: 'failed',
  'checks-failed': 'checks failed',
};

/** A run's row; a run held on an ask says Needs you, with the ask under it. */
function RunRow({ r, title, ask }: { r: Run; title: string; ask: Item | null }) {
  const Icon = WORKING.has(r.state)
    ? LoaderCircleIcon
    : READY.has(r.state)
      ? PlaneLandingIcon
      : CircleAlertIcon;
  return (
    <div className="flex flex-col">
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
              className={cn('font-book text-[11px] tabular-nums', ask ? 'text-state-waiting font-medium' : 'text-muted-foreground')}
            >
              {ask ? 'Needs you' : isOutOfUsage(r) ? 'out of usage' : (STATE_WORDS[r.state] ?? r.state)}
            </span>
            {WORKING.has(r.state) && <StopRun run={r.id} className="h-5" />}
          </span>
        }
      />
      {ask && <AskCard it={ask} className="mx-1 mb-1" />}
    </div>
  );
}

function Section({ title, count, children }: { title: string; count: number; children: ReactNode }) {
  return (
    <section className="flex flex-col">
      <div className="text-muted-foreground flex h-7 items-center gap-1.5 px-2 text-[11px] font-medium">
        {title}
        {count > 0 && <span className="font-book tabular-nums">{count}</span>}
      </div>
      {children}
    </section>
  );
}

export default function GoingOut() {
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
      ask={items.find((i) => i.run === r.id && isAsk(i)) ?? null}
    />
  );
  return (
    <div className="flex h-full min-h-0 flex-col">
      <PanelHeader title="Going out">
        <div className="flex-1" />
        <IconButton label="Hide Going out (⌥⌘])" onClick={frame.right.toggle}>
          <PanelRightCloseIcon />
        </IconButton>
      </PanelHeader>
      <div className="min-h-0 flex-1 overflow-y-auto px-1.5 pb-2">
        <Section title="Working" count={groups.working.length}>
          {groups.working.length === 0 ? <Empty>None.</Empty> : groups.working.map(row)}
        </Section>
        <Section title="Ready to land" count={groups.ready.length}>
          {groups.ready.length === 0 ? <Empty>None.</Empty> : groups.ready.map(row)}
        </Section>
        {groups.failed.length > 0 && (
          <Section title="Failed" count={groups.failed.length}>
            {groups.failed.map(row)}
          </Section>
        )}
      </div>
    </div>
  );
}
