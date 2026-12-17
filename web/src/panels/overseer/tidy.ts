// The conversation's lines with the core's bookkeeping folded in, before they
// become rows and message states. A tool call the policy refused or a person
// denied is no failure of the person's: the agent's error echo goes, and the
// refusal marks its call `refused` (a quiet "not allowed"). No tool line is
// ever deleted. A refusal marks the newest unmarked call with the same tool
// and the same input; when none matches exactly (the core's note names the
// tool but not yet its input), it stays a quiet line of its own. A failure
// the agent also said in its own words shows once, under the message.
// Pure, for node --test.
import { failureOf } from './turn.ts';

/** The line fields this reads (the core's `Line`). */
export type TidyLine = { n: number; role: string; text: string };

/** A refusal no call matched: role `refusal`, its text the tool's name. */
export type Tidied<L> = L & { refused?: boolean };

/** `<tool>[ <input>]: refused|denied, <why>`. */
const REFUSED = /^(?:System: )?(\S+)(?: (.+?))?: (?:refused|denied), /;
const DENIED = /^(?:System: )?\S+: a person answered deny$/;

/** A tool's name without its `mcp__<server>__`. */
const bare = (name: string) => name.replace(/^mcp__.+?__/, '');

/** A tool call's line: `<tool> <brief input>`, split. */
function callOf(l: TidyLine): { tool: string; input: string } | null {
  if (l.role !== 'tool' && !/^mcp__\w+ /.test(l.text)) return null;
  const m = /^(\S+)(?: ([\s\S]*))?$/.exec(l.text);
  return m ? { tool: bare(m[1]), input: (m[2] ?? '').trim() } : null;
}

/** The lines to show, in order. */
export function tidy<L extends TidyLine>(lines: readonly L[]): Tidied<L>[] {
  const out: Tidied<L>[] = [];
  // After each refusal or denial, the agent's next error line is its echo.
  let echo = 0;
  for (const l of lines) {
    if (l.role === 'user' || l.role === 'assistant') echo = 0;
    const r = l.role === 'system' ? REFUSED.exec(l.text) : null;
    if (r) {
      echo++;
      const tool = bare(r[1]);
      const input = r[2]?.trim() ?? null;
      const at =
        input === null
          ? -1
          : out.findLastIndex((o) => {
              const c = callOf(o);
              return c !== null && !o.refused && c.tool === tool && c.input === input;
            });
      if (at >= 0) out[at] = { ...out[at], refused: true };
      else out.push({ ...l, role: 'refusal', text: tool });
      continue;
    }
    // The note itself goes (`askNote`); its echo is dropped here.
    if (l.role === 'system' && DENIED.test(l.text)) echo++;
    if (l.role === 'error') {
      if (echo > 0) {
        echo--;
        continue;
      }
      // The agent's own words for this failure, just before it, go.
      const last = out.at(-1);
      if (last?.role === 'assistant' && failureOf(last.text).words === failureOf(l.text).words) out.pop();
    }
    out.push(l);
  }
  return out;
}
