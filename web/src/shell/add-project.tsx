// Adding a project, wherever you are: pick its folder in the system's panel
// (or give its git address, when Dispatch runs on a server) and land on its
// tasks. The sidebar's +, the palette, Settings and the empty pages all call
// this.
import { invoke } from '@tauri-apps/api/core';
import { toast } from 'sonner';

import { call, coreNow, type Project } from '@/core/store';
import { machineOf } from '@/lib/place';
import { failureText } from '@/views/issue/run-action';
import { show } from '@/shell/nav';
import { askRepo } from '@/shell/repo-address';
import { Button } from '@/ui/button';

/** Adds `path`. A folder already here answers its project; a name another
 *  folder has gets its parent's in front (`work-app`). */
export async function addFolder(path: string): Promise<Project & { fresh: boolean }> {
  const { projects } = await call('project.list', {});
  const real = path.length > 1 ? path.replace(/(?<!:)[\\/]+$/, '') : path;
  const here = projects.find((p) => p.path === real);
  if (here) return { ...here, fresh: false };
  const [name = '', parent = ''] = real.split(/[\\/]/).reverse();
  const taken = projects.some((p) => p.name === name) && parent;
  const r = await call('project.add', taken ? { path: real, name: `${parent}-${name}` } : { path: real });
  return { id: r.id, name: r.name, path: r.path, fresh: true };
}

/** A folder on the machine Dispatch runs on: picked here, or cloned there
 *  from its git address. Null when the person closed the picker. */
export function pickFolder(): Promise<string | null> {
  const on = machineOf(coreNow());
  return on ? askRepo(on) : invoke<string | null>('pick_folder');
}

/** Asks for a folder and adds it. Null when the person closed the picker. */
export async function addProject() {
  const folder = await pickFolder();
  return folder ? addFolder(folder) : null;
}

/** The same, ending on the project's tasks. */
export async function addAndOpen() {
  try {
    const p = await addProject();
    if (!p) return;
    show('issues', { project: p.id });
    toast(p.fresh ? `${p.name} is added` : `${p.name} is already here`);
  } catch (e) {
    toast.error(failureText(e));
  }
}

/** For a page with nothing to show until there is a project. */
export function NoProjects() {
  return (
    <div className="m-auto flex flex-col items-center gap-2">
      <span className="text-muted-foreground font-book text-[13px]">No projects</span>
      <Button size="sm" onClick={() => void addAndOpen()}>
        Add a project
      </Button>
    </div>
  );
}
