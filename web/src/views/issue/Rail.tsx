// The properties rail, as Linear's issue page has it: every field in a quiet
// row that opens its picker (U0's controls, `variant="row"`), then labels,
// then where the task sits, then facts. Which rows show follows the kind: an
// issue (estimate, cycle, parent), a project (lead, start and target dates,
// colour, icon, initiatives), a milestone (target date, project) or an
// initiative (owner, target date, colour, icon).
import { useEffect, useMemo, useState, type ReactNode } from 'react';

import { StatusGlyph } from '@/components/task-glyphs';
import { call } from '@/core/store';
import {
  AssigneePicker,
  CyclePicker,
  DatePicker,
  Dot,
  EstimatePicker,
  LabelPicker,
  MilestonePicker,
  PriorityPicker,
  ProjectPicker,
  PropertyMenu,
  PropertyTrigger,
  StatusPicker,
  type PropertyOption,
} from '@/ui/properties';

import { type IssueActions, type IssueData, list } from './data';
import { Ago, useRun, who } from './parts';
import { above } from './place';

/** Linear's project colours. */
const COLORS: PropertyOption[] = [
  ['Gray', '#95a2b3'],
  ['Blue', '#4ea7fc'],
  ['Purple', '#8e7cf0'],
  ['Pink', '#e365b0'],
  ['Red', '#eb5757'],
  ['Orange', '#f2994a'],
  ['Yellow', '#f2c94c'],
  ['Green', '#4cb782'],
  ['Teal', '#26b5ce'],
].map(([label, value]) => ({ value, label, keywords: [value] }));
const ICONS = ['🚀', '📦', '🎯', '🧭', '🛠️', '⚡️', '🔒', '💳', '📈', '🧪', '🌱', '🐛'];
const NO = '';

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
            // A task's `cycle` field holds the cycle's number.
            value: String(c.number),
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

/** Colour as a menu of Linear's swatches. */
function ColorRow({ value, onChange }: { value: string | null; onChange: (v: string | null) => void }) {
  const current = COLORS.find((c) => c.value === value);
  return (
    <PropertyMenu
      placeholder="Change colour…"
      options={[{ value: NO, label: 'No colour' }, ...COLORS]}
      value={value ?? NO}
      onSelect={(v) => onChange(v || null)}
      icon={(o) => <Dot color={o.value || undefined} />}
      trigger={
        <PropertyTrigger
          variant="row"
          muted={!value}
          icon={<Dot color={value ?? undefined} />}
          label={current?.label ?? value ?? 'No colour'}
        />
      }
    />
  );
}

/** Icon as a menu of emoji; one set elsewhere (a Linear icon name) shows as is. */
function IconRow({ value, onChange }: { value: string | null; onChange: (v: string | null) => void }) {
  const options = [{ value: NO, label: 'No icon' }, ...[...new Set([...(value ? [value] : []), ...ICONS])].map((e) => ({ value: e, label: e }))];
  return (
    <PropertyMenu
      placeholder="Change icon…"
      options={options}
      value={value ?? NO}
      onSelect={(v) => onChange(v || null)}
      trigger={<PropertyTrigger variant="row" muted={!value} label={value ?? 'No icon'} />}
    />
  );
}

export function Rail({ data, actions }: { data: IssueData; actions: IssueActions }) {
  const run = useRun();
  const t = data.task;
  const f = t.fields;
  const kind = data.kind;
  const isIssue = kind === 'task';
  const set = (k: string, v: unknown) => void run(`${k} not changed`, actions.set({ [k]: v }));
  const cycles = useCycles(t.project);
  const titled = (x: { id: string; key?: string | null; fields: Record<string, unknown> }, detail?: string): PropertyOption => ({
    value: x.id,
    label: String(x.fields.title ?? x.key ?? 'Untitled'),
    keywords: [x.id, x.key ?? ''],
    detail,
  });
  // A parent issue: any issue but this one and those under it.
  const parentOptions = useMemo<PropertyOption[]>(() => {
    const under = (x: (typeof data.siblings)[number]) => {
      let at = typeof x.fields.parent === 'string' ? x.fields.parent : null;
      for (let i = 0; at && i < 32; i++) {
        if (at === t.id) return true;
        at = (data.siblings.find((y) => y.id === at)?.fields.parent as string | undefined) ?? null;
      }
      return false;
    };
    return [
      { value: '', label: 'No parent' },
      ...data.siblings.filter((x) => x.id !== t.id && (x.fields.kind ?? 'task') === 'task' && !under(x)).map((x) => titled(x)),
    ];
  }, [data.siblings, t.id]);
  const projectOptions = useMemo<PropertyOption[]>(
    () =>
      data.containers.projects.map((x) => ({
        ...titled(x),
        color: typeof x.fields.color === 'string' ? x.fields.color : undefined,
      })),
    [data.containers.projects]
  );
  // The milestones of its project, else every milestone with its project beside it.
  const milestones = useMemo<PropertyOption[]>(() => {
    const projectOfM = (m: (typeof data.siblings)[number]) =>
      above(data.siblings, typeof m.fields.parent === 'string' ? m.fields.parent : null, 'project');
    const all = data.containers.milestones;
    const mine = data.project ? all.filter((m) => projectOfM(m)?.id === data.project!.id) : all;
    return mine.map((m) => {
      const p = projectOfM(m);
      return titled(m, typeof m.fields.dueDate === 'string' ? m.fields.dueDate.slice(5) : p ? String(p.fields.title ?? p.key ?? 'Untitled') : undefined);
    });
  }, [data.containers.milestones, data.siblings, data.project]);
  const initiativeOptions = useMemo(() => data.containers.initiatives.map((x) => titled(x)), [data.containers.initiatives]);
  const statusOf = (id: string) => String(data.siblings.find((x) => x.id === id)?.fields.status ?? 'backlog');
  const who_ = kind === 'project' ? 'Lead' : kind === 'initiative' ? 'Owner' : 'Assignee';

  return (
    <aside
      aria-label="Properties"
      className="border-border-subtle flex w-[260px] shrink-0 flex-col gap-3 overflow-x-hidden overflow-y-auto border-l-[0.5px] px-2.5 py-3"
    >
      <Group title="Properties">
        {kind !== 'milestone' && (
          <Row label="Status">
            <StatusPicker variant="row" value={String(f.status ?? 'backlog')} statuses={data.statuses} onChange={(v) => set('status', v)} />
          </Row>
        )}
        {(isIssue || kind === 'project') && (
          <Row label="Priority">
            <PriorityPicker variant="row" value={s(f.priority)} onChange={(v) => set('priority', v)} />
          </Row>
        )}
        {kind !== 'milestone' && (
          <Row label={who_}>
            <AssigneePicker
              variant="row"
              value={s(f.assignee)}
              people={data.people}
              me={data.me ?? undefined}
              onChange={(v) => set('assignee', v)}
            />
          </Row>
        )}
        {isIssue && (
          <Row label="Estimate">
            <EstimatePicker variant="row" value={n(f.estimate)} onChange={(v) => set('estimate', v)} />
          </Row>
        )}
        {kind === 'project' && (
          <Row label="Start date">
            <DatePicker variant="row" noun="Start date" deadline={false} value={s(f.startDate)} onChange={(v) => set('startDate', v)} />
          </Row>
        )}
        <Row label={isIssue ? 'Due date' : 'Target date'}>
          <DatePicker variant="row" noun={isIssue ? 'Due date' : 'Target date'} value={s(f.dueDate)} onChange={(v) => set('dueDate', v)} />
        </Row>
        {(kind === 'project' || kind === 'initiative') && (
          <>
            <Row label="Colour">
              <ColorRow value={s(f.color)} onChange={(v) => set('color', v)} />
            </Row>
            <Row label="Icon">
              <IconRow value={s(f.icon)} onChange={(v) => set('icon', v)} />
            </Row>
          </>
        )}
      </Group>

      {(isIssue || kind === 'project') && (
        <Group title="Labels">
          <LabelPicker
            variant="row"
            values={list(f.labels)}
            onChange={(v) => set('labels', v)}
            onCreate={(name) => set('labels', [...list(f.labels), name])}
          />
        </Group>
      )}

      {isIssue && (
        <Group title="Placement">
          <Row label="Project">
            {data.issueParent ? (
              <div className="text-muted-foreground font-book truncate px-1.5 text-[13px]" title="A sub-issue is in its parent issue's project">
                {data.project ? String(data.project.fields.title ?? data.project.id) : 'No project'}
              </div>
            ) : (
              <ProjectPicker
                variant="row"
                allowNone
                projects={projectOptions}
                value={data.project?.id ?? null}
                onChange={(v) => void run('Project not changed', actions.place('project', v))}
              />
            )}
          </Row>
          <Row label="Milestone">
            <MilestonePicker
              variant="row"
              project={t.project}
              milestones={milestones}
              value={data.milestone?.id ?? null}
              onChange={(v) => void run('Milestone not changed', actions.place('milestone', v))}
            />
          </Row>
          <Row label="Cycle">
            <CyclePicker
              variant="row"
              cycles={cycles}
              value={n(f.cycle) === null ? null : String(n(f.cycle))}
              onChange={(v) => set('cycle', v ? Number(v) : null)}
            />
          </Row>
          <Row label="Parent">
            <PropertyMenu
              placeholder="Set parent issue…"
              options={parentOptions}
              value={data.issueParent?.id ?? ''}
              // Clearing a sub-issue's parent keeps it in the project it was in.
              onSelect={(v) => set('parent', v || (data.issueParent ? (data.project?.id ?? null) : (s(f.parent) ?? null)))}
              icon={(o) => (o.value ? <StatusGlyph status={statusOf(o.value)} /> : null)}
              trigger={
                <PropertyTrigger
                  variant="row"
                  muted={!data.issueParent}
                  icon={data.issueParent ? <StatusGlyph status={String(data.issueParent.fields.status ?? 'backlog')} /> : undefined}
                  label={data.issueParent ? String(data.issueParent.fields.title ?? data.issueParent.id) : 'No parent'}
                />
              }
            />
          </Row>
        </Group>
      )}

      {kind === 'milestone' && (
        <Group title="Placement">
          <Row label="Project">
            <ProjectPicker
              variant="row"
              allowNone
              projects={projectOptions}
              value={data.project?.id ?? null}
              onChange={(v) => set('parent', v)}
            />
          </Row>
        </Group>
      )}

      {kind === 'project' && (
        <Group title="Initiatives">
          <PropertyMenu
            placeholder="Add to initiative…"
            options={initiativeOptions}
            values={list(f.initiatives)}
            empty="No initiatives"
            onSelect={(v) => {
              const now = list(f.initiatives);
              set('initiatives', now.includes(v) ? now.filter((x) => x !== v) : [...now, v]);
            }}
            trigger={
              <PropertyTrigger
                variant="row"
                muted={list(f.initiatives).length === 0}
                label={
                  list(f.initiatives)
                    .map((id) => String(data.siblings.find((x) => x.id === id)?.fields.title ?? id))
                    .join(', ') || 'No initiatives'
                }
              />
            }
          />
        </Group>
      )}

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
