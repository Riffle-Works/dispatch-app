// Mail, for the panels that show it (Threads, Team): the inbox read once and
// again whenever the core says mail moved, the team list, what you sent that
// a teammate's core refused, and the words for who sent what. The GPUI mods'
// `TeamMail`, `teamOf`, `plain` and `refusal` (defaults/lib/ui.js), as hooks.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { actorName } from '@/lib/names';
import { call, type CoreState, useCoreEvent, useCoreState } from '@/core/store';
import type { CoreMethods } from '@/core/methods.gen';

export type Message = CoreMethods['message.thread']['result']['messages'][number] & {
  /** A teammate's name, from the team's signed list (the core adds it). */
  who?: string | null;
};
export type Delivery = Omit<CoreMethods['message.inbox']['result']['items'][number]['delivery'], 'state'> & {
  state: 'held' | 'notified' | 'read' | 'answered' | 'failed';
  reason?: string | null;
};
export type InboxItem = { delivery: Delivery; message: Message };

export type Presence = { state: string; sinceMs?: number | null };
export type Device = { id: string; name?: string | null; me?: boolean; presence?: Presence | null };
/** `unreachable`: its server did not answer, so nobody's presence is known. */
export type Team = { team?: string; name?: string; devices?: Device[]; unreachable?: boolean };

/** A core method the vendored schema does not list yet (`team.members`,
 * `message.markRead`, the inbox's `failed` state). */
export function callAny<T = unknown>(method: string, params: Record<string, unknown>): Promise<T> {
  return (call as unknown as (m: string, p: unknown) => Promise<T>)(method, params);
}

/** The events after which mail may have moved. */
export const MAIL_EVENTS = ['message.', 'delivery.', 'mail.'];

const connected = (c: CoreState) => c.state === 'connected';

/**
 * Reads `fn` once the core is up and again on `events`, keeping the last
 * answer while it reads (never a spinner). Answers that arrive out of order
 * are dropped. `key` re-reads when it changes.
 */
export function useCoreRead<T>(fn: () => Promise<T>, events: string[], key = '') {
  const core = useCoreState();
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const fnRef = useRef(fn);
  fnRef.current = fn;
  const seq = useRef(0);
  const read = useCallback(() => {
    const n = ++seq.current;
    fnRef
      .current()
      .then((d) => n === seq.current && (setData(d), setError(null)))
      .catch((e: unknown) => n === seq.current && setError(refusal(e)));
  }, []);
  const up = connected(core);
  useEffect(() => {
    if (up) read();
  }, [up, key, read]);
  useCoreEvent(events, () => up && read());
  return { data, error, refresh: read };
}

/** Your inbox, every state (replying or marking read keeps a thread here). */
export function useInbox(limit = 200) {
  const { data, error, refresh } = useCoreRead(
    () =>
      callAny<{ recipient: string; items: InboxItem[] }>('message.inbox', {
        limit,
        markRead: false,
        state: ['held', 'notified', 'read', 'answered'],
      }),
    MAIL_EVENTS
  );
  return { items: data?.items ?? null, me: data?.recipient ?? null, error, refresh };
}

/** Who is on each of your teams, with presence; `missing` says why not. */
export function useTeam() {
  const { data, error } = useCoreRead(
    () => callAny<{ teams?: Team[] }>('team.members', {}),
    ['team.', 'presence.']
  );
  return { teams: data?.teams ?? [], missing: data ? null : error };
}

/** What you sent to `addresses` that their core refused, newest first. */
export function useFailed(addresses: string[]) {
  const want = useMemo(() => [...new Set(addresses.filter(Boolean))].slice(0, 24), [addresses]);
  const key = want.join(',');
  const { data } = useCoreRead(
    async () => {
      const lost: InboxItem[] = [];
      for (const recipient of want) {
        const got = await callAny<{ items?: InboxItem[] }>('message.inbox', {
          recipient,
          state: ['failed'],
          limit: 20,
        });
        lost.push(...(got.items ?? []));
      }
      return lost;
    },
    MAIL_EVENTS,
    key
  );
  return useMemo(() => (data ?? []).filter((x) => want.includes(x.delivery.recipient)), [data, want]);
}

/** Who sent a message: a teammate by name, "'s agent" when their agent wrote. */
export function sender(m: Pick<Message, 'from' | 'who'>) {
  if (!m.who) return actorName(m.from);
  return m.from.startsWith('agent:') ? `${m.who}'s agent` : m.who;
}

/** A choice (`run-tests`) as words (`Run tests`). */
export function sentence(choice: string) {
  const s = choice.replace(/[-_]/g, ' ');
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** A core refusal, said plainly. */
export function refusal(e: unknown) {
  const why = String((e as { message?: string })?.message ?? e).replace(/^`dispatch\.call`:\s*/, '');
  const behind = /([^:\s][^:]*?) needs to update Dispatch to get messages/.exec(why);
  if (behind) return `${behind[1]} needs to update Dispatch to get messages. Ask them to update; nothing was sent.`;
  return why;
}

/** A run's log line without ids, with "asked a person" said as a person would. */
export function plain(text: string, who?: string | null) {
  const name = who ?? 'their person';
  const s = String(text ?? '')
    .replace(/\s*\((?:m|g|d|r)-[0-9a-f]{6,}\)/g, '')
    .replace(/\b(?:m|g|d)-[0-9a-f]{12,}\b/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  let m;
  if ((m = /^asked a person: The agent asks to use Bash: (.*)$/s.exec(s))) return `Waiting on ${name}'s approval to run ${m[1]}`;
  if ((m = /^asked a person: The agent asks to use (\S+?):? (.*)$/s.exec(s))) return `Waiting on ${name}'s approval to use ${m[1]}: ${m[2]}`;
  if ((m = /^asked a person:? (.*)$/s.exec(s))) return `Asked ${name}: ${m[1]}`;
  return s;
}

/** `3m`, `2h`, `4d`: how long ago, short. */
export function ago(ms?: number | null) {
  if (!ms) return '';
  const m = Math.round((Date.now() - ms) / 60000);
  return m < 1 ? 'now' : m < 60 ? `${m}m` : m < 1440 ? `${Math.round(m / 60)}h` : `${Math.round(m / 1440)}d`;
}

/** How long from `fromMs` to `toMs` (or now). */
export function lasted(fromMs?: number | null, toMs?: number | null) {
  if (!fromMs) return '';
  const s = Math.max(0, ((toMs ?? Date.now()) - fromMs) / 1000);
  if (s < 60) return `${Math.floor(s)}s`;
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m`;
  return `${Math.floor(s / 86400)}d ${Math.floor((s % 86400) / 3600)}h`;
}

/** Two letters for an avatar. */
export function initials(name: string) {
  const words = String(name ?? '').split(/[^A-Za-z0-9]+/).filter(Boolean);
  if (words.length > 1) return (words[0][0] + words[1][0]).toUpperCase();
  return (words[0] ?? '?').slice(0, 2).toUpperCase();
}
