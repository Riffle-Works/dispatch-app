// Review queue: every task waiting on review, across projects, oldest first.
// A web mod: this file lives in the app folder (web-mods/review-queue/panel.tsx)
// and the window re-mounts it on save. Edit it, or ask your agent to.
import { useCoreState, useProjects, useTasks } from 'dispatch';
import { EmptyState, GroupHeader, LabelPill, ListRow, PriorityGlyph, StatusGlyph } from '@dispatch/ui';

const WAITING = ['review', 'ready'];

export default function ReviewQueue() {
  const core = useCoreState();
  const projects = useProjects();
  const tasks = useTasks().filter((t) => WAITING.includes(String(t.fields.status)));

  if (core.state !== 'connected') return <EmptyState heading="Waiting for the core" />;

  return (
    <div className="flex h-full flex-col">
      <header className="flex h-11 shrink-0 items-center gap-2 px-4 text-[13px] font-medium shadow-hairline-bottom">
        Review queue
        <span className="text-muted-foreground font-book">{tasks.length}</span>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto px-2 py-1" role="list">
        {tasks.length === 0 && <EmptyState heading="Nothing waits on review" />}
        {projects.map((p) => {
          const mine = tasks.filter((t) => t.project === p.id);
          if (mine.length === 0) return null;
          return (
            <div key={p.id}>
              <GroupHeader name={p.name ?? p.id} count={mine.length} tint="var(--status-green)" />
              {mine.map((t) => (
                <ListRow
                  key={t.id}
                  role="listitem"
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
