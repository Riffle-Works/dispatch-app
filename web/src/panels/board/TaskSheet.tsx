// A task's page as a sheet over the board: status and priority change in
// place (`task.set`, with the field revs as `base` so a teammate's change is
// not overwritten silently), then the body and the activity (`task.get`).
// The full task page is its own panel (`task`, a port lane).
import { useEffect, useState } from 'react';

import { Markdown } from '@/components/Markdown';
import { PriorityGlyph, PRIORITIES, STATUS_ORDER, StatusGlyph, statusLabel } from '@/components/task-glyphs';
import { call, type Task } from '@/core/store';
import { LabelPill } from '@/ui/ai/pill';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/select';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/ui/sheet';

import { labelColor } from '@/components/colors';

type Record_ = { seq: number; kind: string; actor?: string; atMs?: number; entry?: unknown };
type Full = Task & { records?: Record_[] };

const entryText = (e: unknown) =>
  typeof e === 'string'
    ? e
    : typeof (e as { text?: unknown })?.text === 'string'
      ? (e as { text: string }).text
      : JSON.stringify(e);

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
  const [error, setError] = useState<string | null>(null);
  const id = task?.id;
  const rev = task ? JSON.stringify(task.revs) : '';
  useEffect(() => {
    setError(null);
    if (!task) return setFull(null);
    let live = true;
    call('task.get', { project: task.project, id: task.id })
      .then((r) => live && setFull(r as Full))
      .catch(() => {});
    return () => {
      live = false;
    };
    // Read again when the task's fields change (its revs move).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, rev]);

  // The list's copy is current (events); the full read adds the records.
  const t = task ? { ...full, ...task, records: full?.id === task.id ? full.records : undefined } : null;
  const f = (t?.fields ?? {}) as Record<string, unknown>;
  const labels = Array.isArray(f.labels) ? (f.labels as string[]) : [];
  const set = (key: 'status' | 'priority', value: string) => {
    if (!t) return;
    call('task.set', { project: t.project, id: t.id, [key]: value, base: { [key]: t.revs[key] ?? 0 } }).catch(
      (e) => setError(String(e))
    );
  };

  return (
    <Sheet open={task !== null} onOpenChange={(o) => !o && onClose()}>
      <SheetContent keepMounted side="right" className="w-[480px] max-w-[90vw] gap-0 p-0 sm:max-w-[480px]">
        {t && (
          <>
            <SheetHeader className="gap-1 px-4 pt-4 pb-2">
              <SheetDescription className="font-book text-[12px] tabular-nums">
                {projectName} · {t.key || t.id}
              </SheetDescription>
              <SheetTitle className="text-[16px] leading-snug font-semibold">
                {String(f.title ?? t.id)}
              </SheetTitle>
            </SheetHeader>
            <div className="flex flex-wrap items-center gap-1 px-3 pb-3">
              <Select value={String(f.status ?? 'backlog')} onValueChange={(v) => set('status', v)}>
                <SelectTrigger size="sm" aria-label="Status">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {STATUS_ORDER.map((s) => (
                    <SelectItem key={s} value={s}>
                      <StatusGlyph status={s} /> {statusLabel(s)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Select value={String(f.priority ?? 'none')} onValueChange={(v) => set('priority', v)}>
                <SelectTrigger size="sm" aria-label="Priority">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {PRIORITIES.map((p) => (
                    <SelectItem key={p} value={p}>
                      <PriorityGlyph priority={p} /> {p[0].toUpperCase() + p.slice(1)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {labels.map((l) => (
                <LabelPill key={l} color={labelColor(l)}>
                  {l}
                </LabelPill>
              ))}
            </div>
            {error && <p className="text-state-failed font-book px-4 pb-2 text-[12px]">{error}</p>}
            <div className="shadow-hairline-top min-h-0 flex-1 overflow-y-auto px-4 pt-3 pb-6">
              {typeof f.body === 'string' && f.body.trim() !== '' ? (
                <Markdown content={f.body} />
              ) : (
                <p className="text-muted-foreground font-book text-[13px]">No description.</p>
              )}
              {(t.records?.length ?? 0) > 0 && (
                <div className="mt-5 flex flex-col gap-2.5">
                  <div className="text-muted-foreground text-[11px] font-medium">Activity</div>
                  {t.records!.map((r) => (
                    <div key={r.seq} className="flex flex-col gap-0.5 text-[13px]">
                      <div className="text-muted-foreground font-book text-[11px]">
                        <span className="capitalize">{r.kind}</span>
                        {r.actor ? ` · ${r.actor}` : ''}
                      </div>
                      <div className="font-book whitespace-pre-wrap">{entryText(r.entry)}</div>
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
