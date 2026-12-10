// The welcome's logic, kept pure so `node --test` covers it: the steps in
// order, what each agent's `mcp status` row says, where macOS shows its
// notification prompt relative to the window, and the prompt an agent gets to
// bring the person's work in.

export const STEPS = ['splash', 'welcome', 'look', 'agents', 'work', 'phone', 'done'] as const;
export type Step = (typeof STEPS)[number];

/** The steps the dots count: the splash and the welcome are before them. */
export const COUNTED: Step[] = ['look', 'agents', 'work', 'phone', 'done'];

export const isStep = (v: unknown): v is Step => typeof v === 'string' && (STEPS as readonly string[]).includes(v);

export function nextStep(s: Step): Step {
  return STEPS[Math.min(STEPS.indexOf(s) + 1, STEPS.length - 1)];
}

export function prevStep(s: Step): Step {
  return STEPS[Math.max(STEPS.indexOf(s) - 1, 1)];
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

export type Box = { x: number; y: number; width: number; height: number };

/** The banner macOS shows a new app's first notification in: the screen's top
 *  right, under the menu bar, 344 by 64 points. */
export function bannerOnScreen(screenWidth: number, menuBar = 24): Box {
  return { x: screenWidth - 16 - 344, y: menuBar + 10, width: 344, height: 64 };
}

/** Where the spotlight goes, in the window's own coordinates: on the banner
 *  when it is over the window, else the window's nearest corner to it.
 *  `inside` says which, so the caption can say where to look. */
export function spotlight(
  banner: Box,
  win: { x: number; y: number; width: number; height: number },
  margin = 48
): { x: number; y: number; inside: boolean } {
  const cx = banner.x + banner.width / 2 - win.x;
  const cy = banner.y + banner.height / 2 - win.y;
  const x = Math.min(Math.max(cx, margin), win.width - margin);
  const y = Math.min(Math.max(cy, margin), win.height - margin);
  return { x, y, inside: x === cx && y === cy };
}

/** What an agent is asked, to bring the person's work into Dispatch. */
export function agentPrompt(): string {
  return [
    'Bring my work into Dispatch, the task board on this Mac. Its CLI is `dispatch-core` (`dispatch-core help` lists every command).',
    '',
    '1. Find the code projects I work on: git repositories under ~/Sites, ~/Code, ~/Projects, ~/src and ~/Developer. List them and ask me which to add.',
    '2. Add each one I choose: `dispatch-core project add <folder>`.',
    '3. In each added project, find open work: GitHub issues (`gh issue list`), TODO.md files and FIXME notes. Show me the list, then create the ones I keep with `dispatch-core task create "<title>" --project <folder> --body "<details and a link>"`.',
    '',
    'Change nothing in the repositories themselves.',
  ].join('\n');
}

/** What a launch does with the welcome: nothing once it was seen; an
 *  existing install (the core already has projects) is marked seen without
 *  showing it; a new one shows it. `projects` is null when the core never
 *  answered, which reads as new. */
export function welcomeOnLaunch(done: boolean, projects: readonly unknown[] | null): 'none' | 'skip' | 'show' {
  if (done) return 'none';
  return projects && projects.length > 0 ? 'skip' : 'show';
}
