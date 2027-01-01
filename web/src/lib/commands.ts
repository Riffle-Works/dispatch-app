// Which code blocks in a message are commands a person can run, what exactly
// runs, and in which project's folder. Pure, so node --test covers it.

const SHELLS = new Set(['sh', 'bash', 'zsh', 'shell']);

/** Characters that make a command other than it looks: controls (a bare
 *  carriage return too), zero-width ones, and those that reorder text. */
const HIDDEN = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u00ad\u061c\u180e\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff]|[\u{e0000}-\u{e007f}]/u;

/** Whether `line`, a command so far, goes on in the next line: it ends in a
 *  lone backslash. */
const goesOn = (line: string) => /(?:^|[^\\])(?:\\\\)*\\$/.test(line);

/** Whether every quote in `s` is closed, and no here-document is opened. */
function whole(s: string): boolean {
  let quote = '';
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === '\\' && quote !== "'") i++;
    else if (quote) {
      if (c === quote) quote = '';
    } else if (c === "'" || c === '"' || c === '`') quote = c;
    else if (c === '<' && s[i + 1] === '<' && s[i + 2] !== '<') return false;
  }
  return quote === '';
}

/** The commands of a terminal session as printed: the lines after a `$` or
 *  `%` prompt, with their `>` continuations, and none of the output. Null
 *  where that is not plain. */
function typed(source: string): string | null {
  const lines = source.split('\n');
  const prompt = lines.map((l) => /^([$%]) /.exec(l)?.[1]).find(Boolean);
  if (!prompt) return null;
  // Output before the first prompt, or a prompt of another kind, is no plain session.
  if (!lines.find((l) => l.trim() !== '')?.startsWith(`${prompt} `)) return null;
  const out: string[] = [];
  let open = false;
  for (const line of lines) {
    let said: string;
    if (open) {
      // Without its `>`, this may be output.
      if (!/^>(?: |$)/.test(line)) return null;
      said = line.slice(2);
    } else if (line.startsWith(`${prompt} `)) said = line.slice(2);
    else if (/^[$%#] /.test(line)) return null;
    else continue;
    out.push(said);
    open = goesOn(said);
    // In a comment a backslash continues nothing, and what follows is output:
    // with any `#`, it is not plain which.
    if (open && said.includes('#')) return null;
  }
  const command = out.join('\n');
  return open || !whole(command) ? null : command;
}

/** What pressing play on a block runs, or null where it has no play button. */
export function runnable(language: string | undefined, source: string): string | null {
  const lang = language?.toLowerCase();
  if (source.trim() === '' || HIDDEN.test(source)) return null;
  if (lang === 'console') return typed(source);
  if (!lang || !SHELLS.has(lang)) return null;
  // Written with its prompt, it would not run as shown.
  return /^\s*[$%] /.test(source) ? null : source;
}

type P = { id: string; path?: string };

/** The one project a message names, by the `dispatch:` links in it; null when
 *  it names none, or several. */
export function projectNamed(linked: string, runs: { id: string; project: string }[]): string | null {
  const found = new Set<string>();
  for (const [, kind, id] of linked.matchAll(/dispatch:(task|project|run)\/([^)\s/"]+)/g)) {
    const project = kind === 'run' ? runs.find((r) => r.id === id)?.project : id;
    if (project) found.add(project);
  }
  return found.size === 1 ? [...found][0] : null;
}

/** The project a command runs in: the first of `prefer` (ids, best first)
 *  that has a folder here. Undefined is the home folder. */
export function folderFor<Q extends P>(projects: Q[], prefer: (string | null | undefined)[]): Q | undefined {
  for (const id of prefer) {
    const p = id ? projects.find((x) => x.id === id && x.path) : undefined;
    if (p) return p;
  }
  return undefined;
}
