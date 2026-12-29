// Where Dispatch runs, kept pure so `node --test` covers it: this Mac, or a
// server of the person's own that goes on with the Mac closed. Which machines
// can be that server, which projects can move to it, and the words for all of
// it. The calls are `core/place.ts`, the page is Settings › Always on.

/** The core's state, the parts these words need (`CoreState`). */
export type CoreLike = { state: string; machine?: string | null; version?: string; session?: string; error?: string };

/** The parts of `machine.list`'s rows this page reads. */
export type Machine = {
  name: string;
  command: string[];
  server?: string | null;
  cloud?: string | null;
  status: { state: string; error?: string | null };
};

export type HereProject = {
  id: string;
  name: string;
  path: string;
  /** The machine its home is on, by the name this Mac has for it. */
  home?: { machine: string; project: string } | null;
};

/** The machine Dispatch runs on, or null for this Mac. */
export const machineOf = (core: CoreLike): string | null =>
  (core.state === 'connected' || core.state === 'down') && core.machine ? core.machine : null;

/** The sidebar's words for a core that answers or not, and the longer line
 *  under it. Null while neither is known. */
export function coreWords(core: CoreLike): { label: string; about: string } | null {
  const on = machineOf(core);
  if (core.state === 'connected')
    return on
      ? { label: `On ${on}`, about: `Dispatch runs on ${on}, core ${core.version}. Agents go on with this Mac closed.` }
      : { label: `Core ${core.version}`, about: `Core ${core.version} · session ${core.session}` };
  if (core.state === 'down')
    return on
      ? { label: `Can’t reach ${on}`, about: `Agents there keep running. Trying again: ${core.error}` }
      : { label: 'Core down', about: `Core down: ${core.error}` };
  return null;
}

/** The machines that can run Dispatch: ones with a whole core of their own,
 *  so never a server that only keeps a team's sealed work. */
export const hosts = (machines: Machine[]): Machine[] =>
  machines.filter((m) => !m.server).sort((a, b) => a.name.localeCompare(b.name));

/** The SSH host a machine was set up on, from its command: what stands after
 *  `--`. Null for any other kind. */
export function sshHost(m: Machine): string | null {
  if (m.cloud !== 'ssh') return null;
  const at = m.command.indexOf('--');
  return at < 0 ? null : (m.command[at + 1] ?? null);
}

export type Spot = { project: HereProject; at: 'here' } | { project: HereProject; at: 'machine'; machine: Machine };

/** Where each of this Mac's projects is at home: here, or on one of
 *  `machines`. A team's project is at home on the team's server and does not
 *  move, so it is left out. */
export function spots(projects: HereProject[], machines: Machine[]): Spot[] {
  const at = new Map(hosts(machines).map((m) => [m.name, m]));
  return projects
    .flatMap((project): Spot[] => {
      if (!project.home) return [{ project, at: 'here' }];
      const machine = at.get(project.home.machine);
      return machine ? [{ project, at: 'machine', machine }] : [];
    })
    .sort((a, b) => a.project.name.localeCompare(b.project.name));
}

/** What setting a server up still leaves to the person: `cloud.add`'s notes
 *  without the command line's next step, which this page's buttons are. */
export const leftToDo = (notes: string[] | undefined): string[] =>
  (notes ?? []).filter((n) => !/^Next:/.test(n)).map((n) => n.replace(/`/g, ''));

/** Whether version `there` is older than `here` (`1.0.36`); false when either
 *  is not a version. */
export function older(there: string, here: string): boolean {
  const parse = (v: string) => /^v?(\d+)\.(\d+)\.(\d+)$/.exec(v.trim())?.slice(1).map(Number);
  const [t, h] = [parse(there), parse(here)];
  if (!t || !h) return false;
  for (let i = 0; i < 3; i++) if (t[i] !== h[i]) return t[i] < h[i];
  return false;
}

/** The folder name for a git address: its last part, without `.git`. Null
 *  when it is no address `git clone` could take from another machine. */
export function repoName(address: string): string | null {
  const a = address.trim();
  if (!a || a.startsWith('-') || /\s/.test(a)) return null;
  if (!/^(https?|ssh):\/\/[^/]+\/.+/.test(a) && !/^[^/:@]+@[^/:]+:.+/.test(a)) return null;
  const name = a.replace(/\/+$/, '').split(/[/:]/).pop()?.replace(/\.git$/, '') ?? '';
  return name && !/^[.-]/.test(name) && !name.includes('..') ? name : null;
}
