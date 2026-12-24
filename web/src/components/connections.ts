// Words for a teammate's agent reaching one of yours: the three settings, the
// ask, and the record of what was decided. What a teammate wrote is only ever
// quoted, never part of these sentences. Pure, for node --test.
import type { CoreMethods } from '@/core/methods.gen';

export type Mode = CoreMethods['connection.policy']['result']['teams'][number]['mode'];
export type Connection = CoreMethods['connection.list']['result']['connections'][number];
/** Who asks and what they wrote, as a Needs you item carries it. */
export type Shown = NonNullable<CoreMethods['overseer.attention']['result']['items'][number]['connection']>;

/** What can happen when a teammate reaches one of your agents. */
export const MODES: { value: Mode; title: string; about: string }[] = [
  { value: 'deny', title: 'Deny', about: 'No one on this team can reach your agents. They can still write to you.' },
  {
    value: 'ask',
    title: 'Always ask',
    about: 'You see who is asking, for which agent and what they wrote, then allow or deny.',
  },
  {
    value: 'overseer',
    title: 'Let the Overseer decide',
    about: 'It checks each message and lets through what fits the project. Anything it isn’t sure about, it asks you.',
  },
];

export const modeTitle = (m: Mode) => MODES.find((x) => x.value === m)?.title ?? m;

/** Who is at an address on a teammate's device: `Bob's agent`, or `Bob`. */
export function whoAsks(c: Pick<Shown, 'who' | 'from'>): string {
  const name = c.who?.trim() || 'A teammate';
  return c.from.startsWith('human:') ? name : `${name}'s agent`;
}

/** The ask as a question. */
export const connectionTitle = (c: Pick<Shown, 'who' | 'from'>) =>
  c.from.startsWith('human:') ? `Let ${lower(whoAsks(c))} write to your agent?` : `Let ${lower(whoAsks(c))} talk to yours?`;

const lower = (s: string) => (s.startsWith('A teammate') ? `a${s.slice(1)}` : s);

/** What was decided, and by whom. */
export function decided(c: Pick<Connection, 'state' | 'by'>): string {
  switch (c.state) {
    case 'asked':
      return 'Waits on you';
    case 'grading':
      return 'The Overseer is checking it';
    case 'ended':
      return 'Ended';
    case 'allowed':
      return c.by === 'overseer' ? 'The Overseer let it through' : 'You allowed it';
    case 'denied':
      if (c.by === 'setting') return 'Denied by your setting';
      if (c.by === 'limit') return 'Denied, too many at once';
      return 'You denied it';
  }
}

// How long a conversation you allowed stays open with nothing said (the core's
// own limit, `team/connection/rules.rs`).
const QUIET_MS = 24 * 60 * 60 * 1000;

/** Whether a conversation you allowed still goes on, so it can be ended.
 *  The Overseer lets single messages through, so there is nothing to end. */
export const endable = (c: Pick<Connection, 'state' | 'by' | 'lastMs'>, nowMs: number) =>
  c.state === 'allowed' && c.by === 'person' && nowMs - c.lastMs < QUIET_MS;
