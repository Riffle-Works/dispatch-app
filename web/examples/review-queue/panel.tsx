// Review queue: every task waiting on review, across projects. An example of a
// panel kept as a file: copy this folder to `<app folder>/panels/review-queue/`
// and it shows in the sidebar under "Your panels"; save an edit and it reloads.
import { useProjects, useTasks } from 'dispatch';
import {
  Empty,
  GroupHeader,
  LabelPill,
  ListRow,
  PanelHeader,
  PriorityGlyph,
  StatusGlyph,
} from '@dispatch/ui';

const WAITING = ['review', 'ready'];

export default function ReviewQueue() {
  const projects = useProjects();
  const tasks = useTasks().filter((t) => WAITING.includes(String(t.fields.status)));
  return (
    <div className="flex h-full flex-col">
      <PanelHeader title="Review queue">
        <span className="text-muted-foreground font-book text-[12px] tabular-nums">{tasks.length}</span>
      </PanelHeader>
      <div className="min-h-0 flex-1 overflow-y-auto px-1.5 pb-2" role="list">
        {tasks.length === 0 && <Empty>Nothing waits on review.</Empty>}
        {projects.map((p) => {
          const mine = tasks.filter((t) => t.project === p.id);
          if (mine.length === 0) return null;
          return (
            <div key={p.id}>
              <GroupHeader
                className="h-8"
                name={p.name ?? p.id}
                count={mine.length}
                tint="var(--status-green)"
              />
              {mine.map((t) => (
                <ListRow
                  key={t.id}
                  role="listitem"
                  className="h-8 px-2"
                  leading={<PriorityGlyph priority={String(t.fields.priority ?? 'none')} />}
                  id={t.id}
                  status={<StatusGlyph status={String(t.fields.status)} />}
                  title={String(t.fields.title)}
                  trailing={(t.fields.labels as string[] | undefined)?.map((l) => (
                    <LabelPill key={l} color="var(--status-green)">
                      {l}
                    </LabelPill>
                  ))}
                />
              ))}
            </div>
          );
        })}
      </div>
    </div>
  );
}
