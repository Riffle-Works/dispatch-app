// Scripts: the commands a project offers (`project.scripts`: package.json,
// just, make, mise, moon, scripts/ and bin/), grouped by where they come from.
// A click runs one in a new Terminal tab named after it and shows it; a
// running one is shown instead of started again. Pins go first; a pin whose
// command changed since runs only from a confirm that shows the new command
// in full. `show('scripts', {project})` opens it on any project; with
// `confirm: scriptId(s)` (⌘K) it opens that confirm too.
import { PinIcon, PlayIcon } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';

import { Empty } from '@/components/Empty';
import { ProjectPick } from '@/components/ProjectPick';
import { StateDot } from '@/components/session-state';
import { useCoreState, useList, useProjects } from '@/core/store';
import { PanelHeader } from '@/shell/layout';
import { projectInView, show, usePanelArgs } from '@/shell/nav';
import { useFrame } from '@/shell/frame';
import { Button } from '@/ui/button';
import { GroupHeader } from '@/ui/ai/group-header';
import { IconButton } from '@/ui/ai/icon-button';
import { RowCell } from '@/ui/ai/columns';
import { ListRow } from '@/ui/ai/list-row';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/ui/tooltip';

import type { Terminal } from '../sessions/model';
import { ConfirmRun } from './ConfirmRun';
import { groupScripts, memberOf, pinState, runningIn, scriptId, toConfirm } from './model';
import { runScript, type Script, togglePin, useScriptPins, useScripts } from './run';

const SAVED = 'scripts.project';

function saved(): string | null {
  try {
    return localStorage.getItem(SAVED);
  } catch {
    return null;
  }
}

type Pin = 'pinned' | 'changed' | null;

function Row({
  s,
  root,
  terminals,
  pin,
  members,
  confirm,
}: {
  s: Script;
  root: string;
  terminals: Terminal[];
  pin: Pin;
  /** Whether any script here is a workspace member's: else there is no column for it. */
  members: boolean;
  confirm: (s: Script) => void;
}) {
  const running = runningIn(s, terminals);
  const member = memberOf(root, s.cwd);
  // A pin whose command changed runs only from the confirm its new command opens.
  const unseen = pin === 'changed' && !running;
  const pinned = pin !== null;
  return (
    <ListRow
      role={unseen ? 'listitem' : 'button'}
      className="h-8 px-2"
      data-script={s.name}
      onClick={unseen ? undefined : () => void runScript(s, terminals)}
      leading={running ? <StateDot state="working" className="size-2" /> : <PlayIcon />}
      title={
        <span className="flex min-w-0 items-center gap-2">
          <span className="shrink-0">{s.name}</span>
          {unseen ? (
            <>
              <span className="text-(--amber) font-book shrink-0 text-[12px]">changed</span>
              <Button
                size="xs"
                variant="outline"
                className="min-w-0 font-mono text-[11px]"
                aria-label={`Run ${s.command}`}
                onClick={() => confirm(s)}
              >
                <PlayIcon />
                <span className="truncate">{s.command}</span>
              </Button>
            </>
          ) : (
            s.body && (
              <span className="text-muted-foreground font-book min-w-0 truncate font-mono text-[11px]">{s.body}</span>
            )
          )}
        </span>
      }
      trailing={
        <span className="font-book flex items-center gap-2 text-[12px]">
          {running && (
            <RowCell col="running" className="text-state-landing w-12">
              running
            </RowCell>
          )}
          {members && (
            <RowCell col="member" className="text-muted-foreground w-24 font-mono text-[11px] @3xl:w-40" title={member ?? undefined}>
              {member}
            </RowCell>
          )}
          <Tooltip>
            <TooltipTrigger
              render={
                <IconButton
                  label={pinned ? 'Unpin' : 'Pin'}
                  active={pinned}
                  aria-pressed={pinned}
                  className={pinned ? undefined : 'text-(--text-ghost)'}
                  onClick={(e) => {
                    e.stopPropagation();
                    togglePin(s);
                  }}
                  onKeyDown={(e) => e.stopPropagation()}
                >
                  <PinIcon className={pinned ? 'fill-current' : undefined} />
                </IconButton>
              }
            />
            <TooltipContent>{pinned ? 'Unpin' : 'Pin'}</TooltipContent>
          </Tooltip>
        </span>
      }
    />
  );
}

export default function ScriptsPanel() {
  const frame = useFrame();
  const core = useCoreState();
  const projects = useProjects();
  const terminals = useList<Terminal>('terminals');
  const pins = useScriptPins();
  const args = usePanelArgs<{ project?: string; confirm?: string }>('scripts');
  const [confirming, setConfirming] = useState<Script | null>(null);
  const withFolder = useMemo(() => projects.filter((p) => p.path), [projects]);
  const [chosen, setChosen] = useState<string | null>(() => args.project ?? projectInView() ?? saved());
  useEffect(() => {
    if (args.project !== undefined) setChosen(args.project);
  }, [args]);
  const project = withFolder.find((p) => p.id === chosen || p.name === chosen) ?? withFolder[0];
  const read = useScripts(core.state === 'connected' ? project?.id : null);
  const groups = useMemo(
    () => (read && 'scripts' in read ? groupScripts(read.scripts, pins) : null),
    [read, pins]
  );

  const root = read && 'path' in read ? read.path : '';
  const members = groups?.some((g) => g.items.some((s) => memberOf(root, s.cwd))) ?? false;

  // ⌘K's confirm, once per `show`, as soon as the script is read.
  const asked = useRef<object | null>(null);
  useEffect(() => {
    if (args.confirm === undefined || asked.current === args || !read || !('scripts' in read)) return;
    // Wait for the scripts of the project ⌘K named, not the one shown before.
    if (!read.scripts.some((s) => scriptId(s) === args.confirm)) return;
    asked.current = args;
    const s = toConfirm(read.scripts, pins, args.confirm);
    if (s && !runningIn(s, terminals)) setConfirming(s);
  }, [args, read, pins, terminals]);

  // Through `show`, so the project is the one in view (⌘K's scripts, a new terminal).
  const pick = (id: string) => {
    show('scripts', { project: id });
    try {
      localStorage.setItem(SAVED, id);
    } catch {
      // Kept for this window only.
    }
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <PanelHeader inset={frame.sidebarHidden} title="Scripts">
        {project && (
          <ProjectPick projects={withFolder} value={project.id} onChange={(v) => v && pick(v)} />
        )}
        <div data-tauri-drag-region className="h-full flex-1" />
      </PanelHeader>
      {core.state !== 'connected' ? (
        <Empty className="m-auto">Waiting for the core…</Empty>
      ) : !project ? (
        <Empty className="m-auto">No projects with a folder.</Empty>
      ) : read && 'error' in read ? (
        <Empty className="m-auto">Scripts could not be read: {read.error}</Empty>
      ) : groups === null ? null : groups.length === 0 ? (
        <Empty className="m-auto">No scripts.</Empty>
      ) : (
        <div aria-label="Scripts" className="@container min-h-0 flex-1 overflow-y-auto px-1.5 pb-2">
          {groups.map((g) => (
            <div key={g.id} className="mb-2 flex flex-col">
              <GroupHeader name={g.title} count={g.items.length} />
              {g.items.map((s) => (
                <Row
                  key={scriptId(s)}
                  s={s}
                  root={root}
                  terminals={terminals}
                  pin={pinState(s, pins)}
                  members={members}
                  confirm={setConfirming}
                />
              ))}
            </div>
          ))}
        </div>
      )}
      <ConfirmRun s={confirming} terminals={terminals} onClose={() => setConfirming(null)} />
    </div>
  );
}
