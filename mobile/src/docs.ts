import type { DocMeta } from './core';
import type { Tone } from './theme';

// Reading Docs on the phone: a doc's state as a chip, the newest first, and
// its text without a heading that only repeats the title. No React here;
// app/docs.tsx and app/doc/[ref].tsx draw it.

/** A doc with the name of the project it is in. */
export type DocRow = DocMeta & { projectName: string };

/** A doc's state as a chip: a conflict is red, changes nobody reviewed wait
 *  on you in amber, otherwise its status. */
export function docChip(
  doc: Pick<DocMeta, 'conflicted' | 'unreviewed' | 'status'>
): { label: string; tone: Tone } {
  if (doc.conflicted) return { label: 'Conflict', tone: 'red' };
  if (doc.unreviewed) return { label: 'Unreviewed', tone: 'amber' };
  switch (doc.status) {
    case 'accepted':
      return { label: 'Accepted', tone: 'green' };
    case 'archived':
      return { label: 'Archived', tone: 'gray' };
    case 'draft':
      return { label: 'Draft', tone: 'gray' };
  }
}

/** The most recently changed doc first. */
export const byUpdated = (
  a: Pick<DocMeta, 'updatedMs'>,
  b: Pick<DocMeta, 'updatedMs'>
): number => b.updatedMs - a.updatedMs;

/** A doc's text without its first heading when that heading is the title,
 *  since the screen's header already shows it. */
export function withoutTitle(text: string, title: string): string {
  const match = /^\s*#{1,6}\s+(.*?)\s*#*\s*(?:\r?\n|$)/.exec(text);
  if (match === null) return text;
  const same =
    (match[1] ?? '').trim().toLowerCase() === title.trim().toLowerCase();
  return same ? text.slice(match[0].length).replace(/^\s*\n/, '') : text;
}
