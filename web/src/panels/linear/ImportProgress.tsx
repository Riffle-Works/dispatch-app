// The Linear import as the person sees it: the phase in plain words, each
// Linear project's "120 of 480", Cancel; then what came in, or what to do.
// `full` is the import panel's and empty Tasks' view; the strip is one line
// above a list that already has issues. Every action is a visible button.
import { useState } from 'react';

import { show } from '@/shell/nav';
import { Button } from '@/ui/button';
import { Progress } from '@/ui/progress';

import { cancelImport, dismissImport, type Import, isRunning, type Job, startImport, totals } from './importer';
import { advice, cameIn, countLine, leftThere, percent, phaseLine } from './words';

/** One bar with its label and count. */
function Bar({ label, done, total, strong }: { label: string; done: number; total: number | null; strong?: boolean }) {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1">
      <span className={strong ? 'truncate text-[13px] font-medium' : 'truncate text-[12px]'}>{label}</span>
      <span className="text-muted-foreground font-book text-[12px] tabular-nums">{countLine(done, total)}</span>
      <Progress value={percent(done, total)} aria-label={`${label}: ${countLine(done, total)}`} className="col-span-2 h-1.5" />
    </div>
  );
}

function jobLine(j: Job): string | null {
  switch (j.state) {
    case 'waiting':
      return 'Waits its turn.';
    case 'cancelled':
      return 'Cancelled. What came in stays.';
    case 'done':
      return j.came ? cameIn(j.came.issues, j.came.projects, j.came.already, j.came.initiatives) : null;
    default:
      return null;
  }
}

/** A failed project: what went wrong in plain words, and the one button that fixes it. */
function Failed({ job, again }: { job: Job; again: () => void }) {
  const a = advice(job.error ?? '');
  return (
    <div role="alert" className="flex flex-col gap-2">
      <p className="text-[13px]">{a.say}</p>
      <div className="flex gap-2">
        {a.action === 'retry' && (
          <Button size="sm" onClick={again}>
            Import again
          </Button>
        )}
        {a.action !== 'retry' && (
          <Button size="sm" onClick={() => show('settings', { section: 'linear' })}>
            Open Settings › Linear
          </Button>
        )}
        <Button size="sm" variant="ghost" onClick={dismissImport}>
          Dismiss
        </Button>
      </div>
      {job.error && <p className="text-muted-foreground font-book text-[11px]">Details: {job.error}</p>}
    </div>
  );
}

/** What a finished import did not bring: each problem as the core says it, and
 *  the initiatives that are other teams'. */
function NotOver({ job }: { job: Job }) {
  const others = leftThere(job.others);
  if (!job.problems.length && !others) return null;
  return (
    <div className="flex flex-col gap-2">
      {job.problems.length > 0 && (
        <div role="alert" className="flex flex-col gap-1">
          <p className="text-[13px]">Some of it did not come over. Import again to finish; nothing comes in twice.</p>
          <ul className="text-muted-foreground font-book flex max-h-40 flex-col gap-0.5 overflow-y-auto text-[12px]">
            {job.problems.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
        </div>
      )}
      {others && <p className="text-muted-foreground font-book text-[12px]">{others}</p>}
    </div>
  );
}

function useCancel() {
  const [note, setNote] = useState<string | null>(null);
  const cancel = async () => {
    setNote(null);
    setNote(await cancelImport());
  };
  return { note, cancel };
}

export function ImportProgress({ imp, full }: { imp: Import; full?: boolean }) {
  const { note, cancel } = useCancel();
  const running = isRunning(imp);
  const t = totals(imp);
  const now = imp.jobs.find((j) => j.state === 'running') ?? null;
  const many = imp.jobs.length > 1;
  const again = () => void startImport(imp.jobs.map((j) => ({ id: j.project, name: j.name })), imp.from);
  const failed = imp.jobs.find((j) => j.state === 'failed');
  const canCancel = running && imp.tracked === true;
  const tracked = imp.tracked === true;
  const showOpen = !running && imp.jobs.some((j) => j.state === 'done');
  const unsaid = imp.jobs.some((j) => j.problems.length > 0);
  const openIssues = () => show('issues', imp.jobs.length === 1 ? { project: imp.jobs[0].project } : {});

  const heading = running
    ? imp.cancelling
      ? 'Cancelling…'
      : phaseLine(now?.status ?? null)
    : failed
      ? many
        ? `${failed.name}: the import stopped.`
        : 'The import stopped.'
      : imp.jobs.every((j) => j.state === 'done')
        ? cameIn(t.issues, t.projects, t.already, t.initiatives)
        : 'Import cancelled. What came in stays.';

  const actions = (
    <div className="flex shrink-0 items-center gap-1.5">
      {canCancel && (
        <Button size={full ? 'sm' : 'xs'} variant="outline" disabled={imp.cancelling} onClick={() => void cancel()}>
          Cancel
        </Button>
      )}
      {!full && running && (
        <Button size="xs" variant="ghost" onClick={() => show('linear')}>
          Details
        </Button>
      )}
      {showOpen && !failed && (
        <Button size={full ? 'sm' : 'xs'} onClick={openIssues}>
          Open issues
        </Button>
      )}
      {!running && !failed && (
        <Button size={full ? 'sm' : 'xs'} variant="ghost" onClick={dismissImport}>
          Dismiss
        </Button>
      )}
    </div>
  );

  if (!full)
    return (
      <div role="status" aria-live="polite" className="border-border flex h-9 shrink-0 items-center gap-3 border-b-[0.5px] px-3">
        <span className="min-w-0 truncate text-[12px] font-medium">{heading}</span>
        {unsaid && (
          <Button size="xs" variant="ghost" onClick={() => show('linear')}>
            Some did not come over
          </Button>
        )}
        {running && tracked && (
          <>
            <span className="text-muted-foreground font-book shrink-0 text-[12px] tabular-nums">
              {countLine(t.done, t.total)} issues
            </span>
            <Progress value={percent(t.done, t.total)} aria-label="Issues imported" className="h-1.5 w-32 shrink-0" />
          </>
        )}
        <span className="flex-1" />
        {failed ? (
          <Button size="xs" onClick={() => show('linear')}>
            What to do
          </Button>
        ) : (
          actions
        )}
        {note && <span className="text-red shrink-0 text-[12px]">{note}</span>}
      </div>
    );

  return (
    <section role="status" aria-live="polite" aria-label="Linear import" className="mx-auto flex w-full max-w-[520px] flex-col gap-5 px-4 py-8">
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <h2 className="text-[15px] font-semibold">{heading}</h2>
          {running && !imp.cancelling && (
            <p className="text-muted-foreground font-book mt-1 text-[12px]">
              {tracked
                ? `${countLine(t.done, t.total)} issues so far. Keep working; this runs on its own.`
                : 'Keep working; this runs on its own. This version of Dispatch shows no counts and can’t cancel.'}
            </p>
          )}
        </div>
        {!failed && actions}
      </div>
      {note && (
        <p role="alert" className="text-red text-[12px]">
          {note}
        </p>
      )}
      {running && !tracked && <Progress value={null} aria-label="Importing" className="h-1.5 animate-pulse" />}
      {imp.jobs.map((j) => (
        <div key={j.project} className="flex flex-col gap-3">
          {many && <h3 className="text-muted-foreground text-[11px] font-medium">{j.name}</h3>}
          {j.state === 'failed' && <Failed job={j} again={again} />}
          {j.state === 'done' && <NotOver job={j} />}
          {jobLine(j) && many && <p className="text-muted-foreground font-book text-[12px]">{jobLine(j)}</p>}
          {j.state === 'running' && tracked && j.status && (
            <div className="flex flex-col gap-3">
              {j.status.projects.length === 0 && (
                <Bar label="Issues" done={j.status.issues.done} total={j.status.issues.total} strong />
              )}
              {j.status.projects.map((p) => (
                <Bar key={p.id} label={p.name} done={p.done} total={p.total} />
              ))}
            </div>
          )}
        </div>
      ))}
    </section>
  );
}
