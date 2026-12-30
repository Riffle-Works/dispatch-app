// What a message box can link to (`PromptBar`'s `onFindLinks`, `onPasteLinks`): every project,
// initiative, milestone and task, read from the store only while a search is
// open, so a board that changes draws no composer again.
import { useCallback } from 'react';

import { type Project, type Task, listNow } from '@/core/store';
import { taskLabel } from '@/lib/ids';
import { find, type Item, itemsOf, linkCopied } from '@/lib/links';
import type { PromptBarLink } from '@/ui/ai/link-box';

import { ItemGlyph } from './IdText';

let of: { tasks: readonly Task[]; projects: readonly Project[]; items: Item[] } | null = null;
function itemsNow(): Item[] {
  const tasks = listNow<Task>('tasks');
  const projects = listNow<Project>('projects');
  if (of?.tasks !== tasks || of.projects !== projects) of = { tasks, projects, items: itemsOf(tasks, projects) };
  return of.items;
}

const words = (i: Item) =>
  i.kind === 'repo' ? i.title : (taskLabel({ key: i.key, fields: { title: i.title, kind: i.kind } }) ?? i.title);

const row = (i: Item): PromptBarLink => ({
  href: i.href,
  words: words(i),
  title: i.title,
  icon: <ItemGlyph kind={i.kind} status={i.status} project={i.project} className={i.kind === 'repo' ? undefined : 'size-3.5'} />,
  code: i.kind === 'task' ? i.key : null,
  where: i.where,
});

const onPasteLinks = (text: string) => linkCopied(text, words, itemsNow);

/** Lets a `PromptBar` link; `here` is the project the chat is about, whose own come first. */
export function useLinking(here?: string | null) {
  const onFindLinks = useCallback((query: string) => find(itemsNow(), query, here ?? null).map(row), [here]);
  return { onFindLinks, onPasteLinks };
}
