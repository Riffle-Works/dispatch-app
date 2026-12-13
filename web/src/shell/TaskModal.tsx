// The task modal: a task opens over the page you are on, with every field
// editable in place (the same detail the full task page shows). Esc or the
// backdrop closes it; "Open as page" moves it to the full task page.
import { SquareArrowOutUpRightIcon } from 'lucide-react';

import { TaskCrumbs, TaskDetail } from '@/panels/task/Detail';
import { IconButton } from '@/ui/ai/icon-button';
import { Dialog, DialogChrome, DialogContent, DialogTitle } from '@/ui/dialog';
import { DispatchButton, IssueCopyActions, IssueMoreActions, useIssue, useIssueActions } from '@/views/issue';

import { show } from './nav';
import { closeTaskModal, useTaskModal } from './task-modal';

export default function TaskModal() {
  const at = useTaskModal();
  const data = useIssue(at?.project, at?.id);
  const actions = useIssueActions(data);
  const open = at !== null;

  return (
    <Dialog open={open} onOpenChange={(o) => !o && closeTaskModal()}>
      <DialogContent className="h-[min(880px,calc(100vh-4rem))] w-[min(1120px,calc(100vw-4rem))] overflow-hidden sm:max-w-none">
        <DialogChrome>
          {data ? <TaskCrumbs data={data} inModal /> : <span>Task</span>}
          <div className="flex-1" />
          {data && <DispatchButton task={data.task} />}
          {data && <IssueCopyActions data={data} />}
          {data && <IssueMoreActions data={data} actions={actions} onDeleted={closeTaskModal} />}
          {at && (
            <IconButton
              label="Open as page"
              onClick={() => {
                closeTaskModal();
                show('task', { project: at.project, id: at.id });
              }}
            >
              <SquareArrowOutUpRightIcon />
            </IconButton>
          )}
        </DialogChrome>
        <DialogTitle className="sr-only">{data ? String(data.task.fields.title ?? data.key) : 'Task'}</DialogTitle>
        {data ? (
          <TaskDetail data={data} actions={actions} />
        ) : (
          <p className="text-muted-foreground font-book m-auto text-[13px]">{open ? 'No such task.' : ''}</p>
        )}
      </DialogContent>
    </Dialog>
  );
}
