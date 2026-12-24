// The Team page's setup logic, kept pure so `node --test` covers it: finding
// an invite link in pasted text, where a link's team lives, what a team is
// called (teams have no names, so by who is on it), which machines can host
// a new team (Dispatch's server, your own, or one an agent set up), what an
// address typed for a new machine is, and leaving.

/** A device on a team, as `team.members` lists it. */
export type Device = {
  id: string;
  name?: string | null;
  me?: boolean;
  presence?: { state: string; sinceMs?: number | null } | null;
};
/** `unreachable`: its server did not answer, so nobody's presence is known. */
export type TeamList = { team: string; devices: Device[]; unreachable?: boolean };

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

/** `fresh` (the host's list) with what only `kept` (`team.members`) has:
 *  each device's presence, and its name told apart from another's. */
export function withPresence(fresh: Device[], kept: Device[]): Device[] {
  const seen = new Map(kept.map((d) => [d.id, d]));
  return fresh.map((d) => {
    const k = seen.get(d.id);
    return { ...d, name: k?.name ?? d.name, presence: d.presence ?? k?.presence ?? null };
  });
}

/** Whether a teammate took this device off the team: the server's list no
 *  longer has it. */
export const wasRemoved = (team: TeamList) =>
  !team.unreachable && team.devices.length > 0 && !team.devices.some((d) => d.me);

/** The kept list when the server does not answer: who is on the team, not
 *  who is there now. */
export const outOfReach = (kept: TeamList): TeamList => ({
  ...kept,
  unreachable: true,
  devices: kept.devices.map((d) => ({ ...d, presence: null })),
});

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

/** Where Dispatch hosts teams for free: Create a team's first choice. */
export const HOSTED = 'https://team.dispatch.foo';

const bare = (url?: string | null) => (url ?? '').trim().replace(/\/+$/, '').toLowerCase();

/** The machine that links this core to Dispatch's hosted server, if any. */
export const hostedMachine = (machines: Machine[]): Machine | null =>
  machines.find((m) => bare(m.server) === bare(HOSTED)) ?? null;

/** `base`, or `base-2`, `base-3`… when a machine already has that name. */
export function freeName(base: string, machines: Machine[]): string {
  const taken = new Set(machines.map((m) => m.name));
  if (!taken.has(base)) return base;
  let n = 2;
  while (taken.has(`${base}-${n}`)) n++;
  return `${base}-${n}`;
}

/** Whether a link's error says this core is not signed in to its server. */
export const needsSignIn = (why?: string | null) =>
  /server login|not signed in|refused this device/i.test(why ?? '');

/** What `cloud.check` found, the parts Your own server reads. */
export type Check = {
  sshHosts: string[];
  railway: { installed: boolean; signedIn: boolean };
};

/** A machine a team could live on: one already linked and answering, an SSH
 *  host of yours to set up, or a new service in your Railway account. */
export type Place = {
  key: string;
  label: string;
  about: string;
  how: { machine: string } | { ssh: string } | { railway: true } | { address: true };
};

/** The places Your own server offers, linked machines first, then SSH
 *  hosts, Railway, and last a Dispatch server typed by its address (always
 *  there, so a self-hosted server works with nothing else set up).
 *  Dispatch's hosted server is the first card's, and an SSH host already
 *  linked under its name is offered once, as the linked machine. */
export function places(check: Check | null, machines: Machine[]): Place[] {
  const own = machines.filter((m) => m.status.state === 'up' && !hostedMachine([m]));
  const linked: Place[] = own
    .map((m) => ({ key: `m:${m.name}`, label: m.name, about: 'Set up already', how: { machine: m.name } }))
    .sort((a, b) => a.label.localeCompare(b.label));
  const names = new Set(machines.map((m) => m.name));
  const ssh: Place[] = (check?.sshHosts ?? [])
    .filter((h) => machineFrom(h) && !names.has(h) && !names.has(machineName(h)))
    .map((h) => ({ key: `s:${h}`, label: h, about: 'Your machine, over SSH', how: { ssh: h } }));
  const railway: Place[] = check?.railway.signedIn
    ? [{ key: 'railway', label: 'Railway', about: 'A new server in your Railway account', how: { railway: true } }]
    : [];
  const address: Place = { key: 'address', label: 'A Dispatch server', about: 'By its address', how: { address: true } };
  return [...linked, ...ssh, ...railway, address];
}

/** A line for a Railway that is on this Mac but not signed in, else null. */
export const railwayNote = (check: Check | null): string | null =>
  check?.railway.installed && !check.railway.signedIn
    ? 'Railway is on this Mac but not signed in, so it is not listed.'
    : null;

/** The machine an agent set up for the team: the first one answering that
 *  was not there when it started (`before`), never Dispatch's server. */
export function readyMachine(before: string[], machines: Machine[]): string | null {
  const had = new Set(before);
  return (
    machines.find((m) => !had.has(m.name) && m.status.state === 'up' && !m.server && !hostedMachine([m]))?.name ??
    null
  );
}

/** What Let an agent set it up asks the Overseer: a walk-through, not a
 *  recipe. It helps pick where the server lives and sets it up with the
 *  person. It sets up the machine only: the person creates the team on
 *  the Team page, so the recovery phrase never passes through the agent. */
export const AGENT_PROMPT = [
  'Walk me through setting up a server to host my Dispatch team.',
  '',
  'The server only keeps the team’s device list and relays sealed messages; it never gets the team’s key, so any machine that stays online and runs Dispatch’s core works.',
  '',
  'Help me figure out where it should live. Look at what I already have (SSH hosts, cloud CLIs I’m signed in to, anything in my projects that hints at a provider), ask me what matters (cost, who manages it, what I already pay for), and lay out the options that fit with their trade-offs. Then set up the one I pick with me, step by step, checking with me before anything that costs money or changes an account. Copy no sign-ins to it and join it to no teams; it only hosts the team.',
  '',
  'When it answers, add it to Dispatch as one of my machines and tell me to press Create team on the Team page. Do not create the team yourself: the recovery phrase is shown there once.',
].join('\n');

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

/** What Join does next after `team.join` refused `link`: link this core to
 *  the team's server (`ask` first unless it is Dispatch's own), sign in to
 *  it, or nothing (show the refusal). Only a team on a server is helped;
 *  one hosted on a core needs that core added by hand. */
export type JoinNext = { step: 'add'; server: string; ask: boolean } | { step: 'signIn'; server: string } | null;
export function joinNext(link: string, refusal: string): JoinNext {
  const home = /@(https?:\/\/[^#]+)#/.exec(link)?.[1]?.replace(/\/+$/, '') ?? null;
  if (!home || !machineFrom(home)) return null;
  if (serverToAdd(link, refusal)) return { step: 'add', server: home, ask: home !== HOSTED };
  if (needsSignIn(refusal)) return { step: 'signIn', server: home };
  return null;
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

/** A recovery phrase as pasted or typed: its 24 words, lower case and one
 *  space apart, or null. Numbers and punctuation from a written-down list
 *  (`1. abandon 2. ability …`) are dropped. */
export function recoveryPhrase(text: string): string | null {
  const words = text
    .toLowerCase()
    .replace(/[^a-z\s]+/g, ' ')
    .split(/\s+/)
    .filter(Boolean);
  return words.length === 24 ? words.join(' ') : null;
}

// —— A team's projects ——

/** A project on this Mac, the parts the team's list reads. */
export type LocalProject = {
  id: string;
  name: string;
  path?: string | null;
  home?: { machine: string; project: string } | null;
};

/** A project shared with a team, as `team.projects` lists it. */
export type SharedProject = {
  project: string;
  name?: string | null;
  by?: string | null;
  here?: string | null;
  waiting: number;
};
export type SharedList = { machine: string; unreachable?: string | null; projects: SharedProject[] };

export type ProjectRow =
  | { key: string; name: string; kind: 'theirs' | 'shared'; shared: SharedProject }
  | { key: string; name: string; kind: 'mine'; project: LocalProject };

/** The rows a team's Projects lists: what a teammate shared and is not here
 *  yet first, then what is shared, then yours only this Mac has. A project
 *  whose board lives elsewhere (another team, another machine) is not
 *  offered: only one whose home is here can be shared. */
export function projectRows(list: SharedList | null, mine: LocalProject[]): ProjectRow[] {
  const byName = (a: ProjectRow, b: ProjectRow) => a.name.localeCompare(b.name);
  const shared = (list?.projects ?? []).map(
    (s): ProjectRow => ({
      key: s.project,
      name: s.name?.trim() || 'Unnamed project',
      kind: s.here ? 'shared' : 'theirs',
      shared: s,
    })
  );
  const own = mine
    .filter((p) => !p.home)
    .map((p): ProjectRow => ({ key: p.id, name: p.name || 'Unnamed project', kind: 'mine', project: p }));
  return [
    ...shared.filter((r) => r.kind === 'theirs').sort(byName),
    ...shared.filter((r) => r.kind === 'shared').sort(byName),
    ...own.sort(byName),
  ];
}

/** A shared project's state: whether changes made here still wait to go. */
export const sharedWord = (waiting: number): string =>
  waiting === 0 ? 'Shared' : `${waiting} ${waiting === 1 ? 'change' : 'changes'} waiting`;

/** `base`, or `base-2`… when a project here already has that name. */
export function freeProjectName(base: string, mine: LocalProject[]): string {
  const taken = new Set(mine.map((p) => p.name));
  if (!taken.has(base)) return base;
  let n = 2;
  while (taken.has(`${base}-${n}`)) n++;
  return `${base}-${n}`;
}
