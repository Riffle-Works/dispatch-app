// The task's properties, in a column on the right as Linear has them: status
// and priority change in place; the rest is what the GPUI page listed as facts.
import type { ReactNode } from 'react';

import { labelColor } from '@/components/colors';
import { PriorityGlyph, PRIORITIES, StatusGlyph, statusLabel } from '@/components/task-glyphs';
import { call, type Task } from '@/core/store';
import { show } from '@/shell/nav';
import { LabelPill } from '@/ui/ai/pill';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/select';

import { ago, field, title, when, who } from './words';

const QUIET = 'h-7 w-full justify-start border-0 bg-transparent px-1.5 text-[13px] font-normal text-foreground hover:bg-surface-hover';

function Prop({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex min-h-7 items-center gap-2">
      <div className="text-muted-foreground font-book w-[76px] shrink-0 pl-1.5 text-[12px]">{label}</div>
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1 text-[13px]">{children}</div>
    </div>
  );
}

const quiet = (s: string) => <span className="text-muted-foreground font-book px-1.5">{s}</span>;
const mono = (s: string) => (
  <span className="font-book block min-w-0 truncate px-1.5 font-mono text-[12px]" title={s}>
    {s}
  </span>
);

export function Properties({
  task: t,
  statuses,
  holders,
  parent,
  onError,
}: {
  task: Task;
  statuses: string[];
  holders: string[];
  parent?: Task;
  onError: (e: string) => void;
}) {
  const set = (key: 'status' | 'priority', value: string) =>
    void call('task.set', { project: t.project, id: t.id, [key]: value, base: { [key]: t.revs[key] ?? 0 } }).catch(
      (e) => onError(`Not changed: ${e}`)
    );
  const status = String(field(t, 'status') ?? 'backlog');
  const priority = String(field(t, 'priority') ?? 'none');
  const labels = (field(t, 'labels') as string[] | undefined) ?? [];
  const writes = (field(t, 'writes') as string[] | undefined) ?? [];
  const assignee = field(t, 'assignee');
  const updated = field(t, 'updated');
  return (
    <aside
      aria-label="Properties"
      className="border-border-subtle flex w-64 shrink-0 flex-col gap-0.5 overflow-x-hidden overflow-y-auto border-l-[0.5px] px-2 py-3"
    >
      <Prop label="Status">
        <Select value={status} onValueChange={(v) => v && set('status', v)}>
          <SelectTrigger size="sm" aria-label="Status" className={QUIET}>
            <SelectValue>
              {() => (
                <>
                  <StatusGlyph status={status} /> {statusLabel(status)}
                </>
              )}
            </SelectValue>
          </SelectTrigger>
          <SelectContent>
            {statuses.map((s) => (
              <SelectItem key={s} value={s}>
                <StatusGlyph status={s} /> {statusLabel(s)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Prop>
      <Prop label="Priority">
        <Select value={priority} onValueChange={(v) => v && set('priority', v)}>
          <SelectTrigger size="sm" aria-label="Priority" className={QUIET}>
            <SelectValue>
              {() => (
                <>
                  <PriorityGlyph priority={priority} /> {priority[0].toUpperCase() + priority.slice(1)}
                </>
              )}
            </SelectValue>
          </SelectTrigger>
          <SelectContent>
            {PRIORITIES.map((p) => (
              <SelectItem key={p} value={p}>
                <PriorityGlyph priority={p} /> {p[0].toUpperCase() + p.slice(1)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Prop>
      <Prop label="Assignee">
        {assignee && assignee !== 'none' ? <span className="px-1.5">{who(String(assignee))}</span> : quiet('Nobody')}
      </Prop>
      <Prop label="Labels">
        {labels.length === 0
          ? quiet('None')
          : labels.map((l) => (
              <LabelPill key={l} color={labelColor(l)} className="h-5 text-[11px]">
                {l}
              </LabelPill>
            ))}
      </Prop>
      <Prop label="Parent">
        {parent ? (
          <button
            type="button"
            className="hover:bg-surface-hover rounded-control truncate px-1.5 text-left"
            onClick={() => show('task', { project: t.project, id: parent.id })}
          >
            {title(parent)}
          </button>
        ) : field(t, 'parent') ? (
          mono(String(field(t, 'parent')))
        ) : (
          quiet('None')
        )}
      </Prop>
      <div className="border-border-subtle my-2 border-t-[0.5px]" />
      <Prop label="Claimed by">
        {holders.length
          ? holders.map((h) =>
              /^r-/.test(h) ? (
                <button
                  key={h}
                  type="button"
                  className="hover:bg-surface-hover rounded-control font-book px-1.5 font-mono text-[12px]"
                  onClick={() => show('run', { run: h })}
                >
                  {h}
                </button>
              ) : (
                <span key={h} className="truncate px-1.5">
                  {who(h)}
                </span>
              )
            )
          : quiet('Nobody')}
      </Prop>
      <Prop label="Writes">
        {writes.length ? (
          <div className="flex w-full min-w-0 flex-col">{writes.map((w) => <div key={w} className="min-w-0">{mono(w)}</div>)}</div>
        ) : (
          quiet('Not declared')
        )}
      </Prop>
      <Prop label="Updated">
        <span className="font-book px-1.5 tabular-nums" title={when(Date.parse(String(updated)))}>
          {updated ? ago(Date.parse(String(updated))) : ''}
        </span>
      </Prop>
    </aside>
  );
}
