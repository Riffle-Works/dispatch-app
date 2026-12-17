// The Team page's setup logic, kept pure so `node --test` covers it: finding
// an invite link in pasted text, where a link's team lives, what a team is
// called (teams have no names, so by who is on it), which machines can host
// a new team, what an address typed for a new machine is, and leaving.

/** A device on a team, as `team.members` lists it. */
export type Device = {
  id: string;
  name?: string | null;
  me?: boolean;
  presence?: { state: string; sinceMs?: number | null } | null;
};
export type TeamList = { team: string; devices: Device[] };

/** One of `machine.list`'s machines, the parts setup reads. */
export type Machine = {
  name: string;
  server?: string | null;
  cloud?: string | null;
  status: { state: string; error?: string | null };
};

const LINK = /dispatch-join:[^\s@#]+@[^\s#]+#[A-Za-z0-9_\-+/=]+/;

/** The invite link in `text` (pasted as is, or inside a message), or null. */
export function findInvite(text: string): string | null {
  return LINK.exec(text)?.[0] ?? null;
}

/** Where a link's team is hosted, in words: a server by its host name. */
export function hostOf(link: string): string {
  const home = /@([^#]+)#/.exec(link)?.[1] ?? '';
  if (/^https?:\/\//.test(home)) return home.replace(/^https?:\/\//, '').replace(/\/.*$/, '');
  return 'a teammate’s machine';
}

/** A device's name on the team, or the words for one that has none. */
export const deviceName = (d: Device) => d.name?.trim() || (d.me ? 'This Mac' : 'Unnamed device');

/** `online`, `away` or `offline`. */
export function presenceWord(d: Device): 'online' | 'away' | 'offline' {
  const s = d.presence?.state;
  if (s === 'online' || s === 'connected') return 'online';
  if (s === 'away') return 'away';
  return 'offline';
}

/** What a team is called: "Your team" when you have one, else by who else
 *  is on it ("With Hadi and Sam"), so two teams read apart. */
export function teamTitle(team: TeamList, all: TeamList[]): string {
  if (all.length <= 1) return 'Your team';
  const names = [...new Set(team.devices.filter((d) => !d.me).map(deviceName))];
  if (!names.length) return 'Just you';
  if (names.length === 1) return `With ${names[0]}`;
  if (names.length === 2) return `With ${names[0]} and ${names[1]}`;
  return `With ${names[0]}, ${names[1]} and ${names.length - 2} more`;
}

/** Devices in the order the page lists them: this one first, then online
 *  ones, then by name. */
export function devicesInOrder(team: TeamList): Device[] {
  const rank = { online: 0, away: 1, offline: 2 };
  return [...team.devices].sort(
    (a, b) =>
      Number(!a.me) - Number(!b.me) ||
      rank[presenceWord(a)] - rank[presenceWord(b)] ||
      deviceName(a).localeCompare(deviceName(b))
  );
}

/** The machines a new team can be hosted on, reachable ones first: the
 *  host keeps the team's device list and never gets its key. */
export function hostChoices(machines: Machine[]): { name: string; about: string; ok: boolean }[] {
  return machines
    .map((m) => {
      // A link's state is `up`, `connecting` or `down`.
      const ok = m.status.state === 'up';
      const kind = m.server ? 'Server' : m.cloud ? 'Cloud machine' : 'Machine';
      const why = m.status.state === 'connecting' ? 'connecting' : 'not reachable';
      return { name: m.name, about: ok ? kind : `${kind}, ${why}`, ok };
    })
    .sort((a, b) => Number(b.ok) - Number(a.ok) || a.name.localeCompare(b.name));
}

/** What `machine.add` takes for an address typed in setup: a server's
 *  `https://` address, or `user@host` (or an SSH config host) for SSH. */
export function machineFrom(address: string): { server: string } | { target: string } | null {
  const a = address;
  // Whitespace or control characters anywhere, or a leading `-` (which ssh
  // would read as an option), and it is not an address.
  // `\p{Cc}` is C0, DEL and C1.
  if (!a || /[\s\p{Cc}]/u.test(a) || a.startsWith('-')) return null;
  if (/^https?:\/\/[^/]+/.test(a)) return { server: a.replace(/\/+$/, '') };
  if (/^[a-z]+:\/\//i.test(a)) return null;
  // Nor a host after `user@` that starts with `-`.
  if (/@-/.test(a)) return null;
  return { target: a };
}

/** The server to offer adding when `team.join` refused `link` because this
 *  core has no link to the team's host: the link's `https://` home in full.
 *  Null for any other refusal, or a team hosted on a core. */
export function serverToAdd(link: string, refusal: string): string | null {
  if (!/cannot reach the machine hosting/.test(refusal)) return null;
  const home = /@(https?:\/\/[^#]+)#/.exec(link)?.[1] ?? null;
  return home && machineFrom(home) ? home : null;
}

/** A name for a machine added from its address: the host's first word. */
export function machineName(address: string): string {
  const host = address
    .trim()
    .replace(/^https?:\/\//, '')
    .replace(/^[^@]*@/, '')
    .split(/[/:.]/)[0];
  return host.toLowerCase().replace(/[^a-z0-9-]+/g, '-') || 'host';
}

/** How long an invite link works, from its expiry: "3 days", "5 hours". */
export function worksFor(expiresMs: number, now = Date.now()): string {
  const h = Math.max(1, Math.round((expiresMs - now) / 3_600_000));
  if (h < 48) return h === 1 ? '1 hour' : `${h} hours`;
  return `${Math.round(h / 24)} days`;
}

/** Whether a refusal says the core lacks `team.leave` (an older core): Leave
 *  then says so and changes nothing. */
export const lacksLeave = (e: unknown) => /has no method `team\.leave`/.test(String(e));
