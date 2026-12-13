// The full task page: the shared task detail (Detail.tsx) under this panel's
// header. Tasks usually open in the task modal; this page is its "Open as page".
// Opened with `show('task', { project, id })`.
import { useEffect, useState } from 'react';

import { Empty } from '@/components/Empty';
import { useCoreState } from '@/core/store';
import { useFrame } from '@/shell/frame';
import { PanelHeader } from '@/shell/layout';
import { show, usePanelArgs } from '@/shell/nav';
import { DispatchButton, IssueCopyActions, IssueMoreActions, useIssue, useIssueActions } from '@/views/issue';

import { TaskCrumbs, TaskDetail } from './Detail';

type Args = { project?: string; id?: string };

/** The task to show: the one asked for, else the last one shown (⌘K opens it bare). */
function useTarget(): Args {
  const args = usePanelArgs<Args>('task');
  const [last] = useState<Args>(() => {
    try {
      return JSON.parse(localStorage.getItem('task.last') ?? '{}') as Args;
    } catch {
      return {};
    }
  });
  const at = args.id ? args : last;
  useEffect(() => {
    if (!args.id) return;
    try {
      localStorage.setItem('task.last', JSON.stringify({ project: args.project, id: args.id }));
    } catch {}
  }, [args.project, args.id]);
  return at;
}

export default function TaskPage() {
  const frame = useFrame();
  const core = useCoreState();
  const at = useTarget();
  const data = useIssue(at.project, at.id);
  const actions = useIssueActions(data);
  const t = data?.task ?? null;

  return (
    <div className="flex h-full min-h-0 flex-col">
      <PanelHeader inset={frame.sidebarHidden}>
        {data ? <TaskCrumbs data={data} /> : <div className="truncate pl-1 font-medium">Task</div>}
        <div className="flex-1" />
        {t?.pending && <span className="text-muted-foreground font-book text-[12px]">Not yet synced</span>}
        {data && <DispatchButton task={data.task} />}
        {data && <IssueCopyActions data={data} />}
        {data && (
          <IssueMoreActions
            data={data}
            actions={actions}
            onDeleted={() => show('issues', { project: data.task.project })}
          />
        )}
      </PanelHeader>

      {core.state !== 'connected' ? (
        <Empty className="m-auto">Waiting for the core…</Empty>
      ) : !at.id ? (
        <Empty className="m-auto">No task open.</Empty>
      ) : !data ? (
        <Empty className="m-auto">No task {at.id}.</Empty>
      ) : (
        <TaskDetail data={data} actions={actions} />
      )}
    </div>
  );
}
