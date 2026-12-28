// Follow-ups' pure rules, shared by the panels that show them: what state one
// reads as now, the open count, when a snooze ends and how old one is. No
// React and no imports but types, so `followups-model.test.mjs` runs on Node.
import type { CoreMethods } from '@/core/methods.gen';

export type Followup = CoreMethods['followup.list']['result']['followups'][number];

/** As it reads now: a snooze that has ended is open again (the core's rule). */
export function stateNow(f: Pick<Followup, 'state' | 'snoozedUntilMs'>, now = Date.now()): Followup['state'] {
  return f.state === 'snoozed' && (f.snoozedUntilMs ?? 0) <= now ? 'open' : f.state;
}

/** How many follow-ups are open: the sidebar's count. Pure, for `meta.count`. */
export function openCount(list: unknown[] | undefined, now = Date.now()): number | undefined {
  let n = 0;
  for (const f of (list ?? []) as Followup[]) if (stateNow(f, now) === 'open') n++;
  return n || undefined;
}

/** Nine tomorrow morning: when a snoozed follow-up comes back. */
export function tomorrowMorning(now = new Date()): number {
  const t = new Date(now);
  t.setDate(t.getDate() + 1);
  t.setHours(9, 0, 0, 0);
  return t.getTime();
}

/** `now`, `3m`, `2h`, `4d`: how long ago. */
export function ago(ms: number, now = Date.now()): string {
  const s = Math.max(0, Math.round((now - ms) / 1000));
  if (s < 60) return 'now';
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (s < 86400) return `${Math.floor(s / 3600)}h`;
  return `${Math.floor(s / 86400)}d`;
}

export type Group<S> = { key: string; id: string | null; session: S | null; items: Followup[] };

/** Follow-ups grouped by the session that left them: live sessions first, then by their
 * newest follow-up. Items come newest first. */
export function groupsOf<S extends { state?: string | null }>(items: Followup[], sessions: Map<string, S>): Group<S>[] {
  const by = new Map<string, Group<S>>();
  for (const f of items) {
    const key = f.session ?? '';
    let g = by.get(key);
    if (!g) {
      g = { key, id: f.session ?? null, session: f.session ? (sessions.get(f.session) ?? null) : null, items: [] };
      by.set(key, g);
    }
    g.items.push(f);
  }
  const live = (g: Group<S>) => (g.session && g.session.state !== 'ended' ? 0 : 1);
  return [...by.values()].sort(
    (a, b) => live(a) - live(b) || (b.items[0]?.createdMs ?? 0) - (a.items[0]?.createdMs ?? 0)
  );
}

/** One line of the Follow-ups page: a group's header, or a follow-up with its place among all
 * those listed (said to screen readers, as only the rows on screen are drawn). */
export type Row<S> =
  | { kind: 'group'; key: string; group: Group<S>; first: boolean }
  | { kind: 'followup'; key: string; f: Followup; at: number };

/** The page's lines: each group's header, then its follow-ups unless it is collapsed. */
export function rowsOf<S>(groups: Group<S>[], collapsed: ReadonlySet<string>): Row<S>[] {
  const out: Row<S>[] = [];
  let at = 0;
  groups.forEach((group, i) => {
    out.push({ kind: 'group', key: `g:${group.key}`, group, first: i === 0 });
    if (collapsed.has(group.key)) return;
    for (const f of group.items) out.push({ kind: 'followup', key: f.id, f, at: ++at });
  });
  return out;
}

/** What to tell the person when a follow-up action fails: what failed, then
 *  the core's message and hint (a refusal arrives as JSON text). */
export function failure(what: string, e: unknown): string {
  let said = e instanceof Error ? e.message : String(e);
  try {
    const j = JSON.parse(said) as { message?: string; hint?: string; error?: { message?: string; hint?: string } };
    const m = j.error ?? j;
    if (m.message) said = [m.message, m.hint].filter(Boolean).join('. ');
  } catch {}
  said = said.replace(/^`dispatch\.call`:\s*/, '').trim();
  return said ? `${what}: ${said}` : what;
}
