// What Settings › Slack says and decides, as values, so `node --test` runs it.
import type { CoreMethods } from '@/core/methods.gen';

export type Status = CoreMethods['slack.status']['result'];
export type Channel = CoreMethods['slack.channels']['result']['channels'][number];

/** The page is shown when the person turned it on (`"slack": true` in
 *  settings.json) or a workspace is connected already. Not for everyone yet:
 *  Slack's API terms ask for a Marketplace listing or a partner agreement
 *  before a paid product offers its customers a Slack connection. */
export const offered = (settings: Record<string, unknown>, connected: boolean) =>
  settings.slack === true || connected;

/** How the connection stands, in plain words; `bad` when it needs a look. */
export function standing(s: Status): { say: string; bad: boolean } {
  if (s.problem) return { say: `${capital(s.problem)}.`, bad: true };
  const state = s.state ?? 'connecting';
  if (state === 'connected') return { say: 'Connected.', bad: false };
  if (state === 'connecting') return { say: 'Connecting…', bad: false };
  const [how, ...rest] = state.split(': ');
  const reason = rest.join(': ');
  if (how === 'stopped') return { say: `${capital(reason)}. Connect again with new tokens.`, bad: true };
  return { say: reason ? `Reconnecting. ${capital(reason)}.` : 'Reconnecting…', bad: false };
}

const capital = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);

/** `#bugs and #checkout`, by Slack's names where it gave them. */
export function watched(s: Pick<Status, 'channels' | 'names'>): string {
  const all = s.channels.map((id) => {
    const name = s.names.find((c) => c.id === id)?.name;
    return name ? `#${name}` : id;
  });
  if (all.length < 2) return all[0] ?? '';
  return `${all.slice(0, -1).join(', ')} and ${all[all.length - 1]}`;
}

/** The first token that is not the kind its field takes, in words. */
export function wrongToken(app: string, bot: string): string | null {
  if (app.trim() && !app.trim().startsWith('xapp-')) return 'The app token starts with xapp-.';
  if (bot.trim() && !bot.trim().startsWith('xoxb-')) return 'The bot token starts with xoxb-.';
  return null;
}

export const toggled = (ids: string[], id: string) =>
  ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id];

/** The latest reply that did not get there, or null. */
export const unsaid = (s: Status) => s.replied.find((r) => r.state !== 'sent' && r.error) ?? null;
