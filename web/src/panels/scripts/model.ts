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

/** Which script it is: where it runs, where it came from, its name. JSON, so no field's text
 *  (a newline in a name, say) can pass for another field's. */
export const scriptId = (s: S) => JSON.stringify([s.cwd, s.source, s.name]);

/** The script and its command in full: a pin holds this, and matches only that exact command. */
export const scriptKey = (s: S) => JSON.stringify([s.cwd, s.source, s.name, s.command]);

/** Whether pin `p` is a pin of `s`, with any command. A pin saved before keys were JSON (the
 *  fields and a 32-bit hash of the command, joined by newlines) still counts, so it reads changed. */
function pinOf(p: string, s: S): boolean {
  let v: unknown;
  try {
    v = JSON.parse(p);
  } catch {
    const id = `${s.cwd}\n${s.source}\n${s.name}\n`;
    return p.startsWith(id) && /^[0-9a-f]{8}$/.test(p.slice(id.length));
  }
  return Array.isArray(v) && v.length === 4 && v[0] === s.cwd && v[1] === s.source && v[2] === s.name;
}

/** Whether `s` is pinned: `pinned` as pinned, `changed` when pinned with another command, else null. */
export function pinState(s: S, pins: readonly string[]): 'pinned' | 'changed' | null {
  if (pins.includes(scriptKey(s))) return 'pinned';
  return pins.some((p) => pinOf(p, s)) ? 'changed' : null;
}

/** `pins` with every pin of `s` (any command) replaced by `s` as it is now, or removed. */
export function setPin(pins: readonly string[], s: S, on: boolean): string[] {
  const rest = pins.filter((p) => !pinOf(p, s));
  return on ? [...rest, scriptKey(s)] : rest;
}

/** The script ⌘K asked to confirm (by `scriptId`), while its pin still reads changed. */
export const toConfirm = <Q extends S>(scripts: Q[], pins: readonly string[], id: unknown): Q | undefined =>
  scripts.find((s) => scriptId(s) === id && pinState(s, pins) === 'changed');

/** The live terminal running `s`: `terminal.run` with `command` runs `/bin/sh -c <command>` in its folder. */
export const runningIn = <Q extends T>(s: S, terminals: Q[]): Q | undefined =>
  terminals.find(
    (t) => t.state === 'live' && t.cwd === s.cwd && t.argv.length === 3 && t.argv[1] === '-c' && t.argv[2] === s.command
  );

/** The folder a workspace member's script runs in, relative to the project; '' at its root. */
export function memberOf(root: string, cwd: string): string {
  if (cwd === root) return '';
  const base = root.replace(/[\\/]+$/, '');
  return cwd.startsWith(base) && /[\\/]/.test(cwd.charAt(base.length)) ? cwd.slice(base.length + 1) : cwd;
}

/** Pinned first (changed ones too), then a group per source in `SOURCES` order; empty groups left out. */
export function groupScripts<Q extends S>(scripts: Q[], pins: readonly string[]): { id: string; title: string; items: Q[] }[] {
  const groups = [{ id: 'pinned', title: 'Pinned', items: scripts.filter((s) => pinState(s, pins) !== null) }];
  const known = new Set(SOURCES.map(([id]) => id));
  for (const [id, title] of SOURCES) groups.push({ id, title, items: scripts.filter((s) => s.source === id) });
  groups.push({ id: 'other', title: 'Other', items: scripts.filter((s) => !known.has(s.source)) });
  return groups.filter((g) => g.items.length > 0);
}
