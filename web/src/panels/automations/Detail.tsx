// One automation: what it does (shown before anything that approves it), its
// switch, a dry run, and each firing: what it changed, asked and would do,
// with the tasks and runs it touched.
import { useCallback, useEffect, useState } from 'react';

import type { CoreMethods } from '@/core/methods.gen';
import { call, useCoreEvent, useRuns, useTaskKeys, useTasks } from '@/core/store';
import { show } from '@/shell/nav';
import { ShimmerLabel } from '@/ui/ai/shimmer';
import { Switch } from '@/ui/ai/switch';
import { Alert, AlertDescription } from '@/ui/alert';
import { Badge } from '@/ui/badge';
import { Button } from '@/ui/button';
import { SheetHeader, SheetTitle } from '@/ui/sheet';

import { ago, why } from '../settings/parts';
import { core } from './core';
import {
  actOnShown,
  approveParams,
  canDryRun,
  canEdit,
  canRun,
  canSwitch,
  costWord,
  type Firing,
  firingState,
  grantsWords,
  sections,
  type Step,
  stepState,
  type Touched,
  touched,
  triggerWords,
} from './model';

export type Automation = CoreMethods['automation.list']['result']['automations'][number];

/** Re-reads on the events that change an automation or its firings. */
const REFRESH_ON = ['collection.', 'overseer.action', 'overseer.changed'];

export function Detail({
  project,
  automation,
  onEdit,
  onRemoved,
  onEnable,
  onLeave,
  onApproved,
  onChanged,
  changed,
}: {
  project: string;
  automation: Automation;
  onEdit: () => void;
  onRemoved: () => void;
  onEnable: (on: boolean) => void;
  /** Before a link opens another panel: the sheet closes. */
  onLeave: () => void;
  /** Approval lives in this machine's database, which no event announces. */
  onApproved: () => void;
  /** It changed since it was shown: the new version, to approve. */
  onChanged: (latest: Automation) => void;
  /** This is a version that changed under an action. */
  changed: boolean;
}) {
  const [history, setHistory] = useState<Firing[] | null>(null);
  const [links, setLinks] = useState<Touched>(new Map());
  const [dry, setDry] = useState(false);
  // Edit was pressed before approving: the form opens once it is approved.
  const [editAfter, setEditAfter] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const read = useCallback(() => {
    call('automation.get', { project, automation: automation.id }).then(
      (r) => {
        setHistory(r.history);
        if (r.history.some((f) => f.changed.length || f.asked.length || f.planned.length))
          call('overseer.actions', {}).then(
            (a) => setLinks(touched(a.actions)),
            () => {}
          );
      },
      (e) => setError(why(e))
    );
  }, [project, automation.id]);
  useEffect(read, [read]);
  useCoreEvent(REFRESH_ON, read);

  const act = async (f: () => Promise<unknown>) => {
    setError(null);
    try {
      await f();
    } catch (e) {
      setError(why(e));
    }
  };
  const dryRun = () =>
    act(async () => {
      setDry(true);
      try {
        const r = await actOnShown<Automation>(core, project, automation, 'automation.run', {
          automation: automation.id,
          dryRun: true,
          wait: true,
        });
        if (!r.done) onChanged(r.latest);
      } finally {
        setDry(false);
        read();
      }
    });
  const runNow = () =>
    act(async () => {
      const r = await actOnShown<Automation>(core, project, automation, 'automation.run', {
        automation: automation.id,
        wait: false,
      });
      if (!r.done) onChanged(r.latest);
      read();
    });
  const approve = () =>
    act(async () => {
      await call('automation.approve', approveParams(project, automation));
      onApproved();
      if (editAfter) {
        setEditAfter(false);
        onEdit();
      }
    });
  const edit = () => (canEdit(automation) ? onEdit() : setEditAfter(true));
  const remove = () =>
    act(async () => {
      await call('automation.remove', { project, automation: automation.id });
      onRemoved();
    });

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <SheetHeader className="gap-1 px-4 pt-4 pb-2">
        <SheetTitle className="pr-8 text-[15px]">{automation.name}</SheetTitle>
      </SheetHeader>
      <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-6">
        <dl className="divide-border-subtle border-border-subtle divide-y border-y text-[13px]">
          {!automation.approved && <Fact term="Name">{automation.name}</Fact>}
          <Fact term="When">{triggerWords(automation.trigger)}</Fact>
          <Fact term="Without asking">{grantsWords(automation.grants)}</Fact>
          <Fact term="Instructions">
            <p className="font-book whitespace-pre-wrap">{automation.instructions}</p>
          </Fact>
        </dl>

        {!automation.approved && (
          <Alert className="mt-3">
            <AlertDescription>
              {changed
                ? 'It changed since you looked. Nothing was done. This is the new version.'
                : 'Changed elsewhere. It fires here once you approve what is above.'}
              {editAfter && ' Approve it to edit.'}
            </AlertDescription>
          </Alert>
        )}
        {automation.approved && changed && (
          <Alert className="mt-3">
            <AlertDescription>
              It changed since you looked. Nothing was done. This is the new version.
            </AlertDescription>
          </Alert>
        )}

        <div className="mt-3 flex flex-wrap items-center gap-1.5">
          {!automation.approved && (
            <Button size="sm" onClick={() => void approve()}>
              Approve
            </Button>
          )}
          <Button
            size="sm"
            variant={automation.approved ? 'default' : 'outline'}
            disabled={dry || !canDryRun(automation)}
            onClick={() => void dryRun()}
          >
            Dry run
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={dry || !canRun(automation)}
            onClick={() => void runNow()}
          >
            Run now
          </Button>
          <Button size="sm" variant="outline" onClick={edit}>
            Edit
          </Button>
          <Button size="sm" variant="ghost" onClick={() => void remove()}>
            Remove
          </Button>
          <div className="flex-1" />
          <Switch
            label="On"
            checked={automation.enabled}
            disabled={!canSwitch(automation)}
            onCheckedChange={(on) => onEnable(on)}
            aria-label={`${automation.name} is on`}
          />
        </div>
        {dry && <ShimmerLabel className="mt-2 block text-[12px]">Dry running…</ShimmerLabel>}
        {error && <p className="text-red font-book mt-2 text-[12px]">{error}</p>}

        <h2 className="text-muted-foreground mt-5 mb-1 text-[11px] font-medium">History</h2>
        {history?.length === 0 && <p className="text-muted-foreground font-book text-[12px]">Not run yet.</p>}
        <div className="flex flex-col gap-3">
          {history?.map((f) => (
            <FiringView key={f.id} f={f} links={links} leave={onLeave} />
          ))}
        </div>
      </div>
    </div>
  );
}

function Fact({ term, children }: { term: string; children: React.ReactNode }) {
  return (
    <div className="flex gap-3 py-2">
      <dt className="text-muted-foreground w-28 shrink-0 text-[12px]">{term}</dt>
      <dd className="min-w-0 flex-1">{children}</dd>
    </div>
  );
}

function FiringView({ f, links, leave }: { f: Firing; links: Touched; leave: () => void }) {
  const cost = costWord(f.costUsd);
  const parts = sections(f);
  return (
    <section data-slot="firing" className="border-border-subtle rounded-lg border px-3 py-2">
      <div className="flex items-center gap-2 text-[12px]">
        <Badge variant={f.state === 'failed' ? 'destructive' : 'secondary'}>{firingState(f)}</Badge>
        <span className="font-book text-muted-foreground tabular-nums">{ago(f.atMs)}</span>
        {f.manual && <span className="font-book text-muted-foreground">by you</span>}
        <div className="flex-1" />
        {cost && <span className="font-book text-muted-foreground">{cost}</span>}
      </div>
      {f.error && <p className="text-red font-book mt-1 text-[12px]">{f.error}</p>}
      {parts.length === 0 && f.state === 'done' && (
        <p className="text-muted-foreground font-book mt-1 text-[12px]">Nothing to do.</p>
      )}
      {parts.map((s) => (
        <div key={s.title} className="mt-2">
          <h3 className="text-muted-foreground text-[11px] font-medium">{s.title}</h3>
          <ul className="mt-0.5 flex flex-col gap-1">
            {s.steps.map((st) => (
              <StepRow key={st.action} step={st} links={links} leave={leave} />
            ))}
          </ul>
        </div>
      ))}
    </section>
  );
}

function StepRow({ step, links, leave }: { step: Step; links: Touched; leave: () => void }) {
  const keys = useTaskKeys();
  const tasks = useTasks();
  const runs = useRuns();
  const made = links.get(step.action);
  const state = stepState(step.state);
  const project = (id: string) => tasks.find((t) => t.id === id)?.project;
  const go: typeof show = (name, args) => {
    leave();
    show(name, args);
  };
  return (
    <li className="flex flex-wrap items-baseline gap-x-2 text-[13px]">
      <span className="font-book min-w-0">{step.summary}</span>
      {state && <span className="text-muted-foreground font-book text-[12px]">{state}</span>}
      {made?.tasks.map((t) => (
        <Button
          key={t}
          size="xs"
          variant="outline"
          onClick={() => go('task', { project: project(t), id: t })}
        >
          {keys.get(t) ?? 'Task'}
        </Button>
      ))}
      {made?.runs.map((r) => {
        const task = runs.find((x) => x.id === r)?.task;
        return (
          <Button key={r} size="xs" variant="outline" onClick={() => go('run', { run: r })}>
            {task && keys.get(task) ? `${keys.get(task)} run` : 'Run'}
          </Button>
        );
      })}
    </li>
  );
}
