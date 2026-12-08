// The properties rail, as Linear's issue page has it: every field in a quiet
// row that opens its picker (U0's controls, `variant="row"`), then labels,
// then where the issue sits (project, milestone, cycle, parent), then facts.
import { useEffect, useMemo, useState, type ReactNode } from 'react';

import { StatusGlyph } from '@/components/task-glyphs';
import { call } from '@/core/store';
import {
  AssigneePicker,
  CyclePicker,
  DatePicker,
  EstimatePicker,
  LabelPicker,
  MilestonePicker,
  PriorityPicker,
  PropertyMenu,
  PropertyTrigger,
  StatusPicker,
  type PropertyOption,
} from '@/ui/properties';

import type { IssueActions, IssueData } from './data';
import { Ago, useRun, who } from './parts';

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-px">
      <div className="text-muted-foreground flex h-7 items-center px-1.5 text-[11px] font-medium">{title}</div>
      {children}
    </div>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid min-h-7 grid-cols-[72px_minmax(0,1fr)] items-center">
      <div className="text-muted-foreground font-book truncate pl-1.5 text-[12px]">{label}</div>
      <div className="min-w-0">{children}</div>
    </div>
  );
}

const s = (v: unknown) => (typeof v === 'string' && v ? v : null);
const n = (v: unknown) => (typeof v === 'number' ? v : null);

/** The project's cycles, for the picker; none until a project has some. */
function useCycles(project: string): PropertyOption[] | undefined {
  const [cycles, setCycles] = useState<PropertyOption[]>();
  useEffect(() => {
    let live = true;
    call('cycle.list', { project })
      .then((r) => {
        if (!live) return;
        const group = (st: string) => (st === 'current' || st === 'active' ? 'Current' : st === 'upcoming' ? 'Upcoming' : 'Previous');
        setCycles(
          r.cycles.map((c) => ({
            value: c.id,
            label: c.name || `Cycle ${c.number}`,
            keywords: [String(c.number)],
            detail: `${c.start.slice(5)} – ${c.end.slice(5)}`,
            group: group(c.state),
          }))
        );
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [project]);
  return cycles;
}

export function Rail({ data, actions }: { data: IssueData; actions: IssueActions }) {
  const run = useRun();
  const t = data.task;
  const f = t.fields;
  const set = (k: string, v: unknown) => void run(`${k} not changed`, actions.set({ [k]: v }));
  const cycles = useCycles(t.project);
  const parentOptions = useMemo<PropertyOption[]>(
    () => [
      { value: '', label: 'No parent' },
      ...data.siblings
        .filter((x) => x.id !== t.id && x.fields.parent !== t.id)
        .map((x) => ({ value: x.id, label: String(x.fields.title ?? x.id), keywords: [x.id, x.key ?? ''] })),
    ],
    [data.siblings, t.id]
  );
  // The project's milestones from the store's copy of its tasks.
  const milestones = useMemo<PropertyOption[]>(
    () =>
      data.siblings
        .filter((x) => x.fields.kind === 'milestone')
        .map((x) => ({
          value: x.id,
          label: String(x.fields.title ?? x.id),
          keywords: [x.id, x.key ?? ''],
          detail: typeof x.fields.dueDate === 'string' ? x.fields.dueDate.slice(5) : undefined,
        })),
    [data.siblings]
  );
  const statusOf = (id: string) => String(data.siblings.find((x) => x.id === id)?.fields.status ?? 'backlog');

  return (
    <aside
      aria-label="Properties"
      className="border-border-subtle flex w-[260px] shrink-0 flex-col gap-3 overflow-x-hidden overflow-y-auto border-l-[0.5px] px-2.5 py-3"
    >
      <Group title="Properties">
        <Row label="Status">
          <StatusPicker variant="row" value={String(f.status ?? 'backlog')} statuses={data.statuses} onChange={(v) => set('status', v)} />
        </Row>
        <Row label="Priority">
          <PriorityPicker variant="row" value={s(f.priority)} onChange={(v) => set('priority', v)} />
        </Row>
        <Row label="Assignee">
          <AssigneePicker
            variant="row"
            value={s(f.assignee)}
            people={data.people}
            me={data.me ?? undefined}
            onChange={(v) => set('assignee', v)}
          />
        </Row>
        <Row label="Estimate">
          <EstimatePicker variant="row" value={n(f.estimate)} onChange={(v) => set('estimate', v)} />
        </Row>
        <Row label="Due date">
          <DatePicker variant="row" value={s(f.dueDate)} onChange={(v) => set('dueDate', v)} />
        </Row>
      </Group>

      <Group title="Labels">
        <LabelPicker
          variant="row"
          values={Array.isArray(f.labels) ? (f.labels as string[]) : []}
          onChange={(v) => set('labels', v)}
          onCreate={(name) => set('labels', [...((f.labels as string[]) ?? []), name])}
        />
      </Group>

      <Group title="Placement">
        <Row label="Milestone">
          <MilestonePicker variant="row" project={t.project} milestones={milestones} value={s(f.milestone)} onChange={(v) => set('milestone', v)} />
        </Row>
        <Row label="Cycle">
          <CyclePicker
            variant="row"
            cycles={cycles}
            value={s(f.cycle)}
            onChange={(v) => void run('Cycle not changed', call('cycle.assign', { project: t.project, task: t.id, cycle: v }))}
          />
        </Row>
        <Row label="Parent">
          <PropertyMenu
            placeholder="Set parent issue…"
            options={parentOptions}
            value={s(f.parent) ?? ''}
            onSelect={(v) => set('parent', v || null)}
            icon={(o) => (o.value ? <StatusGlyph status={statusOf(o.value)} /> : null)}
            trigger={
              <PropertyTrigger
                variant="row"
                muted={!data.parent}
                icon={data.parent ? <StatusGlyph status={String(data.parent.fields.status ?? 'backlog')} /> : undefined}
                label={data.parent ? String(data.parent.fields.title ?? data.parent.id) : 'No parent'}
              />
            }
          />
        </Row>
        <Row label="Project">
          <div className="font-book truncate px-1.5 text-[13px]" title={t.project}>
            {data.projectName}
          </div>
        </Row>
      </Group>

      <Group title="Details">
        {s(f.creator) && (
          <Row label="Creator">
            <div className="font-book truncate px-1.5 text-[13px]">{who(s(f.creator))}</div>
          </Row>
        )}
        {s(f.created) && (
          <Row label="Created">
            <div className="px-1.5 text-[12px]">
              <Ago ms={Date.parse(s(f.created)!)} />
            </div>
          </Row>
        )}
        {s(f.updated) && (
          <Row label="Updated">
            <div className="px-1.5 text-[12px]">
              <Ago ms={Date.parse(s(f.updated)!)} />
            </div>
          </Row>
        )}
      </Group>
    </aside>
  );
}
