// A run's log as rows, and the words for them: moved as is from
// defaults/mods/run/main.js (`rows`, `stepLine`, `here`, `noteText`, ...).
import { RUN_LIVE } from '@/components/run-glyphs';

export type Entry = { n?: number; kind: string; text: string; phase?: string | null; atMs?: number };

export type Row =
  | { key: string; kind: 'phase'; text: string }
  | { key: string; kind: 'say'; text: string; at?: number }
  | { key: string; kind: 'you'; text: string; at?: number; mark: 'sending' | 'delivered' | 'sent' }
  | { key: string; kind: 'step'; text: string; at?: number; input: string; failed: Entry | null }
  | { key: string; kind: 'note'; text: string; at?: number; label: string; tone: string | null }
  | { key: string; kind: 'working' };

/** What each phase of a run is called where it begins. */
const PHASES: Record<string, string> = {
  work: 'Working on the task',
  review: 'Review',
  fix: 'Fixing what review found',
  answer: 'Resumed with your answers',
};

/** The log as rows: words, steps (a tool call with the error that answered
 *  it, if one did), notes, and a divider where a new phase begins. */
export function rows(log: Entry[], r: { state: string; worktree?: { path?: string } | null }): Row[] {
  const out: Row[] = [];
  let phase: string | null = null;
  for (let i = 0; i < log.length; i++) {
    const e = log[i];
    if (e.kind === 'usage') continue;
    if (e.phase && e.phase !== phase) {
      if (phase !== null || e.phase !== 'work')
        out.push({ key: `phase-${e.n ?? i}`, kind: 'phase', text: PHASES[e.phase] ?? e.phase });
      phase = e.phase;
    }
    // The agent's closing words repeat what it said; shown once, as words.
    if (e.kind === 'result' && log.some((y) => y.kind === 'assistant' && y.phase === e.phase && (y.n ?? 0) < (e.n ?? 0)))
      continue;
    if (e.kind === 'person') {
      // `sending <id>: <text>`, then `delivered <id>` once the agent has it.
      const sending = /^sending (\S+): ([\s\S]*)$/.exec(e.text);
      if (sending) {
        const delivered = log.some((y) => y.kind === 'person' && y.text === `delivered ${sending[1]}`);
        out.push({ key: `you-${e.n ?? i}`, kind: 'you', text: sending[2], at: e.atMs, mark: delivered ? 'delivered' : 'sending' });
      } else if (!/^delivered \S+$/.test(e.text)) {
        out.push({ key: `you-${e.n ?? i}`, kind: 'you', text: e.text, at: e.atMs, mark: 'sent' });
      }
    } else if (e.kind === 'assistant') {
      // A reviewer's findings come as JSON for the runner, which says them in
      // its own note; the person reads the words around them.
      const text =
        e.phase === 'review' ? e.text.replace(/```(?:json)?\s*\{\s*"findings"[\s\S]*?```/g, '').trim() : e.text;
      if (text && !(e.phase === 'review' && /^\{\s*"findings"/.test(text)))
        out.push({ key: `say-${e.n ?? i}`, kind: 'say', text, at: e.atMs });
    } else if (e.kind === 'tool') {
      const next = log[i + 1];
      const failed = next && next.kind === 'error' ? next : null;
      if (failed) i++;
      const input = here(e.text, r);
      out.push({ key: `step-${e.n ?? i}`, kind: 'step', text: stepLine(input), input, at: e.atMs, failed });
    } else {
      const text = noteText(here(e.text, r).replace(/ \((m|g)-[0-9a-f]+\)/g, ''));
      if (text)
        out.push({
          key: `note-${e.n ?? i}`,
          kind: 'note',
          text,
          at: e.atMs,
          label: noteLabel(e.kind),
          tone: noteTone(e.kind),
        });
    }
  }
  if (RUN_LIVE.has(r.state) && out.length) out.push({ key: 'working', kind: 'working' });
  return out;
}

/** A tool call as one plain step: "Read src/forecast.py", "Ran: pytest".
 *  The core logs a call as its tool's name and the input's gist. */
export function stepLine(text: string) {
  const codex = /^\$ (.*) \(exit (-?\d+|null)\)$/.exec(text);
  if (codex) return `Ran: ${codex[1]}. ${codex[2] === '0' ? 'Passed' : `Exit ${codex[2]}`}`;
  const [, name = text, rest = ''] = /^(\S+)\s*([\s\S]*)$/.exec(text) ?? [];
  const what = rest.trim();
  const verbs: Record<string, string> = {
    Read: 'Read',
    Edit: 'Edited',
    MultiEdit: 'Edited',
    Write: 'Wrote',
    NotebookEdit: 'Edited',
    edit: 'Edited',
    Grep: 'Searched for',
    Glob: 'Looked for',
    LS: 'Listed',
    WebFetch: 'Fetched',
    WebSearch: 'Searched the web for',
    TodoWrite: 'Updated its plan',
    Task: 'Asked a helper:',
  };
  if (name === 'Bash') return `Ran: ${what}`;
  if (verbs[name]) return name === 'TodoWrite' ? verbs[name] : `${verbs[name]} ${what}`;
  const tool = name.replace(/^mcp__([^_]+)__/, '$1 ');
  return `Used ${tool}${what ? `: ${what}` : ''}`;
}

/** A log line with the run's worktree left out of its paths, which then read
 *  as the project's own (`src/forecast.py`). */
export function here(text: string, r: { worktree?: { path?: string } | null }) {
  const root = r.worktree?.path;
  if (!root) return text;
  const bare = root.replace(/^\/private/, '');
  return String(text).split(`/private${bare}/`).join('').split(`${bare}/`).join('');
}

/** A note of the run's own in a person's words, or null to leave it out. */
export function noteText(text: string): string | null {
  const t = String(text);
  let m: RegExpExecArray | null;
  if (/^Claude Code started|^Codex started/.test(t)) return null;
  if ((m = /^dispatched \S+ to (\S+) on (\S+)$/.exec(t))) return `Started ${m[1]} on the branch ${m[2]}`;
  if ((m = /^asked a person: The agent asks to use Bash: ([\s\S]*)$/.exec(t))) return `Asked to run ${m[1]}`;
  if ((m = /^asked a person: The agent asks to use (\S+): ([\s\S]*)$/.exec(t))) return `Asked to use ${m[1]}: ${m[2]}`;
  if ((m = /^(\S+): a person answered (\S+)$/.exec(t))) return `You answered ${m[2].replace(/-/g, ' ')} (${m[1]})`;
  if (/^review round (\d+): 0 finding\(s\), 0 blocking$/.test(t)) return 'Review found nothing to fix';
  if ((m = /^review round (\d+): (\d+) finding\(s\), (\d+) blocking$/.exec(t)))
    return `Review found ${m[2]}, ${m[3]} of them blocking`;
  if ((m = /^landed ([0-9a-f]{7})[0-9a-f]* on (\S+)$/.exec(t))) return `Landed ${m[1]} on ${m[2]}`;
  if (/^task closed; worktree removed$/.test(t)) return 'Done: the task is closed and its worktree removed';
  return t;
}

const LABELS: Record<string, string> = {
  system: 'Run',
  result: 'Finished',
  approval: 'Approval',
  error: 'Error',
  review: 'Review',
  verify: 'Verify',
  merge: 'Landing',
};
const TONES: Record<string, string> = {
  error: 'text-state-failed',
  review: 'text-state-working',
  verify: 'text-state-working',
  approval: 'text-state-waiting',
  merge: 'text-state-landing',
};
export const noteLabel = (kind: string) => LABELS[kind] ?? kind;
export const noteTone = (kind: string) => TONES[kind] ?? null;

/** A length of time in words: `45s`, `12m`, `1h 4m`. */
export function duration(ms: number) {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m`;
  return `${Math.floor(m / 60)}h ${m % 60}m`;
}

/** A count in few characters: `950`, `48k`, `1.2M`. */
export function compact(n: number) {
  if (n < 1000) return String(n);
  if (n < 1e6) return `${Math.round(n / 1000)}k`;
  return `${(n / 1e6).toFixed(1)}M`;
}

export const clock = (ms?: number) =>
  ms ? new Date(ms).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : '';

export const ago = (ms?: number) => {
  if (!ms) return '';
  const m = Math.round((Date.now() - ms) / 60000);
  return m < 1 ? 'now' : m < 60 ? `${m}m ago` : m < 1440 ? `${Math.round(m / 60)}h ago` : `${Math.round(m / 1440)}d ago`;
};
