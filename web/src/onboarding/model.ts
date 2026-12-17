// Setup's logic, kept pure so `node --test` covers it: the steps in order,
// what each agent's `mcp status` row says, what the spotlight coach says for
// each permission, which found repositories the last step ticks, and what
// the Overseer is then asked about them.

export const STEPS = [
  'splash',
  'welcome',
  'team',
  'look',
  'agents',
  'permissions',
  'phone',
  'linear',
  'bring',
] as const;
export type Step = (typeof STEPS)[number];

/** The steps the progress rail lists: the splash and the welcome are before
 *  them. Your team is one only with an invite link, or when asked for. */
export const COUNTED: Step[] = ['look', 'agents', 'permissions', 'phone', 'linear', 'bring'];

/** The counted steps, with Your team first when there is an invite. */
export const countedSteps = (invite: boolean): Step[] => (invite ? ['team', ...COUNTED] : COUNTED);

/** Each counted step's name in the rail. */
export const STEP_NAMES: Record<Step, string> = {
  splash: '',
  welcome: '',
  team: 'Your team',
  look: 'Look',
  agents: 'Agents',
  permissions: 'Permissions',
  phone: 'iPhone',
  linear: 'Linear',
  bring: 'Your work',
};

export const isStep = (v: unknown): v is Step =>
  typeof v === 'string' && (STEPS as readonly string[]).includes(v);

/** The steps in order; Your team only with an invite link, or when asked for. */
const order = (invite: boolean) => STEPS.filter((s) => invite || s !== 'team');

export function nextStep(s: Step, invite = false): Step {
  const steps = order(invite || s === 'team');
  return steps[Math.min(steps.indexOf(s) + 1, steps.length - 1)];
}

export function prevStep(s: Step, invite = false): Step {
  const steps = order(invite || s === 'team');
  return steps[Math.max(steps.indexOf(s) - 1, 1)];
}

/** Where setup was left (`onboarding.json`, saved on every change): the
 *  step, the steps seen, and what it made so far. */
export type Progress = { step: Step; seen: Step[]; made: Record<string, unknown> };

/** Where a launch resumes setup, from what was saved: `null` to start over
 *  (nothing saved, a step this build does not have, or only the splash). */
export function resumeAt(saved: unknown): Progress | null {
  if (!saved || typeof saved !== 'object') return null;
  const { step, seen, made } = saved as Record<string, unknown>;
  if (!isStep(step) || step === 'splash') return null;
  const steps = Array.isArray(seen) ? seen.filter(isStep) : [];
  return {
    step,
    seen: [...new Set([...steps, step])],
    made: made && typeof made === 'object' && !Array.isArray(made) ? (made as Record<string, unknown>) : {},
  };
}

/** `base` with each field `saved` has of the same kind (`null` fields take
 *  an object or `null`): a save from another build cannot break setup. */
export function restore<T extends Record<string, unknown>>(base: T, saved: Record<string, unknown>): T {
  const out: Record<string, unknown> = { ...base };
  for (const [k, was] of Object.entries(base)) {
    if (!(k in saved)) continue;
    const v = saved[k];
    const fits =
      was === null
        ? v === null || typeof v === 'object' || typeof v === 'string'
        : Array.isArray(was)
          ? Array.isArray(v)
          : typeof v === typeof was && v !== null;
    if (fits) out[k] = v;
  }
  return out as T;
}

/** One row of `dispatch-core mcp status --json`. */
export type AgentStatus = {
  client: string;
  detected: boolean;
  configured: boolean;
  current: boolean;
  command?: string | null;
};

export type AgentRow = { client: string; title: string; state: 'installed' | 'stale' | 'found' | 'missing' };

const TITLES: Record<string, string> = {
  'claude-code': 'Claude Code',
  codex: 'Codex',
  cursor: 'Cursor',
  'claude-desktop': 'Claude Desktop',
};

/** Each agent as the card shows it: set up with this core, set up with
 *  another program, found and not set up, or not on this machine. */
export function agentRows(clients: AgentStatus[]): AgentRow[] {
  return clients.map((c) => ({
    client: c.client,
    title: TITLES[c.client] ?? c.client,
    state: c.configured ? (c.current ? 'installed' : 'stale') : c.detected ? 'found' : 'missing',
  }));
}

/** Installed means every agent found on this machine has the current entry. */
export function allInstalled(rows: AgentRow[]): boolean {
  const here = rows.filter((r) => r.state !== 'missing');
  return here.length > 0 && here.every((r) => r.state === 'installed');
}

// —— Permissions and the coach ——

/** The macOS permissions Dispatch uses. */
export type Permission = 'notifications' | 'full-disk-access';
export type Grant = 'granted' | 'denied' | 'not_determined' | 'unknown';
/** `responsible`: the app macOS checks Full Disk Access against. Not
 *  `own` when something else started Dispatch (a terminal, Claude Code). */
export type Permissions = {
  notifications: Grant;
  fullDiskAccess: Grant;
  /** Full Disk Access arrived while this process ran: it applies to Dispatch itself after a relaunch. */
  relaunch?: boolean;
  bundleId: string | null;
  responsible?: { own: boolean; name: string; path: string } | null;
};

/** What the coach window shows: where its hole goes and what to click. */
export type CoachSpec = {
  kind: Permission;
  /** `banner`: macOS's prompt at the screen's top right; `settings`: the System Settings window. */
  target: 'banner' | 'settings';
  /** What to click, as steps: each is a few words, the last the switch itself. */
  clicks: string[];
  detail: string;
};

export function grantOf(p: Permissions, kind: Permission): Grant {
  return kind === 'notifications' ? p.notifications : p.fullDiskAccess;
}

/** What the coach says, and where it points, for a permission as it reads
 *  now. `checks` names the app macOS checks when that is not Dispatch. */
export function coachFor(kind: Permission, now: Grant, checks?: string): CoachSpec {
  if (kind === 'notifications') {
    return now === 'not_determined' || now === 'unknown'
      ? {
          kind,
          target: 'banner',
          clicks: ['Options', 'Allow'],
          detail: 'Top right of your screen',
        }
      : {
          kind,
          target: 'settings',
          clicks: ['Allow notifications'],
          detail: '',
        };
  }
  if (checks) {
    return {
      kind,
      target: 'settings',
      clicks: [checks, 'Turn it on'],
      detail: `macOS checks ${checks}, not Dispatch`,
    };
  }
  return {
    kind,
    target: 'settings',
    clicks: ['Dispatch', 'Turn it on'],
    detail: 'Not listed? Click +. Asked to quit? Quit & Reopen.',
  };
}

/** Whether a folder is one macOS guards (Documents, Desktop, Downloads,
 *  iCloud Drive): agents working there need Full Disk Access. */
export function isGuarded(path: string): boolean {
  return /^\/Users\/[^/]+\/(Documents|Desktop|Downloads|Library\/Mobile Documents)(\/|$)/.test(path);
}

/** A permission is needed when it is not granted; Full Disk Access only
 *  when a project sits where macOS guards files. */
export function needed(kind: Permission, now: Grant, guardedProjects: number): boolean {
  if (now === 'granted') return false;
  return kind === 'notifications' || guardedProjects > 0;
}

// —— Import your setup ——

/** One repository the scan found (`setup_scan`). */
export type Repo = {
  path: string;
  name: string;
  sources: ('folder' | 'claude' | 'home')[];
  activeMs: number;
  board: boolean;
  guarded: boolean;
};
export type Mcp = { name: string; scope: string };
export type AgentSetup = { found: boolean; model: string | null; mcp: Mcp[]; rules: number };
export type Scan = {
  repos: Repo[];
  claude: AgentSetup;
  codex: AgentSetup;
  homes: { path: string; projects: string[] }[];
};

/** One repository the last step lists: ticked ones are added at the end. */
export type Pick = Repo & { why: string; checked: boolean };
export type Proposal = { summary: string; picks: Pick[] };

const DAY = 86_400_000;

/** Why the disk alone suggests a repository, in a few words. */
function diskWhy(r: Repo, now: number): string {
  if (r.sources.includes('home')) return 'In your earlier Dispatch';
  if (r.board) return 'Has a Dispatch board to bring over';
  const days = Math.floor((now - r.activeMs) / DAY);
  const when = r.activeMs === 0 ? null : days < 1 ? 'today' : days < 2 ? 'yesterday' : `${days} days ago`;
  if (r.sources.includes('claude')) return when ? `Claude Code, last used ${when}` : 'Used with Claude Code';
  return when ? `Changed ${when}` : 'A git repository';
}

/** Every repository not added yet, ticked when worked in within two weeks,
 *  used with Claude Code, or in an earlier Dispatch. */
export function diskProposal(scan: Scan, added: readonly string[], now = Date.now()): Proposal {
  const have = new Set(added);
  const picks = scan.repos
    .filter((r) => !have.has(r.path))
    .map((r) => ({
      ...r,
      why: diskWhy(r, now),
      checked:
        r.sources.includes('home') || r.board || r.sources.includes('claude') || now - r.activeMs < 14 * DAY,
    }));
  const n = picks.filter((p) => p.checked).length;
  return {
    summary: n
      ? `${n} of ${picks.length} repositories look active.`
      : 'Nothing here looks active. Pick any to add.',
    picks,
  };
}

/** What the Overseer is told once setup adds the ticked projects: what was
 *  added and what else this Mac has, and to bring in the open work in them
 *  as tasks, proposing before it creates any and changing no repository. */
export function bringPrompt(scan: Scan, added: readonly Pick[]): string {
  const line = (r: Pick) =>
    `- ${r.name} (${r.path}${r.board ? '; its earlier Dispatch board was copied in' : ''})`;
  const mcp = (a: AgentSetup) => (a.mcp.length ? [...new Set(a.mcp.map((m) => m.name))].join(', ') : 'none');
  return [
    'Setup: help me bring my existing work into Dispatch. I just added these projects:',
    ...added.map(line),
    '',
    `Claude Code: ${scan.claude.found ? `model ${scan.claude.model ?? 'default'}, MCP servers: ${mcp(scan.claude)}` : 'not set up'}.`,
    `Codex: ${scan.codex.found ? `model ${scan.codex.model ?? 'default'}, MCP servers: ${mcp(scan.codex)}` : 'not set up'}.`,
    '',
    'For each project, find the open work: GitHub issues and pull requests (gh), TODO or roadmap files, and what the last two weeks of commits left half done. Then propose a short list of tasks per project, most useful first. Create the ones I keep. Read only: do not change the repositories.',
  ].join('\n');
}

/** What a launch does with the welcome: nothing once it was seen; an
 *  existing install (the core already has projects) is marked seen without
 *  showing it; a new one shows it. `projects` is null when the core never
 *  answered, which reads as new. */
export function welcomeOnLaunch(
  done: boolean,
  projects: readonly unknown[] | null
): 'none' | 'skip' | 'show' {
  if (done) return 'none';
  return projects && projects.length > 0 ? 'skip' : 'show';
}
