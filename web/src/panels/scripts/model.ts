// What the Scripts list decides without React: a script's key, its group, and
// the terminal already running it.
type S = { name: string; command: string; cwd: string; source: string; file: string };
type T = { id: string; argv: string[]; cwd: string; state: string };

/** Each source's heading, in the order the groups show. */
export const SOURCES: [string, string][] = [
  ['package', 'package.json'],
  ['just', 'just'],
  ['make', 'make'],
  ['mise', 'mise'],
  ['moon', 'moon'],
  ['file', 'scripts/ and bin/'],
];

/** One script, the same across reads: where it runs, where it came from, its name. */
export const scriptKey = (s: S) => `${s.cwd}\n${s.source}\n${s.name}`;

/** The live terminal running `s`: `terminal.run` with `command` runs `/bin/sh -c <command>` in its folder. */
export const runningIn = <Q extends T>(s: S, terminals: Q[]): Q | undefined =>
  terminals.find(
    (t) => t.state === 'live' && t.cwd === s.cwd && t.argv.length === 3 && t.argv[1] === '-c' && t.argv[2] === s.command
  );

/** The folder a workspace member's script runs in, relative to the project; '' at its root. */
export function memberOf(root: string, cwd: string): string {
  if (cwd === root) return '';
  const base = root.endsWith('/') ? root : `${root}/`;
  return cwd.startsWith(base) ? cwd.slice(base.length) : cwd;
}

/** Pinned first, then a group per source in `SOURCES` order; empty groups left out. */
export function groupScripts<Q extends S>(scripts: Q[], pins: readonly string[]): { id: string; title: string; items: Q[] }[] {
  const pinned = new Set(pins);
  const groups = [{ id: 'pinned', title: 'Pinned', items: scripts.filter((s) => pinned.has(scriptKey(s))) }];
  const known = new Set(SOURCES.map(([id]) => id));
  for (const [id, title] of SOURCES) groups.push({ id, title, items: scripts.filter((s) => s.source === id) });
  groups.push({ id: 'other', title: 'Other', items: scripts.filter((s) => !known.has(s.source)) });
  return groups.filter((g) => g.items.length > 0);
}
