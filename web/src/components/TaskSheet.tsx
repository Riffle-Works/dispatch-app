// A task's page as a sheet over the board: its fields, body and records.
import { useEffect, useState } from 'react';

import { Markdown } from '@/components/Markdown';
import { PriorityGlyph, StatusGlyph, statusLabel } from '@/components/task-glyphs';
import { call, type Task } from '@/core/store';
import { LabelPill } from '@/ui/ai/pill';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/ui/sheet';

type Full = Task & { records?: Array<{ seq: number; kind: string; actor?: string; entry?: unknown }> };

export function TaskSheet({
  task,
  projectName,
  onClose,
}: {
  task: Task | null;
  projectName: string;
  onClose: () => void;
}) {
  const [full, setFull] = useState<Full | null>(null);
  useEffect(() => {
    setFull(null);
    if (task === null) return;
    call('task.get', { project: task.project, id: task.id })
      .then((r) => setFull(r as Full))
      .catch(() => {});
  }, [task]);
  const t = full ?? task;
  const f = (t?.fields ?? {}) as Record<string, unknown>;
  const labels = Array.isArray(f.labels) ? (f.labels as string[]) : [];
  return (
    <Sheet open={task !== null} onOpenChange={(o) => !o && onClose()}>
      <SheetContent side="right" className="w-[520px] max-w-[90vw] gap-0 p-0 sm:max-w-[520px]">
        {t && (
          <>
            <SheetHeader className="gap-1 px-5 pt-5 pb-3">
              <SheetDescription className="font-book text-[12px]">
                {projectName} · {t.id}
              </SheetDescription>
              <SheetTitle className="text-[17px] leading-snug font-semibold">{String(f.title ?? t.id)}</SheetTitle>
            </SheetHeader>
            <div className="flex flex-wrap items-center gap-1.5 px-5 pb-4 text-[12px]">
              <span className="bg-surface-secondary shadow-hairline rounded-pill flex h-6 items-center gap-1.5 px-2">
                <StatusGlyph status={String(f.status ?? 'backlog')} /> {statusLabel(String(f.status ?? 'backlog'))}
              </span>
              <span className="bg-surface-secondary shadow-hairline rounded-pill flex h-6 items-center gap-1.5 px-2 capitalize">
                <PriorityGlyph priority={String(f.priority ?? 'none')} /> {String(f.priority ?? 'none')}
              </span>
              {labels.map((l) => (
                <LabelPill key={l} color="var(--status-backlog)">
                  {l}
                </LabelPill>
              ))}
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-6 shadow-hairline-top">
              <div className="pt-4">
                {typeof f.body === 'string' && f.body.trim() !== '' ? (
                  <Markdown content={f.body} />
                ) : (
                  <p className="text-muted-foreground text-[13px]">No description.</p>
                )}
              </div>
              {(full?.records?.length ?? 0) > 0 && (
                <div className="mt-6 flex flex-col gap-2">
                  <div className="text-muted-foreground text-[12px] font-medium">Activity</div>
                  {full!.records!.map((r) => (
                    <div key={r.seq} className="bg-surface-secondary rounded-card shadow-hairline px-3 py-2 text-[13px]">
                      <div className="text-muted-foreground font-book mb-0.5 text-[11px] capitalize">
                        {r.kind}
                        {r.actor ? ` · ${r.actor}` : ''}
                      </div>
                      <div className="font-book whitespace-pre-wrap">
                        {typeof r.entry === 'string' ? r.entry : typeof (r.entry as { text?: unknown })?.text === 'string' ? String((r.entry as { text: string }).text) : JSON.stringify(r.entry)}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}
