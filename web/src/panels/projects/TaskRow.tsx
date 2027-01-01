// A task on the Projects page: tick it to dispatch it with others, or open it.
import { memo } from 'react';

import { PriorityGlyph, StatusGlyph } from '@/components/task-glyphs';
import type { Task } from '@/core/store';
import { cn } from '@/lib/utils';
import { openTaskModal } from '@/shell/task-modal';
import { ListRow } from '@/ui/ai/list-row';
import { taskName } from '@/views/issue/bulk-dispatch';
import { noShiftSelect, RowBox, type RowSelect, uid } from '@/views/issues/row-select';
import { useIsSelected } from '@/views/issues/SelectionBar';

export const TaskRow = memo(function TaskRow({
  task,
  depth,
  select,
}: {
  task: Task;
  depth: 0 | 1 | 2;
  select: RowSelect;
}) {
  const id = uid(task);
  const on = useIsSelected(select.store, id);
  return (
    <ListRow
      role="listitem"
      data-columns-row="task"
      indent={depth === 0 ? 0 : 1}
      className={cn('h-8 px-2', depth === 2 && 'ml-12')}
      selected={on}
      select={<RowBox select={select} id={id} />}
      leading={<PriorityGlyph priority={String(task.fields.priority ?? 'none')} />}
      id={<span className="text-[12px]">{task.key}</span>}
      status={<StatusGlyph status={String(task.fields.status ?? 'backlog')} />}
      title={taskName(task)}
      onMouseDown={noShiftSelect}
      onKeyDown={(e) => {
        if (e.key === 'x' && !e.metaKey && !e.ctrlKey) select.tick(id, false);
      }}
      onClick={(e) => {
        if (!select.click(id, e)) openTaskModal(task.project, task.id);
      }}
    />
  );
});
