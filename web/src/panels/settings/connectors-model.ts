// Settings › Connectors' words and bookkeeping, kept apart from React so
// `node --test` reads them (connectors.test.mjs).
import type { CoreMethods } from '@/core/methods.gen';

export type Connector = CoreMethods['connector.list']['result']['connectors'][number];
export type Source = Connector['source'];
export type Who = Connector['gets'][number];

const WHERE: Record<Source, string> = {
  user: 'Claude Code',
  local: 'Claude Code, this folder',
  project: 'Project',
  plugin: 'Plugin',
  codex: 'Codex',
  account: 'claude.ai',
};

/** Where a server is defined, in words: a plugin's name without its
 *  marketplace (`linear@claude-plugins-official` reads `Plugin: linear`). */
export function where(c: Pick<Connector, 'source' | 'definedIn'>): string {
  if (c.source === 'plugin' && c.definedIn) return `${WHERE.plugin}: ${c.definedIn.split('@')[0]}`;
  return WHERE[c.source] ?? c.source;
}

/** The line under a server's name: where it is, then the core's note. */
export function about(c: Pick<Connector, 'source' | 'definedIn' | 'note'>): string {
  return c.note ? `${where(c)}. ${c.note}` : where(c);
}

/** Whether `who` (the project's runs or its Overseer) gets the server. */
export function gets(c: Pick<Connector, 'gets'>, who: Who): boolean {
  return c.gets.includes(who);
}

/** The server with `who` turned on or off, shown before `connector.set` answers. */
export function turned<C extends Pick<Connector, 'gets'>>(c: C, who: Who, on: boolean): C {
  const rest = c.gets.filter((w) => w !== who);
  return { ...c, gets: on ? [...rest, who] : rest };
}

/** The list with one server replaced by what `connector.set` returned. */
export function replace(list: Connector[], next: Connector): Connector[] {
  return list.map((c) => (c.name === next.name ? next : c));
}

/** The project to show: the one picked before if it is still there, else the first. */
export function pick(ids: string[], saved: string | null): string | null {
  if (saved && ids.includes(saved)) return saved;
  return ids[0] ?? null;
}
