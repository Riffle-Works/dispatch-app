// Where a project's docs live, and what a folder doc's state reads as. Pure, so
// `node --test` can run it (source-model.test.mjs).

/** `doc.source.get`'s answer, the fields the panel reads. */
export type Source = {
  project: string;
  kind: 'core' | 'folder';
  from?: string | null;
  folder?: string | null;
  path?: string | null;
  docs: number;
  skipped: Array<{ path: string; why: string }>;
};

export type Place = { id: string; name?: string | null; path?: string | null };

/** The three answers to "Where docs live". */
export type Choice = 'here' | 'other' | 'core';

/** The author the core gives a revision it read from a file changed on disk. */
export const OUTSIDE = 'repo';

/** The project a `from` names: by id, name or path, as the core takes it. */
export function placeOf<P extends Place>(from: string | null | undefined, places: P[]): P | undefined {
  if (!from) return undefined;
  return places.find((p) => p.id === from || p.name === from || p.path === from);
}

/** Which answer the source is, seen from `self`. */
export function choiceOf(source: Source | null | undefined, self: string, places: Place[]): Choice {
  if (!source || source.kind === 'core') return 'core';
  const from = placeOf(source.from, places);
  return !source.from || from?.id === self ? 'here' : 'other';
}

/** `docs/`, with exactly one slash at the end. */
export function folderName(folder: string | null | undefined): string {
  const f = (folder ?? '').trim().replace(/\/+$/, '');
  return f ? `${f}/` : '';
}

/** The header's words: `docs/`, `docs/ in Handbook`, or `Dispatch`. */
export function sourceLabel(source: Source | null | undefined, self: string, places: Place[]): string {
  const choice = choiceOf(source, self, places);
  if (choice === 'core' || !source) return 'Dispatch';
  const folder = folderName(source.folder);
  if (choice === 'here') return folder;
  const from = placeOf(source.from, places);
  return `${folder} in ${from?.name || source.from}`;
}

/** A folder the core takes: relative, inside the repo, no `.` or `..` parts. */
export function folderProblem(folder: string): string | null {
  const f = folder.trim();
  if (!f) return 'Name a folder.';
  if (f.startsWith('/') || f.startsWith('~') || /^[A-Za-z]:[\\/]/.test(f))
    return 'Relative to the repo, like docs.';
  if (f.split(/[\\/]+/).some((p) => p === '.' || p === '..')) return 'No . or .. in the folder.';
  return null;
}

type DocState = {
  unreviewed: boolean;
  updatedBy: string;
  file?: { path: string; uncommitted?: boolean | null } | null;
};

/** What a doc's row and page say about it, most pressing first. */
export function docFlags(doc: DocState) {
  return {
    /** A file edited on disk that no person has read here yet. */
    outside: doc.unreviewed && doc.updatedBy === OUTSIDE,
    /** Agent text no person has read yet. */
    unreviewed: doc.unreviewed && doc.updatedBy !== OUTSIDE,
    /** Git sees the file changed or new. False when git could not say. */
    uncommitted: doc.file?.uncommitted === true,
  };
}

/** Team docs in the core that a move would copy: not archived. */
export function movable<D extends { project: string; scope: string; status: string; file?: unknown }>(
  docs: D[],
  project: string
): number {
  return docs.filter((d) => d.project === project && d.scope === 'team' && d.status !== 'archived' && !d.file)
    .length;
}

/**
 * Who last wrote a doc, as its info line says it: a person or agent by name, a
 * run by its task's name (linked to the run), and nothing for a run whose task
 * the app does not hold. Never an id.
 */
export function docAuthor(
  by: string | null | undefined,
  taskOfRun: (run: string) => string | null
): { name: string; run?: string } | null {
  if (!by) return null;
  const run = /^run:(.+)$/.exec(by)?.[1];
  if (run) {
    const name = taskOfRun(run);
    return name ? { name, run } : null;
  }
  const name = by.replace(/^(human|agent):/, '');
  return name ? { name } : null;
}
