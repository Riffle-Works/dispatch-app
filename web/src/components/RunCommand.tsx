// Play, in the header of a shell block: the folder it runs in, and how its
// last run stands. It runs in the terminal panel, exactly as the block shows.
import { ChevronDownIcon, HouseIcon, PlayIcon } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';

import { useLinked } from '@/components/IdText';
import { ProjectMark } from '@/components/project-color';
import { useCoreState, useProjects, useRuns } from '@/core/store';
import { folderFor, projectNamed } from '@/lib/commands';
import { folderName } from '@/lib/names';
import type { RunState } from '@/panels/terminal/commands';
import { projectAt } from '@/panels/terminal/model';
import { openTerminal, useCommand } from '@/panels/terminal/open';
import { useProjectInView } from '@/shell/nav';
import { Button } from '@/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/ui/dropdown-menu';
import { Spinner } from '@/ui/spinner';

import type { RunFrom } from './run-context';

const says = (s: RunState) =>
  s.kind === 'running'
    ? 'Running'
    : s.kind === 'done'
      ? 'Done'
      : s.kind === 'stopped'
        ? 'Stopped'
        : s.code === undefined
          ? 'Failed'
          : `Failed, exit ${s.code}`;

const TONE = { running: '', done: 'text-green', failed: 'text-state-failed', stopped: 'text-muted-foreground' };

type Folder = { cwd: string | null; project?: string; name: string };
const HOME: Folder = { cwd: null, name: 'Home' };

export function RunCommand({ command, from, line }: { command: string; from: RunFrom; line: number }) {
  const block = `${from.message}/${line}`;
  const { state, last, press } = useCommand(block);
  const connected = useCoreState().state === 'connected';
  const projects = useProjects();
  const runs = useRuns();
  const linked = useLinked(from.text);
  const inView = useProjectInView();
  const [picked, setPicked] = useState<Folder | null>(null);

  const folderOf = (p: (typeof projects)[number]): Folder => ({
    cwd: p.path || null,
    project: p.id,
    name: p.name || 'Unnamed project',
  });
  // Run again in the folder it ran in; else the project the message is about, else the one in view.
  const again = last && projectAt(projects, last.cwd);
  const about = folderFor(projects, [from.scope, projectNamed(linked, runs), inView]);
  const folder: Folder =
    picked ??
    (last
      ? again
        ? folderOf(again)
        : { cwd: last.cwd, name: folderName(last.cwd) || last.cwd }
      : about
        ? folderOf(about)
        : HOME);

  const run = () =>
    void press(block, { command, cwd: folder.cwd, conversation: from.conversation }).catch((e: unknown) =>
      toast.error('Command did not start', { description: String((e as { message?: string })?.message ?? e) })
    );
  const running = state?.kind === 'running';

  return (
    <>
      <span role="status" className="flex items-center gap-1.5">
        {state && (
          <Button
            variant="ghost"
            size="xs"
            className={TONE[state.kind]}
            onClick={() => (running || !last ? run() : openTerminal(last.terminal))}
          >
            {running && <Spinner role={undefined} aria-label={undefined} aria-hidden />}
            {says(state)}
          </Button>
        )}
        {running && last?.watched && (
          <span className="text-muted-foreground font-book text-[11px]">Overseer watching</span>
        )}
      </span>
      {!running && (
        <>
          <DropdownMenu>
            <DropdownMenuTrigger
              render={<Button variant="ghost" size="xs" className="max-w-40" aria-label={`Folder: ${folder.name}`} />}
            >
              {folder.project ? <ProjectMark id={folder.project} /> : <HouseIcon aria-hidden />}
              <span className="truncate">{folder.name}</span>
              <ChevronDownIcon aria-hidden />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="min-w-44">
              {projects
                .filter((p) => p.path)
                .map((p) => (
                  <DropdownMenuItem key={p.id} onClick={() => setPicked(folderOf(p))}>
                    <ProjectMark id={p.id} className="mx-[3px]" />
                    {p.name || 'Unnamed project'}
                  </DropdownMenuItem>
                ))}
              {projects.some((p) => p.path) && <DropdownMenuSeparator />}
              <DropdownMenuItem onClick={() => setPicked(HOME)}>
                <HouseIcon /> Home
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <Button variant="ghost" size="xs" aria-label="Run command" disabled={!connected} onClick={run}>
            <PlayIcon aria-hidden />
            Run
          </Button>
        </>
      )}
    </>
  );
}
