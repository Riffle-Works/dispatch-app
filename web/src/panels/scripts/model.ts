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

/** Which script it is: where it runs, where it came from, its name. */
export const scriptId = (s: S) => `${s.cwd}\n${s.source}\n${s.name}`;

/** FNV-1a of the command line, so a pin holds what it ran without keeping it in full. */
export function commandHash(command: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < command.length; i++) h = Math.imul(h ^ command.charCodeAt(i), 0x01000193);
  return (h >>> 0).toString(16).padStart(8, '0');
}

/** The script and the command it runs: a pin holds this, so a changed command no longer matches. */
export const scriptKey = (s: S) => `${scriptId(s)}\n${commandHash(s.command)}`;

/** Whether `s` is pinned: `pinned` as pinned, `changed` when pinned with another command, else null. */
export function pinState(s: S, pins: readonly string[]): 'pinned' | 'changed' | null {
  const key = scriptKey(s);
  if (pins.includes(key)) return 'pinned';
  const id = `${scriptId(s)}\n`;
  return pins.some((p) => p.startsWith(id)) ? 'changed' : null;
}

/** `pins` with every pin of `s` (any command) replaced by `s` as it is now, or removed. */
export function setPin(pins: readonly string[], s: S, on: boolean): string[] {
  const id = `${scriptId(s)}\n`;
  const rest = pins.filter((p) => !p.startsWith(id));
  return on ? [...rest, scriptKey(s)] : rest;
}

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

/** Pinned first (changed ones too), then a group per source in `SOURCES` order; empty groups left out. */
export function groupScripts<Q extends S>(scripts: Q[], pins: readonly string[]): { id: string; title: string; items: Q[] }[] {
  const groups = [{ id: 'pinned', title: 'Pinned', items: scripts.filter((s) => pinState(s, pins) !== null) }];
  const known = new Set(SOURCES.map(([id]) => id));
  for (const [id, title] of SOURCES) groups.push({ id, title, items: scripts.filter((s) => s.source === id) });
  groups.push({ id: 'other', title: 'Other', items: scripts.filter((s) => !known.has(s.source)) });
  return groups.filter((g) => g.items.length > 0);
}
