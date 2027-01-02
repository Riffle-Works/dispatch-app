// Follow-ups: a person's todo items, each tied to the session or run that
// produced it. The core streams them in the snapshot's `followups` list, so
// the Follow-ups panel, the sidebar count and the Sessions and Run panels all
// read the same local list. Shared by those panels.
import { ArrowUpRightIcon, CheckIcon, ClockIcon, SquarePlusIcon } from 'lucide-react';
import { memo, useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';

import { call, type Project, type Run, useCore, useList, useProjects, useTaskKeys } from '@/core/store';
import { cn } from '@/lib/utils';
import { openTerminal } from '@/panels/terminal/open';
import { show } from '@/shell/nav';
import { openTaskModal } from '@/shell/task-modal';
import { IconButton } from '@/ui/ai/icon-button';
import { ListRow } from '@/ui/ai/list-row';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from '@/ui/dropdown-menu';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/ui/tooltip';

import { IdMarkdown } from './IdText';
import { ProjectMark } from './project-color';
import { ago, failure, type Followup, stateNow, tomorrowMorning } from './followups-model';

export { ago, type Followup, openCount, stateNow, tomorrowMorning } from './followups-model';

/** The time to judge snoozes by; ticks when the next snooze ends, so it reopens live. */
function useSnoozeClock(all: Followup[]): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const next = Math.min(...all.map((f) => (f.snoozedUntilMs && f.snoozedUntilMs > now ? f.snoozedUntilMs : Infinity)));
    if (!Number.isFinite(next)) return;
    const timer = setTimeout(() => setNow(Date.now()), Math.min(next - now + 50, 2 ** 31 - 1));
    return () => clearTimeout(timer);
  }, [all, now]);
  return now;
}

/** Open follow-ups by session id, for a count beside each session. */
export function useOpenBySession(): Map<string, number> {
  const all = useList<Followup>('followups');
  const clock = useSnoozeClock(all);
  return useMemo(() => {
    const now = Math.max(clock, Date.now());
    const out = new Map<string, number>();
    for (const f of all)
      if (f.session && stateNow(f, now) === 'open') out.set(f.session, (out.get(f.session) ?? 0) + 1);
    return out;
  }, [all, clock]);
}

/** The follow-ups still to do (open, or snoozed when asked), newest first. */
export function useFollowups(opts: { session?: string; run?: string; snoozed?: boolean } = {}) {
  const all = useList<Followup>('followups');
  const { session, run, snoozed = false } = opts;
  const clock = useSnoozeClock(all);
  return useMemo(() => {
    const now = Math.max(clock, Date.now());
    return all
      .filter((f) => {
        const s = stateNow(f, now);
        return (s === 'open' || (snoozed && s === 'snoozed')) &&
          (session === undefined || f.session === session) &&
          (run === undefined || f.run === run);
      })
      .sort((a, b) => b.createdMs - a.createdMs);
  }, [all, clock, session, run, snoozed]);
}


/** Where a follow-up opens: its task in the modal, else where it came from. */
export function openFollowup(f: Followup, terminalOf: (session: string) => string | null | undefined) {
  const { project, task } = f;
  if (project && task) return () => openTaskModal(project, task);
  return openSource(f, terminalOf);
}

/** Open what a follow-up came from: its run, else its session's terminal. */
export function openSource(f: Followup, terminalOf: (session: string) => string | null | undefined) {
  if (f.run) return () => show('run', { run: f.run });
  const terminal = f.session ? terminalOf(f.session) : null;
  return terminal ? () => openTerminal(terminal) : undefined;
}

/** Runs a follow-up action; a failure is said in a toast, never dropped. */
const act = (what: string, p: Promise<unknown>) => void p.catch((e) => toast.error(failure(what, e)));

function Action({ label, onClick, children }: { label: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <IconButton
            label={label}
            className="size-6"
            onClick={(e) => {
              e.stopPropagation();
              onClick();
            }}
          />
        }
      >
        {children}
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

function Promote({ f, projects }: { f: Followup; projects: Project[] }) {
  return (
    <DropdownMenu>
      <Tooltip>
        <TooltipTrigger
          render={
            <DropdownMenuTrigger
              render={<IconButton label="Make a task" className="size-6" onClick={(e) => e.stopPropagation()} />}
            />
          }
        >
          <SquarePlusIcon />
        </TooltipTrigger>
        <TooltipContent>Make a task</TooltipContent>
      </Tooltip>
      <DropdownMenuContent align="end" className="min-w-44">
        <DropdownMenuGroup>
          <DropdownMenuLabel>Make a task in</DropdownMenuLabel>
          {projects.map((p) => (
          <DropdownMenuItem
            key={p.id}
            onClick={() => act("Couldn't make the task", call('followup.promote', { id: f.id, project: p.id }))}
          >
            {p.name || 'Unnamed project'}
          </DropdownMenuItem>
          ))}
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** The follow-ups opened in place. Here and not in a row, which a list drops once off screen. */
const expanded = new Set<string>();

/** One follow-up: a check to finish it and its title; a tap opens it in place, with its details
 * and actions. Done, snooze, make a task and open its source show on hover too. */
export const FollowupRow = memo(function FollowupRow({
  f,
  open,
  indent = 0,
  at,
  of,
  wrap = false,
}: {
  f: Followup;
  /** Opens where it came from, when that is on this machine. */
  open?: () => void;
  indent?: 0 | 1;
  /** Its place in the list and the list's length, for a list that draws only the rows on screen. */
  at?: number;
  of?: number;
  /** For a narrow column: the title wraps, and the actions sit over the row's end on hover. */
  wrap?: boolean;
}) {
  const project = useCore((s) => f.project ?? ((s.lists.runs ?? []) as Run[]).find((r) => r.id === f.run)?.project);
  const projects = useProjects();
  const keys = useTaskKeys();
  const [leaving, setLeaving] = useState(false);
  const [opened, setOpened] = useState(() => expanded.has(f.id));
  const snoozed = stateNow(f) === 'snoozed';
  const toggle = () => {
    if (opened) expanded.delete(f.id);
    else expanded.add(f.id);
    setOpened(!opened);
  };
  const done = () => {
    setLeaving(true);
    act(
      "Couldn't finish the follow-up",
      call('followup.done', { id: f.id }).catch((e) => {
        setLeaving(false);
        throw e;
      })
    );
  };
  const actions = (
    <>
      <Action label="Done" onClick={done}>
        <CheckIcon />
      </Action>
      {snoozed ? (
        <Action label="Wake" onClick={() => act("Couldn't wake the follow-up", call('followup.set', { id: f.id, state: 'open' }))}>
          <ClockIcon />
        </Action>
      ) : (
        <Action
          label="Snooze until tomorrow"
          onClick={() =>
            act("Couldn't snooze the follow-up", call('followup.set', { id: f.id, state: 'snoozed', snoozedUntilMs: tomorrowMorning() }))
          }
        >
          <ClockIcon />
        </Action>
      )}
      {!f.task && projects.length > 0 && <Promote f={f} projects={projects} />}
      {open && (
        <Action label={f.task && wrap ? 'Open its task' : 'Open its session'} onClick={open}>
          <ArrowUpRightIcon />
        </Action>
      )}
    </>
  );
  const row = (
    <ListRow
      role="button"
      aria-expanded={opened}
      indent={indent}
      className={cn('group/fu px-2', wrap || opened ? 'h-auto min-h-8 items-start py-1.5 leading-5' : 'h-8', leaving && 'opacity-50')}
      leading={
        <button
          type="button"
          aria-label="Done"
          onClick={(e) => {
            e.stopPropagation();
            done();
          }}
          className={cn(
            'hover:bg-surface-control flex size-3.5 shrink-0 items-center justify-center rounded-full border-[1px]',
            wrap ? 'border-primary' : 'border-border-chip',
            (wrap || opened) && 'mt-[6px]'
          )}
        >
          {leaving && <CheckIcon className="size-2.5" />}
        </button>
      }
      title={
        <span className="flex min-w-0 items-baseline gap-2" title={opened ? undefined : f.title}>
          <span
            className={cn(
              wrap || opened ? '[overflow-wrap:anywhere] whitespace-normal' : 'truncate',
              wrap && 'font-book',
              wrap && !opened && 'line-clamp-3'
            )}
          >
            {f.title}
          </span>
          {!wrap && f.task && keys.has(f.task) && (
            <button
              type="button"
              className="text-muted-foreground hover:text-foreground font-book shrink-0 font-mono text-[11px]"
              title={f.task}
              disabled={!f.project}
              onClick={(e) => {
                e.stopPropagation();
                if (f.project && f.task) openTaskModal(f.project, f.task);
              }}
            >
              {keys.get(f.task)}
            </button>
          )}
        </span>
      }
      trailing={
        <span className="font-book flex shrink-0 items-center gap-0.5 text-[12px]">
          {snoozed && (
            <span className="text-muted-foreground mr-1.5 tabular-nums">
              until {new Date(f.snoozedUntilMs ?? 0).toLocaleDateString(undefined, { weekday: 'short' })}
            </span>
          )}
          {!opened && (
            <span
              className={cn(
                'items-center gap-0.5',
                wrap
                  ? 'bg-surface-popover shadow-card rounded-control absolute top-1 right-1 flex opacity-0 group-focus-within/fu:opacity-100 group-hover/fu:opacity-100 has-data-popup-open:opacity-100'
                  : 'hidden group-hover/fu:flex'
              )}
            >
              {actions}
            </span>
          )}
          {wrap && <ProjectMark named id={project} className="mr-1" />}
          <span className={cn('text-muted-foreground min-w-8 text-right tabular-nums', !wrap && 'w-8', !wrap && !opened && 'group-hover/fu:hidden')}>
            {ago(f.createdMs)}
          </span>
        </span>
      }
      onClick={toggle}
    />
  );
  return (
    <div role="listitem" data-followup={f.id} aria-posinset={at} aria-setsize={of}>
      {row}
      {opened && (
        <div className={cn('pr-2 pb-2 pl-[30px]', leaving && 'opacity-50')}>
          {f.body && <IdMarkdown content={f.body} className="text-muted-foreground text-[13px] select-text" />}
          <div className="text-muted-foreground mt-1 -ml-1 flex items-center gap-0.5">{actions}</div>
        </div>
      )}
    </div>
  );
});


/** A session's or run's own follow-ups, for the Sessions and Run panels: nothing when there
 * are none. */
export function OwnFollowups({
  session,
  run,
  className,
}: {
  session?: string;
  run?: string;
  className?: string;
}) {
  const items = useFollowups({ session, run });
  if (items.length === 0) return null;
  return (
    <section aria-label="Follow-ups" className={cn('flex flex-col', className)}>
      <div className="text-muted-foreground font-book flex h-7 items-center gap-1.5 px-2 text-[12px]">
        Follow-ups
        <span className="tabular-nums">{items.length}</span>
        <button
          type="button"
          className="hover:text-foreground ml-auto"
          onClick={() => show('followups', session ? { session } : {})}
        >
          All
        </button>
      </div>
      <div role="list">
        {items.map((f) => (
          <FollowupRow key={f.id} f={f} />
        ))}
      </div>
    </section>
  );
}
