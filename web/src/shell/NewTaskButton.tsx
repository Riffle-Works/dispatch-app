// The buttons that open New task (`new-task.ts`): off while the core is away.
import { PlusIcon } from 'lucide-react';

import { useCoreState } from '@/core/store';
import { NEW_TASK_KEY, openNewTask } from '@/shell/new-task';
import { IconButton } from '@/ui/ai/icon-button';
import { Button } from '@/ui/button';
import { KeyHint } from '@/ui/properties/keycaps';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/ui/tooltip';

/** A page header's plus, with its key in the tooltip. */
export function NewTaskIcon({ project }: { project?: string | null }) {
  const live = useCoreState().state === 'connected';
  return (
    <Tooltip>
      <TooltipTrigger render={<IconButton label="New task" filled disabled={!live} onClick={() => openNewTask(project)} />}>
        <PlusIcon />
      </TooltipTrigger>
      <TooltipContent>
        <KeyHint keys={NEW_TASK_KEY}>New task</KeyHint>
      </TooltipContent>
    </Tooltip>
  );
}

/** An empty page's button. */
export function NewTaskButton({ project, size }: { project?: string | null; size?: 'default' | 'sm' }) {
  const live = useCoreState().state === 'connected';
  return (
    <Button size={size} disabled={!live} onClick={() => openNewTask(project)}>
      Create task
    </Button>
  );
}
