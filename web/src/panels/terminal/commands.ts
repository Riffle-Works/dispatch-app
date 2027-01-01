// Running a message's command: at most one terminal per block at a time, and
// what became of it. Pure besides what it is given, for node --test.
import type { CoreMethods } from '@/core/methods.gen';

type Terminal = CoreMethods['terminal.list']['result']['terminals'][number];
type Call = (method: string, params: Record<string, unknown>) => Promise<unknown>;

/** The last run of one block. `at` tells its terminal from a later one with the same id. */
export type Ran = { terminal: string; at: number; cwd: string; watched: boolean };

export type RunState =
  | { kind: 'running' }
  | { kind: 'done' }
  /** `code`: its exit code, when it ended on its own. */
  | { kind: 'failed'; code?: number }
  | { kind: 'stopped' };

/** What became of a command, by its terminal. */
export function stateOf(t: Pick<Terminal, 'state' | 'reason' | 'exitCode'>): RunState {
  if (t.state !== 'ended') return { kind: 'running' };
  if (t.reason === 'killed' || t.reason === 'lost') return { kind: 'stopped' };
  if (t.exitCode === 0) return { kind: 'done' };
  return { kind: 'failed', code: t.exitCode ?? undefined };
}

/** Whether a refusal says the core is too old to have the method. Only then
 *  is the command started another way: it cannot have run already. */
export const lacksMethod = (e: unknown) =>
  /\bno method\b|method not found|unknown method/i.test(String((e as { message?: string })?.message ?? e));

/** Starts `command`, telling `conversation` how it ends where the core can. */
export async function startCommand(
  call: Call,
  { command, cwd, conversation }: { command: string; cwd: string | null; conversation: string | null }
): Promise<{ terminal: Terminal; watched: boolean }> {
  if (conversation && cwd) {
    try {
      const t = await call('overseer.runCommand', { conversation, command, cwd });
      return { terminal: t as Terminal, watched: true };
    } catch (e) {
      if (!lacksMethod(e)) throw e;
    }
  }
  return { terminal: (await call('terminal.run', { command, cwd })) as Terminal, watched: false };
}

export type Commands = ReturnType<typeof createCommands>;

export function createCommands(on: {
  call: Call;
  /** The terminals known now. */
  terminals: () => Terminal[];
  /** Takes in a terminal just started. */
  started: (t: Terminal) => void;
  /** Brings a terminal to the front of the side panel. */
  reveal: (terminal: string) => void;
  changed: () => void;
  ran?: Record<string, Ran>;
}) {
  let ran = on.ran ?? {};
  const starting = new Set<string>();
  const terminalOf = (block: string, among: Terminal[]) => {
    const r = ran[block];
    return r && among.find((t) => t.id === r.terminal && t.startedAtMs === r.at);
  };
  return {
    all: () => ran,
    last: (block: string): Ran | undefined => ran[block],
    state(block: string, among: Terminal[]): RunState | null {
      if (starting.has(block)) return { kind: 'running' };
      const t = terminalOf(block, among);
      return t ? stateOf(t) : null;
    },
    /** Runs a block's command; while it runs, shows where instead. */
    async press(block: string, p: { command: string; cwd: string | null; conversation: string | null }) {
      if (starting.has(block)) return;
      const now = terminalOf(block, on.terminals());
      if (now && stateOf(now).kind === 'running') return on.reveal(now.id);
      starting.add(block);
      on.changed();
      try {
        const { terminal: t, watched } = await startCommand(on.call, p);
        on.started(t);
        ran = { ...ran, [block]: { terminal: t.id, at: t.startedAtMs, cwd: t.cwd, watched } };
        on.reveal(t.id);
      } finally {
        starting.delete(block);
        on.changed();
      }
    },
  };
}
