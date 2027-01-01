// The projects a team shares: under each team on the Team page, in Settings
// and in setup. Yours that only this Mac has get Share (`project.share`);
// what a teammate shared gets Add, which asks for your copy of its code
// (`project.link`). `ShareNudge` is the same Share where tasks are read, so
// nobody takes a project for shared when it is not.
import { CloudOffIcon } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';

import { callAny, refusal, useCoreRead } from '@/components/mail';
import { call, useCoreState, useProjects, useTasks } from '@/core/store';
import { machineOf } from '@/lib/place';
import { pickFolder } from '@/shell/add-project';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/ui/alert-dialog';
import { show } from '@/shell/nav';
import { Columns, ColumnsRow } from '@/ui/ai/columns';
import { Button } from '@/ui/button';

import { freeProjectName, type LocalProject, projectRows, type SharedList, sharedWord, type TeamList, teamTitle } from './model';

// What changes a team's projects or how many changes wait to be sent.
const EVENTS = ['team.', 'project.', 'board.reset', 'task.', 'link.'];

// A teammate's new share sends this core no event, so an open list asks.
export const REREAD_MS = 15_000;

const sharedIn = (team: string) => callAny<SharedList>('team.projects', { team });

/** One team's projects, yours not shared yet included. */
export function TeamProjects({ team }: { team: TeamList }) {
  const { data, error, refresh } = useCoreRead(() => sharedIn(team.team), EVENTS, team.team);
  useEffect(() => {
    const timer = setInterval(() => document.visibilityState === 'visible' && refresh(), REREAD_MS);
    return () => clearInterval(timer);
  }, [refresh]);
  const mine = useProjects() as LocalProject[];
  const tasks = useTasks();
  const core = useCoreState();
  const [sharing, setSharing] = useState<LocalProject | null>(null);
  const [replacing, setReplacing] = useState<{ row: SharedList['projects'][number]; path: string; old: LocalProject } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const rows = useMemo(() => projectRows(data, mine), [data, mine]);
  if (!data) return error ? <Failed text={error} /> : null;

  const step = async (key: string, work: () => Promise<unknown>) => {
    setBusy(key);
    setFailed(null);
    try {
      await work();
    } catch (e) {
      setFailed(refusal(e));
    }
    setBusy(null);
    refresh();
  };
  const link = (row: SharedList['projects'][number], path: string, others: LocalProject[]) =>
    call('project.link', {
      machine: data.machine,
      project: row.project,
      team: team.team,
      path,
      name: freeProjectName(row.name ?? path.split(/[\\/]/).filter(Boolean).pop() ?? 'project', others),
    });
  const add = (row: SharedList['projects'][number]) =>
    step(row.project, async () => {
      const path = await pickFolder();
      if (!path) return;
      const old = mine.find((p) => p.path === path);
      // Another shared project's folder: its board is not one to throw away.
      if (old?.home) throw new Error(`That folder is already ${old.name}. Pick another.`);
      if (old) setReplacing({ row, path, old });
      else await link(row, path, mine);
    });
  const own = replacing ? tasks.filter((t) => t.project === replacing.old.id).length : 0;

  return (
    <div className="flex flex-col" data-team-projects={team.team}>
      <h3 className="text-muted-foreground flex h-8 items-center px-2 text-[11px] font-medium">Projects</h3>
      {data.unreachable && (
        <p className="text-state-waiting font-book flex items-center gap-1.5 px-2 pb-1 text-[12px]" role="status">
          <CloudOffIcon className="size-3 shrink-0" /> Can’t reach the team’s server. Changes are sent when it’s back.
        </p>
      )}
      <Columns role="list" template="minmax(0,1fr) auto auto">
        {rows.map((r) => (
          <ColumnsRow role="listitem" name="project" key={r.key} className="h-8 px-2 text-[13px]" data-project={r.name}>
            <span className="flex min-w-0 items-baseline gap-2">
              <span className="min-w-0 truncate font-medium">{r.name}</span>
              {r.kind === 'theirs' && r.shared.by && (
                <span className="text-muted-foreground font-book min-w-0 truncate text-[12px]">from {r.shared.by}</span>
              )}
            </span>
            <span data-col="status" className="text-muted-foreground font-book truncate text-[12px]">
              {r.kind === 'shared' && sharedWord(r.shared.waiting)}
              {r.kind === 'mine' && `Only on ${machineOf(core) ?? 'this Mac'}`}
            </span>
            <span data-col="action" className="flex">
              {r.kind === 'theirs' && (
                <Button size="xs" disabled={busy !== null} onClick={() => void add(r.shared)}>
                  {busy === r.shared.project ? 'Adding…' : 'Add'}
                </Button>
              )}
              {r.kind === 'mine' && (
                <Button
                  size="xs"
                  variant="outline"
                  disabled={busy !== null || !!data.unreachable}
                  onClick={() => setSharing(r.project)}
                >
                  {busy === r.project.id ? 'Sharing…' : 'Share'}
                </Button>
              )}
            </span>
          </ColumnsRow>
        ))}
      </Columns>
      {failed && <Failed text={failed} />}
      <ConfirmShare
        project={sharing}
        onClose={() => setSharing(null)}
        onShare={(p) => void step(p.id, () => call('project.share', { project: p.id, team: team.team }))}
      />
      <AlertDialog open={replacing !== null} onOpenChange={(open) => !open && setReplacing(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Use the team’s tasks for {replacing?.old.name}?</AlertDialogTitle>
            <AlertDialogDescription>
              {own > 0
                ? `This folder is already a project here. Its ${own === 1 ? 'task' : `${own} tasks`} will no longer show.`
                : 'This folder is already a project here, with no tasks.'}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              variant={own > 0 ? 'destructive' : 'default'}
              onClick={() => {
                if (!replacing) return;
                const { row, path, old } = replacing;
                void step(row.project, async () => {
                  await call('project.remove', { project: old.id });
                  await link(row, path, mine.filter((p) => p.id !== old.id));
                });
              }}
            >
              Use the team’s
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function Failed({ text }: { text: string }) {
  return (
    <p role="alert" className="text-state-failed font-book px-2 py-1 text-[12px]">
      {text}
    </p>
  );
}

function ConfirmShare({
  project,
  onClose,
  onShare,
}: {
  project: LocalProject | null;
  onClose: () => void;
  onShare: (p: LocalProject) => void;
}) {
  return (
    <AlertDialog open={project !== null} onOpenChange={(open) => !open && onClose()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Share {project?.name}?</AlertDialogTitle>
          <AlertDialogDescription>
            Everyone on the team can see and change its tasks and docs. You can’t unshare it.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction onClick={() => project && onShare(project)}>Share</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

/** Where a project's tasks are read: Share, for someone on a team whose
 *  project is not shared. For every project at once (`null`), the way to
 *  the Team page while none is. Nothing without a team, or once shared. */
export function ShareNudge({ project }: { project: string | null | undefined }) {
  const { data: teams, refresh } = useCoreRead(async () => (await call('team.members', {})).teams as TeamList[], [
    'team.',
    'project.',
  ]);
  const mine = useProjects() as LocalProject[];
  const found = mine.find((p) => p.id === project);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  // Two teams: which one is a choice for the Team page.
  const team = teams?.length === 1 ? teams[0] : null;
  if (teams?.length && project === null && mine.length && mine.every((p) => !p.home))
    return (
      <Button size="xs" variant="outline" onClick={() => show('team')}>
        Share with your team
      </Button>
    );
  if (!team || !found || found.home) return null;
  return (
    <>
      <Button size="xs" variant="outline" disabled={busy} title={failed ?? 'Only on this Mac'} onClick={() => setOpen(true)}>
        {busy ? 'Sharing…' : failed ? 'Not shared. Try again' : `Share with ${teamTitle(team, teams!).toLowerCase()}`}
      </Button>
      <ConfirmShare
        project={open ? found : null}
        onClose={() => setOpen(false)}
        onShare={(p) => {
          setBusy(true);
          setFailed(null);
          call('project.share', { project: p.id, team: team.team })
            .catch((e) => setFailed(refusal(e)))
            .finally(() => (setBusy(false), refresh()));
        }}
      />
    </>
  );
}
