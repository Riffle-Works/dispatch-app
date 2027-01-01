// How a session's work stands: the task list its agent keeps
// (`session.setPlan`), the pull request of the branch it is on with its
// checks, and the files it handed you (`session.shareFile`). A section with
// nothing to show is not there. On the session page, and in the dock beside
// a session's terminal.
import { invoke } from '@tauri-apps/api/core';
import {
  CheckIcon,
  ChevronRightIcon,
  CircleIcon,
  CircleDotIcon,
  FileIcon,
  FolderIcon,
  GitPullRequestIcon,
  MinusIcon,
  XIcon,
} from 'lucide-react';
import { type ReactNode, useEffect, useState } from 'react';
import { toast } from 'sonner';

import { Empty } from '@/components/Empty';
import { call, useCoreEvent } from '@/core/store';
import type { CoreMethods } from '@/core/methods.gen';
import { cn } from '@/lib/utils';
import { openOutside } from '@/shell/outside';
import { IconButton } from '@/ui/ai/icon-button';
import { ListRow } from '@/ui/ai/list-row';
import { Checkbox } from '@/ui/checkbox';
import { Spinner } from '@/ui/spinner';

import type { Session } from '../sessions/model';
import { type Check, checksSay, doneCount, pullEvery, pullSays, type Step } from './progress';
import { Tip } from './tip';
import { usePoll } from './use-poll';

type Plan = CoreMethods['session.plan']['result'];
type Files = CoreMethods['session.files']['result']['files'];
type PullNow = CoreMethods['session.pull']['result'];

function Section({ title, trailing, children }: { title: string; trailing?: ReactNode; children: ReactNode }) {
  return (
    <section aria-label={title} className="pt-3">
      <h2 className="text-muted-foreground font-book flex h-6 items-center gap-2 px-2 text-[12px]">
        {title}
        {trailing}
      </h2>
      {children}
    </section>
  );
}

const STEP = {
  done: <CheckIcon className="text-state-landing" aria-label="Done" />,
  active: <CircleDotIcon className="text-state-working" aria-label="In progress" />,
  pending: <CircleIcon className="text-muted-foreground" aria-label="To do" />,
} satisfies Record<Step['state'], ReactNode>;

function Steps({ steps }: { steps: Step[] }) {
  return (
    <Section
      title="Tasks"
      trailing={
        <span className="tabular-nums" data-plan-count>
          {doneCount(steps)} of {steps.length}
        </span>
      }
    >
      <ol data-plan>
        {steps.map((s, i) => (
          <li key={i} data-step={s.state} className="flex min-h-7 items-start gap-2 px-2 py-1 text-[13px]">
            <span className="mt-[3px] shrink-0 [&_svg]:size-3.5">{STEP[s.state]}</span>
            <span className={cn('min-w-0 [overflow-wrap:anywhere]', s.state === 'done' && 'text-muted-foreground')}>
              {s.text}
            </span>
          </li>
        ))}
      </ol>
    </Section>
  );
}

const CHECK = {
  passed: <CheckIcon className="text-state-landing" aria-label="Passed" />,
  failed: <XIcon className="text-state-failed" aria-label="Failed" />,
  running: <Spinner aria-label="Running" />,
  other: <MinusIcon className="text-muted-foreground" aria-label="Skipped" />,
} satisfies Record<Check['state'], ReactNode>;

function PullSection({ session, now, onChange }: { session: string; now: PullNow; onChange: () => Promise<void> }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const p = now.pull;
  if (!p) return null;
  const checks = checksSay(p.checks);
  const says = pullSays(p);
  const auto = async (on: boolean) => {
    setBusy(true);
    try {
      await call('session.pullAutoMerge', { session, number: p.number, head: p.head, on });
      await onChange();
    } catch (e) {
      toast.error(String(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Section title="Pull request">
      <ListRow
        role="button"
        data-pull={p.number}
        className="h-8 px-2 [--row-id:auto]"
        leading={<GitPullRequestIcon />}
        id={`#${p.number}`}
        title={p.title}
        trailing={says && <span className="text-muted-foreground font-book shrink-0 text-[12px]">{says}</span>}
        onClick={() => void openOutside(p.url)}
      />
      {p.checks.length > 0 && (
        <ListRow
          role="button"
          aria-expanded={open}
          data-checks={checks.state}
          className="h-8 px-2"
          leading={CHECK[checks.state]}
          title={<span className={cn(checks.state === 'failed' && 'text-state-failed')}>{checks.text}</span>}
          trailing={<ChevronRightIcon className={cn('text-muted-foreground size-3.5', open && 'rotate-90')} />}
          onClick={() => setOpen((o) => !o)}
        />
      )}
      {open &&
        p.checks.map((c, i) => (
          <ListRow
            key={`${c.name}:${i}`}
            role={c.url ? 'button' : 'listitem'}
            className="ml-5 h-7 px-2"
            leading={CHECK[c.state]}
            title={<span className="font-book">{c.name}</span>}
            onClick={c.url ? () => void openOutside(c.url!) : undefined}
          />
        ))}
      {p.state === 'open' && !p.draft && (p.autoMerge || p.gate === 'held') && (
        <label className="flex h-8 items-center gap-2 px-2 text-[13px]">
          <Checkbox checked={p.autoMerge} disabled={busy} onCheckedChange={(on) => void auto(on)} />
          Merge when checks pass
        </label>
      )}
      {p.state === 'open' && !p.draft && !p.autoMerge && p.gate === 'ready' && checks.state !== 'passed' && (
        <p className="text-muted-foreground font-book px-2 py-1 text-[12px]" data-no-wait>
          Nothing on GitHub makes this wait for its checks, so it can’t merge by itself.
        </p>
      )}
    </Section>
  );
}

function FilesSection({ files }: { files: Files }) {
  const show = (path: string, reveal: boolean) =>
    void invoke('file_show', { path, reveal }).catch((e) => toast.error(String(e)));
  return (
    <Section title="Files">
      {files.map((f) => (
        <ListRow
          key={f.path}
          role={f.exists ? 'button' : 'listitem'}
          data-file={f.name}
          className={cn('h-8 px-2', !f.exists && 'opacity-50')}
          leading={<FileIcon />}
          title={
            <span className="flex min-w-0 items-baseline gap-2" title={f.path}>
              <span className="shrink-0">{f.name}</span>
              {f.note && <span className="text-muted-foreground font-book truncate text-[12px]">{f.note}</span>}
            </span>
          }
          trailing={
            f.exists ? (
              <Tip label="Show in Finder">
                <IconButton
                  label="Show in Finder"
                  className="size-6"
                  onClick={(e) => {
                    e.stopPropagation();
                    show(f.path, true);
                  }}
                >
                  <FolderIcon />
                </IconButton>
              </Tip>
            ) : (
              <span className="text-muted-foreground font-book text-[12px]">Deleted</span>
            )
          }
          onClick={f.exists ? () => show(f.path, false) : undefined}
        />
      ))}
    </Section>
  );
}

/** `empty` is what to say when there is nothing yet; left out, nothing. */
export function Progress({ session: s, visible = true, empty }: { session: Session; visible?: boolean; empty?: string }) {
  const [plan, setPlan] = useState<Plan | null>(null);
  const [files, setFiles] = useState<Files>([]);
  const [pull, setPull] = useState<PullNow | null>(null);
  const session = s.id;

  useEffect(() => {
    let live = true;
    setPlan(null);
    setFiles([]);
    setPull(null);
    call('session.plan', { session }).then((p) => live && setPlan(p)).catch(() => {});
    call('session.files', { session }).then((f) => live && setFiles(f.files)).catch(() => {});
    return () => {
      live = false;
    };
  }, [session]);
  useCoreEvent(['session.planChanged'], (e) => {
    const p = e.params as unknown as Plan;
    if (p.session === session) setPlan(p);
  });
  useCoreEvent(['session.fileShared'], (e) => {
    if (e.params.session === session)
      call('session.files', { session }).then((f) => setFiles(f.files)).catch(() => {});
  });
  const readPull = async () => setPull(await call('session.pull', { session }));
  usePoll(visible && s.state !== 'ended', pullEvery(pull?.pull), readPull, [session]);

  const steps = plan?.steps ?? [];
  if (empty && steps.length === 0 && files.length === 0 && !pull?.pull)
    return <Empty className="m-auto">{empty}</Empty>;
  return (
    <div data-progress className="-mx-2">
      {steps.length > 0 && <Steps steps={steps} />}
      {pull?.pull && <PullSection session={session} now={pull} onChange={readPull} />}
      {files.length > 0 && <FilesSection files={files} />}
    </div>
  );
}

/** The same, as a pane beside a session's terminal. */
export function ProgressPane({ session, visible }: { session: Session; visible: boolean }) {
  return (
    <div className="flex h-full min-h-0 flex-col overflow-y-auto px-1.5 pb-2">
      <Progress session={session} visible={visible} empty="Nothing yet." />
    </div>
  );
}
