// What waits on the person, by name: who it is (a task by key and title, a
// session by program, folder and words), what it asks (a gate's tool and
// command), and the answers as buttons. Shared by the Overseer's chat (one card
// per report line, answered in place) and Coming in (one dense row per item).
// Ids show only in a hover.
import { CheckIcon } from 'lucide-react';
import { type ReactNode, useMemo, useState } from 'react';

import { call, type Item, type Line, useList, useProjects, useRuns, useTasks } from '@/core/store';
import {
  answerLabel,
  choiceDone,
  folderName,
  gateSays,
  isCode,
  KIND_VERB,
  nameOfTask,
  sessionName,
  taskName,
} from '@/lib/names';
import { ConnectGithub, useGithubTimes } from '@/components/github-connect';
import { ProjectMark } from '@/components/project-color';
import { dismissals, useDismissal } from '@/lib/dismissals';
import { cn } from '@/lib/utils';
import { whyNot } from '@/lib/why-not';
import { openTarget, type Session, type Target } from '@/panels/sessions/model';
import { openOutside } from '@/shell/outside';
import { openTarget as openPage } from '@/shell/task-modal';
import { Button } from '@/ui/button';

/** What a report line is about, by ids (the core's `LineRefs`). */
export type Refs = NonNullable<Line['refs']>;

/** Who an item or report is about, as a person reads it, and where it opens. */
export type Subject = {
  name: string;
  /** The task's key when it has one, else the name: what a dense row shows. */
  short: string;
  where: string | null;
  /** Its project's name, when it is in one. */
  project: string | null;
  /** That project's id. */
  projectId?: string | null;
  target: Target | null;
  ids: string;
};

/** Names for the ids in items and reports, from the lists the app holds. */
export function useNamer() {
  const tasks = useTasks();
  const runs = useRuns();
  const projects = useProjects();
  const sessions = useList<Session>('sessions');
  return useMemo(() => {
    const taskBy = new Map(tasks.map((t) => [`${t.project}/${t.id}`, t]));
    const runBy = new Map(runs.map((r) => [r.id, r]));
    const runOfSession = new Map(runs.filter((r) => r.session).map((r) => [r.session as string, r]));
    const projectBy = new Map(projects.map((p) => [p.id, p.name ?? null]));
    const sessionBy = new Map(sessions.map((s) => [s.id, s]));
    return (r: {
      kind?: string;
      project?: string | null;
      task?: string | null;
      run?: string | null;
      session?: string | null;
      names?: Item['names'];
    }): Subject => {
      const run = r.run ? runBy.get(r.run) : r.session ? runOfSession.get(r.session) : undefined;
      const project = r.project ?? run?.project ?? null;
      const taskId = r.task ?? run?.task ?? null;
      const task = project && taskId ? taskBy.get(`${project}/${taskId}`) : undefined;
      const s = r.session ? sessionBy.get(r.session) : undefined;
      const n = r.names ?? undefined;
      const name =
        (task && nameOfTask(task)) ??
        taskName(n?.key, n?.title) ??
        (s ? sessionName(s) : null) ??
        (n?.client || n?.label || n?.cwd
          ? sessionName({ id: '', client: n.client, label: n.label, cwd: n.cwd })
          : null) ??
        (r.kind === 'session' ? 'A session' : r.kind === 'connection' ? 'One of your agents' : r.kind === 'usage-limit' && !r.run ? 'The Overseer' : 'A task');
      const where =
        (project && (projectBy.get(project) ?? n?.project)) || folderName(s?.cwd ?? n?.cwd) || null;
      const target: Target | null = run
        ? { view: 'run', args: { run: run.id } }
        : s
          ? openTarget({ s, task: null, run: null })
          : task
            ? { view: 'task', args: { project: task.project, id: task.id } }
            : null;
      const ids = [
        r.run && `run ${r.run}`,
        taskId && `task ${taskId}`,
        project && `project ${project}`,
        r.session && `session ${r.session}`,
      ]
        .filter(Boolean)
        .join(' · ');
      const short = task?.key ?? n?.key ?? name;
      const inProject = (project && (projectBy.get(project) ?? n?.project)) || null;
      return { name, short, where, project: inProject, projectId: project, target, ids };
    };
  }, [tasks, runs, projects, sessions]);
}

/** A subject's name as a link to its page, with its ids in the hover. */
export function SubjectLink({
  subject,
  className,
  short = false,
}: {
  subject: Subject;
  className?: string;
  short?: boolean;
}) {
  const { target, ids } = subject;
  const name = short ? subject.short : subject.name;
  if (!target) {
    return (
      <span title={ids} className={cn('font-medium', className)}>
        {name}
      </span>
    );
  }
  return (
    <button
      type="button"
      title={[short && subject.name, ids].filter(Boolean).join(' · ') || undefined}
      onClick={() => openPage(target)}
      className={cn(
        'hover:text-primary cursor-pointer text-left font-medium underline-offset-2 hover:underline',
        className
      )}
    >
      {name}
    </button>
  );
}

/** What an item asks, in a line: a gate's tool and command, else its own words. */
export function askedLine(it: Pick<Item, 'kind' | 'asked'> | null, kind: string): string {
  if (kind === 'gate') return gateSays(it?.asked?.tool, it?.asked?.text);
  if (kind === 'question') return it?.asked?.text ?? 'Asks you something';
  return KIND_VERB[kind] ?? kind;
}

/** Answers an item through the core (`body`: a reply's words). */
export async function answer(item: string, choice: string, body?: string) {
  await call('overseer.answer', (body === undefined ? { item, choice } : { item, choice, body }) as never);
}

const dismissed = dismissals(
  (item) => answer(item, 'dismiss'),
  (f, ms) => {
    const t = setTimeout(f, ms);
    return () => clearTimeout(t);
  }
);

/** Answering one item where it shows: what is on its way, what it did, and why
 *  the core refused. A dismissal is held for a moment so it can be undone. */
export function useAnswer(it: Pick<Item, 'item' | 'atMs'>) {
  const [busy, setBusy] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [refused, setRefused] = useState<unknown>(null);
  const dismissal = useDismissal(dismissed, it);
  const go = async (choice: string) => {
    setRefused(null);
    if (choice === 'dismiss') return dismissed.hold(it);
    setBusy(choice);
    try {
      await answer(it.item, choice);
      setDone(choice);
    } catch (e) {
      setRefused(e ?? 'no answer');
    } finally {
      setBusy(null);
    }
  };
  return {
    busy,
    done: dismissal?.state === 'sent' ? 'dismiss' : done,
    held: dismissal?.state === 'held',
    refused: dismissal?.state === 'refused' && refused === null ? dismissal.why : refused,
    go,
    undo: () => dismissed.undo(it),
  };
}

/** Why an answer was refused, in the core's words, with where to go next.
 *  `project`: whose answer it was, so a missing GitHub connection can be made here. */
export function Refused({ why, project, className }: { why: unknown; project?: string | null; className?: string }) {
  if (why === null || why === undefined) return null;
  const { text, url, connect } = whyNot(why);
  const said = (
    <div role="alert" className="flex flex-wrap items-center gap-x-1.5 gap-y-1">
      <span className="text-state-failed min-w-0 [overflow-wrap:anywhere] select-text">{text}</span>
      {url && (
        <Button size="xs" variant="ghost" className="h-5 px-1.5 text-[11px]" onClick={() => void openOutside(url)}>
          {new URL(url).hostname === 'github.com' ? 'Open on GitHub' : 'Open'}
        </Button>
      )}
    </div>
  );
  return (
    <div className={cn('font-book flex flex-col gap-1.5 text-[12px]', className)}>
      {connect && project ? (
        <UntilConnected project={project}>
          {said}
          <ConnectGithub project={project} url={url} />
        </UntilConnected>
      ) : (
        said
      )}
    </div>
  );
}

/** Shows until the project is connected to GitHub, here or anywhere in the window. */
function UntilConnected({ project, children }: { project: string; children: ReactNode }) {
  const times = useGithubTimes(project);
  const [before] = useState(times);
  return times > before ? null : children;
}

/** A dismissal that can still be taken back. */
export function Undoable({ onUndo, className }: { onUndo: () => void; className?: string }) {
  return (
    <div role="status" className={cn('text-muted-foreground font-book flex items-center gap-1 text-[12px]', className)}>
      Dismissed
      <Button size="xs" variant="ghost" className="h-5 px-1.5 text-[11px]" onClick={onUndo}>
        Undo
      </Button>
    </div>
  );
}

const ago = (ms: number) => {
  const m = Math.round((Date.now() - ms) / 60000);
  return m < 1 ? 'now' : m < 60 ? `${m}m` : m < 1440 ? `${Math.round(m / 60)}h` : `${Math.round(m / 1440)}d`;
};

/** What a report line answers once its item is gone: nothing. */
const GONE = { item: '', atMs: 0 };

/** One report line in the Overseer's chat, as a card: who, what the tool
 *  wants (`cargo test · dispatch-core`), the answers. Answered or resolved, it
 *  folds to one muted line in place. */
export function AttentionCard({ refs, live, at }: { refs: Refs; live: Item | null; at: number }) {
  const namer = useNamer();
  const subject = namer({ ...refs, names: live?.names });
  const { busy, done: chosen, held, refused, go, undo } = useAnswer(live ?? GONE);
  const kind = refs.kind;

  if (!live || chosen) {
    return (
      <div className="text-muted-foreground font-book flex items-center gap-1.5 self-start text-[12px]">
        <CheckIcon className="size-3 shrink-0" />
        <SubjectLink subject={subject} short className="text-muted-foreground font-book" />
        <span>
          {chosen ? choiceDone(chosen) : kind === 'gate' || kind === 'question' ? 'answered' : 'cleared'}
        </span>
      </div>
    );
  }

  if (held) {
    return (
      <div className="flex items-center gap-1.5 self-start text-[12px]">
        <SubjectLink subject={subject} short className="text-muted-foreground font-book" />
        <Undoable onUndo={undo} />
      </div>
    );
  }
  const gate = kind === 'gate';
  const what = askedLine(live, kind);
  return (
    <div
      data-slot="attention-card"
      className="bg-surface-quaternary rounded-card shadow-card flex flex-col gap-2 self-stretch p-2.5"
    >
      <div className="text-muted-foreground font-book flex items-center gap-1.5 text-[12px]">
        <SubjectLink subject={subject} className="text-foreground truncate" />
        {!gate && kind !== 'question' && <span className="shrink-0">{what}</span>}
        <span className="ml-auto shrink-0 tabular-nums" title={new Date(at).toLocaleString()}>
          {ago(live.atMs)}
        </span>
      </div>
      {(gate || kind === 'question') && (
        <div className="max-h-48 overflow-auto text-[13px] whitespace-pre-wrap [overflow-wrap:anywhere]">
          <span className={cn(gate && isCode(live.asked?.tool) && 'font-mono text-[12px]')}>{what}</span>
          {subject.where && <span className="text-muted-foreground font-book"> · {subject.where}</span>}
        </div>
      )}
      <div className="flex flex-wrap gap-1">
        {live.choices.map((c, i) => (
          <Button
            key={c}
            size="xs"
            variant={i === 0 ? 'default' : 'ghost'}
            disabled={busy !== null}
            onClick={() => void go(c)}
          >
            {answerLabel(kind, c)}
          </Button>
        ))}
      </div>
      <Refused why={refused} project={live.project} />
    </div>
  );
}

/** Which project a row is in: its colour and name. */
export function ProjectTag({ id, name, className }: { id?: string | null; name: string; className?: string }) {
  return (
    <span className={cn('text-muted-foreground font-book inline-flex min-w-0 items-center gap-1 text-[11px]', className)}>
      <ProjectMark id={id} className="size-1.5 rounded-[2px]" />
      <span className="truncate">{name}</span>
    </span>
  );
}
