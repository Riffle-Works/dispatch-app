// Dev only, never in the app's bundle: every property control on one page, for
// screenshots and for trying them by hand. `pnpm dev`, then open
// http://localhost:5179/src/ui/properties/gallery/index.html?theme=dark
// (`?open=status|priority|assignee|labels|estimate|due|project|cycle|context`
// opens one).
import { CopyIcon, LinkIcon } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';

import { labelColor } from '@/components/colors';

import { ContextMenuItem, ContextMenuShortcut } from '../../context-menu';
import {
  AssigneePicker,
  CyclePicker,
  DatePicker,
  EstimatePicker,
  LabelPicker,
  MilestonePicker,
  PriorityPicker,
  ProjectPicker,
  PropertyContextMenu,
  StatusPicker,
  assigneeSection,
  estimateSection,
  labelsSection,
  prioritySection,
  recordSection,
  statusSection,
  type PropertyOption,
  type TriggerVariant,
} from '..';

const ME = 'human:wyat';
const PEOPLE: PropertyOption[] = [
  { value: ME, label: 'wyat', group: 'People' },
  { value: 'human:ada', label: 'ada', group: 'People' },
  { value: 'human:grace', label: 'grace', group: 'People' },
  { value: 'agent:claude', label: 'claude', group: 'Agents' },
  { value: 'agent:overseer', label: 'overseer', group: 'Agents' },
];
const LABELS: PropertyOption[] = ['bug', 'design', 'infra', 'perf', 'docs', 'linear-parity'].map((l) => ({
  value: l,
  label: l,
  color: labelColor(l),
}));
const PROJECTS: PropertyOption[] = [
  { value: 'p-66ccba', label: 'dispatch-app', color: labelColor('dispatch-app') },
  { value: 'p-f80217', label: 'dispatch-core', color: labelColor('dispatch-core') },
  { value: 'p-1', label: 'website', color: labelColor('website') },
];
const MILESTONES: PropertyOption[] = [
  { value: 'e-1ffc7a99', label: 'Linear parity: app', detail: '12-20' },
  { value: 'e-9b316e5a', label: 'Linear parity: core', detail: '01-10' },
];
const CYCLES: PropertyOption[] = [
  { value: 'c-12', label: 'Cycle 12', detail: 'Dec 7 – 20', group: 'Current' },
  { value: 'c-13', label: 'Cycle 13', detail: 'Dec 21 – Jan 3', group: 'Upcoming' },
  { value: 'c-11', label: 'Cycle 11', detail: 'Nov 23 – Dec 6', group: 'Previous' },
];

const query = new URLSearchParams(location.search);
const opened = query.get('open');

function useIssue() {
  const [status, setStatus] = useState('in-progress');
  const [priority, setPriority] = useState('high');
  const [assignee, setAssignee] = useState<string | null>(ME);
  const [labels, setLabels] = useState<string[]>(['design', 'linear-parity']);
  const [estimate, setEstimate] = useState<number | null>(3);
  const [due, setDue] = useState<string | null>(null);
  const [project, setProject] = useState<string | null>('p-66ccba');
  const [milestone, setMilestone] = useState<string | null>('e-1ffc7a99');
  const [cycle, setCycle] = useState<string | null>('c-12');
  useEffect(() => {
    const d = new Date();
    d.setDate(d.getDate() + 3);
    setDue(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`);
  }, []);
  return { status, setStatus, priority, setPriority, assignee, setAssignee, labels, setLabels, estimate, setEstimate, due, setDue, project, setProject, milestone, setMilestone, cycle, setCycle };
}

function Pickers({ variant, issue: i, open }: { variant: TriggerVariant; issue: ReturnType<typeof useIssue>; open?: string | null }) {
  const o = (name: string) => (open === name ? { open: true } : {});
  return (
    <>
      <StatusPicker variant={variant} value={i.status} onChange={i.setStatus} {...o('status')} />
      <PriorityPicker variant={variant} value={i.priority} onChange={i.setPriority} {...o('priority')} />
      <AssigneePicker variant={variant} value={i.assignee} onChange={i.setAssignee} people={PEOPLE} me={ME} {...o('assignee')} />
      <LabelPicker variant={variant} values={i.labels} onChange={i.setLabels} labels={LABELS} {...o('labels')} />
      <EstimatePicker variant={variant} value={i.estimate} onChange={i.setEstimate} {...o('estimate')} />
      <DatePicker variant={variant} value={i.due} onChange={i.setDue} {...o('due')} />
      <ProjectPicker variant={variant} value={i.project} onChange={i.setProject} projects={PROJECTS} {...o('project')} />
      <MilestonePicker variant={variant} value={i.milestone} onChange={i.setMilestone} milestones={MILESTONES} {...o('milestone')} />
      <CyclePicker variant={variant} value={i.cycle} onChange={i.setCycle} cycles={CYCLES} {...o('cycle')} />
    </>
  );
}

function Rail({ issue: i }: { issue: ReturnType<typeof useIssue> }) {
  const v = 'row' as const;
  const rows: [string, ReactNode][] = [
    ['Status', <StatusPicker variant={v} value={i.status} onChange={i.setStatus} />],
    ['Priority', <PriorityPicker variant={v} value={i.priority} onChange={i.setPriority} />],
    ['Assignee', <AssigneePicker variant={v} value={i.assignee} onChange={i.setAssignee} people={PEOPLE} me={ME} />],
    ['Labels', <LabelPicker variant={v} values={i.labels} onChange={i.setLabels} labels={LABELS} />],
    ['Estimate', <EstimatePicker variant={v} value={i.estimate} onChange={i.setEstimate} />],
    ['Due date', <DatePicker variant={v} value={i.due} onChange={i.setDue} />],
    ['Project', <ProjectPicker variant={v} value={i.project} onChange={i.setProject} projects={PROJECTS} />],
    ['Milestone', <MilestonePicker variant={v} value={i.milestone} onChange={i.setMilestone} milestones={MILESTONES} />],
    ['Cycle', <CyclePicker variant={v} value={null} onChange={i.setCycle} cycles={[]} />],
  ];
  return (
    <div className="grid w-64 grid-cols-[76px_1fr] items-center gap-x-2 gap-y-0.5">
      {rows.map(([label, picker]) => (
        <div key={label} className="contents">
          <span className="text-muted-foreground font-book pl-1.5 text-[12px]">{label}</span>
          <div className="min-w-0">{picker}</div>
        </div>
      ))}
    </div>
  );
}

export function Gallery() {
  const i = useIssue();
  const row = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (opened !== 'context' || !row.current) return;
    const r = row.current.getBoundingClientRect();
    row.current.dispatchEvent(
      new MouseEvent('contextmenu', { bubbles: true, clientX: r.left + 120, clientY: r.top + 16, button: 2 })
    );
  }, []);
  return (
    <div className="bg-background text-foreground min-h-screen p-6 text-[13px]">
      <h1 className="mb-4 text-[15px] font-semibold">Property controls</h1>

      <section className="mb-6">
        <h2 className="text-muted-foreground mb-2 text-[11px] font-medium">Chips (new issue, bulk bar)</h2>
        <div className="flex flex-wrap items-center gap-1.5">
          <Pickers variant="chip" issue={i} open={opened} />
        </div>
      </section>

      <div className="flex gap-10">
        <section>
          <h2 className="text-muted-foreground mb-2 text-[11px] font-medium">Rail (issue page)</h2>
          <Rail issue={i} />
        </section>

        <section className="min-w-[420px]">
          <h2 className="text-muted-foreground mb-2 text-[11px] font-medium">Icons (a list row) and its context menu</h2>
          <PropertyContextMenu
            sections={[
              statusSection(i.status, i.setStatus),
              prioritySection(i.priority, i.setPriority),
              assigneeSection(i.assignee, i.setAssignee, PEOPLE),
              labelsSection(i.labels, i.setLabels, LABELS),
              estimateSection(i.estimate, i.setEstimate),
              recordSection('Cycle', i.cycle, i.setCycle, CYCLES),
              recordSection('Milestone', i.milestone, i.setMilestone, MILESTONES),
            ]}
            actions={
              <>
                <ContextMenuItem>
                  <CopyIcon /> Copy ID <ContextMenuShortcut>⌘ .</ContextMenuShortcut>
                </ContextMenuItem>
                <ContextMenuItem>
                  <LinkIcon /> Copy link <ContextMenuShortcut>⌘ ⇧ ,</ContextMenuShortcut>
                </ContextMenuItem>
              </>
            }
          >
            <div ref={row} className="hover:bg-surface-hover rounded-control flex h-8 items-center gap-1 px-2">
              <PriorityPicker variant="icon" value={i.priority} onChange={i.setPriority} />
              <span className="text-muted-foreground w-16 font-mono text-[12px]">DIS-412</span>
              <StatusPicker variant="icon" value={i.status} onChange={i.setStatus} />
              <span className="min-w-0 flex-1 truncate">Property pickers for every issue view</span>
              <DatePicker variant="icon" value={i.due} onChange={i.setDue} />
              <AssigneePicker variant="icon" value={i.assignee} onChange={i.setAssignee} people={PEOPLE} me={ME} />
            </div>
          </PropertyContextMenu>
          <p className="text-muted-foreground font-book mt-2 text-[12px]">Right-click the row.</p>
        </section>
      </div>
    </div>
  );
}
