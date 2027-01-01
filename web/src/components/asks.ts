// An ask (a gate or a question waiting on the person) in plain words: a title
// that is the question (`Search Linear?`), one line of what it will do
// (`Looks for “in progress” in Intranet`), and the raw request for a Details
// disclosure. No tool names, no JSON, no ids up front. An agent out of usage
// is one too: `Out of usage. Resets 4 PM.`, Try again. So is a teammate's agent
// that wants to reach one of yours. Pure, for node --test.

import { type Limit, outOfUsageWords } from '../lib/usage.ts';
import { connectionTitle, type Shown } from './connections.ts';

export type AskItem = {
  kind: string;
  gateType?: string | null;
  choices: string[];
  asked?: { tool?: string | null; text: string } | null;
  /** For `usage-limit`: when it resets, from its run or the Overseer's conversation. */
  limit?: Limit | null;
  /** For `connection`: who asks, for which agent, and what they wrote. */
  connection?: Shown | null;
};

export type AskView = {
  title: string;
  /** What it will do, one line; null when the title says it all. */
  line: string | null;
  /** Whether `line` is a command or path, shown in code. */
  code: boolean;
  /** The request as asked, for Details; null when there is nothing more. */
  raw: string | null;
};

/** Whether an item is an ask: something the person answers to let work go on. */
export const isAsk = (it: { kind: string }) =>
  it.kind === 'gate' || it.kind === 'proposal' || it.kind === 'question' || it.kind === 'usage-limit' || it.kind === 'connection';

/** Whether the Overseer asks for an action of its own: a start, a new task, a
 *  merge. Its gate holds the action whole (`gate.get`). */
export const isOverseerAction = (it: { kind: string; gateType?: string | null }) =>
  it.kind === 'proposal' || it.gateType === 'overseer-action';

const SERVERS: Record<string, string> = {
  linear: 'Linear',
  github: 'GitHub',
  slack: 'Slack',
  dispatch: 'Dispatch',
  posthog: 'PostHog',
  notion: 'Notion',
  figma: 'Figma',
  sentry: 'Sentry',
  context7: 'the docs',
  canva: 'Canva',
};

const ID = /\b(?:[a-z]{1,2}-[0-9a-f]{6,}|rq-[0-9a-f]{8,})\b/g;
const noIds = (s: string) =>
  s
    .replace(/\s*\((?:[a-z]{1,2})-[0-9a-f]{6,}\)/g, '')
    .replace(ID, '')
    .replace(/\s{2,}/g, ' ')
    .trim();

const cap = (s: string) => (s[0]?.toUpperCase() ?? '') + s.slice(1);
const cut = (s: string, n = 140) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);
const file = (p: string) => p.replace(/[\\/]+$/, '').split(/[\\/]/).pop() || p;

/** A tool's input as fields: JSON when it parses, else the `"key": "value"`
 *  pairs a cut-off JSON still shows. Null when the text is not JSON. */
export function fieldsOf(text: string): Record<string, unknown> | null {
  const t = text.trim();
  if (!t.startsWith('{')) return null;
  try {
    const v = JSON.parse(t);
    return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
  } catch {
    const out: Record<string, unknown> = {};
    for (const m of t.matchAll(/"(\w+)"\s*:\s*(?:"((?:[^"\\]|\\.)*)"|(-?\d+(?:\.\d+)?|true|false))/g))
      out[m[1]] = m[2] !== undefined ? m[2].replace(/\\(.)/g, '$1') : m[3];
    return Object.keys(out).length > 0 ? out : null;
  }
}

const str = (f: Record<string, unknown>, ...keys: string[]) => {
  for (const k of keys) {
    const v = f[k];
    if (typeof v === 'string' && v.trim() !== '') return v.trim();
  }
  return null;
};

/** The first named field with words in it, and which it was. */
const pick = (f: Record<string, unknown>, used: Set<string>, ...keys: string[]) => {
  for (const k of keys) {
    const v = str(f, k);
    if (v) {
      used.add(k);
      return v;
    }
  }
  return null;
};

/** What a tool's fields say it will do, in one line: `Looks for “x” in
 *  Intranet`. Fields it leaves out are counted, so an approval never hides
 *  them silently: `… · 2 more in Details`. */
function doing(f: Record<string, unknown>): string | null {
  const used = new Set<string>();
  const q = pick(f, used, 'query', 'search', 'q', 'term', 'pattern');
  const title = q ? null : pick(f, used, 'title', 'name', 'subject');
  const where = pick(f, used, 'team', 'teamName', 'project', 'projectName', 'repo', 'channel', 'state', 'status');
  const parts: string[] = [];
  if (q) parts.push(`Looks for “${cut(q, 60)}”`);
  else if (title) parts.push(`“${cut(title, 80)}”`);
  if (where) parts.push(parts.length > 0 ? `in ${where}` : cap(`in ${where}`));
  if (parts.length === 0) {
    const body = pick(f, used, 'body', 'text', 'message', 'description', 'content', 'comment');
    if (body) parts.push(`“${cut(body.replace(/\s+/g, ' '), 100)}”`);
  }
  if (parts.length === 0) {
    const at = pick(f, used, 'url', 'path', 'file_path', 'id', 'issueId', 'key');
    if (at) parts.push(noIds(at) || at);
  }
  const s = noIds(parts.join(' '));
  const more = Object.keys(f).filter((k) => !used.has(k) && f[k] !== null && f[k] !== '').length;
  const tail = more > 0 ? `${more} more in Details` : '';
  return [s, tail].filter(Boolean).join(' · ') || null;
}

// Words in a tool's name that change or send something: a second one means
// the name is said as written.
const VERB = /^(create|update|edit|save|change|move|assign|rename|delete|remove|archive|close|drop|cancel|send|exec|execute|write|merge|push|deploy|publish|revoke|grant|invite|transfer|pay)$/;

/** An MCP tool's question: `mcp__linear__search_issues` → `Search Linear?`. */
function mcpTitle(server: string, tool: string): string {
  const key = server.toLowerCase();
  // Own keys only: a server named `constructor` is said as written.
  const name = Object.hasOwn(SERVERS, key) ? SERVERS[key] : cap(server.replace(/[-_]+/g, ' '));
  const [verb = '', ...rest] = tool.toLowerCase().split(/[_\-.]+/).filter(Boolean);
  const noun = rest.join(' ').replace(/s$/, '');
  const thing = noun ? `${name} ${noun}` : name;
  // A name with a second verb in it (`read_and_delete`) is said as written,
  // never as the gentler of the two.
  if (rest.some((w) => VERB.test(w))) return `${cap([verb, ...rest].join(' '))} in ${name}?`;
  if (/^(search|find|query|lookup)$/.test(verb)) return `Search ${name}?`;
  if (/^(list|get|read|fetch|view|show|retrieve)$/.test(verb)) return `Read from ${name}?`;
  if (/^(create|add|new|open|start|dispatch)$/.test(verb)) return `Create a ${thing}?`;
  if (/^(update|edit|set|save|change|move|assign|rename)$/.test(verb)) return `Change a ${thing}?`;
  if (/^(delete|remove|archive|close|drop|cancel)$/.test(verb)) return `Delete a ${thing}?`;
  if (/^(send|post|comment|reply|message|notify)$/.test(verb)) return `Post to ${name}?`;
  const words = [verb, ...rest].join(' ');
  return words ? `${cap(words)} in ${name}?` : `Use ${name}?`;
}

/** An ask as the person reads it. */
export function askView(it: AskItem): AskView {
  if (it.kind === 'usage-limit') return { title: outOfUsageWords(it.limit), line: null, code: false, raw: null };
  if (it.kind === 'connection') {
    const c = it.connection;
    if (!c) return { title: 'Let a teammate’s agent talk to yours?', line: null, code: false, raw: null };
    // The card shows every message whole; this is a notification's one line.
    const first = (c.messages[0] ?? '').replace(/\s+/g, ' ').trim();
    const more = c.messages.length > 1 ? ` · ${c.messages.length - 1} more` : '';
    return { title: connectionTitle(c), line: first ? `“${cut(first)}”${more}` : null, code: false, raw: null };
  }
  const tool = it.asked?.tool?.trim() || null;
  const text = (it.asked?.text ?? '').trim();
  const raw = [tool, text].filter(Boolean).join('\n') || null;
  if (it.kind === 'question' || !tool) {
    const said = noIds(text);
    if (said === '') return { title: it.kind === 'question' ? 'A question for you' : 'Allow this?', line: null, code: false, raw };
    // A long question: its first sentence is the title, the rest the line.
    const first = /^(.{8,140}?[.?!])\s+(.+)$/s.exec(said);
    if (said.length > 140 && first) return { title: first[1], line: cut(first[2].replace(/\s+/g, ' ')), code: false, raw };
    return { title: cut(said, 200), line: null, code: false, raw: said.length > 200 ? raw : null };
  }
  const f = fieldsOf(text);
  switch (tool) {
    case 'Bash':
      return { title: 'Run a command?', line: text || null, code: true, raw: null };
    case 'Edit':
    case 'MultiEdit':
    case 'NotebookEdit':
      return { title: text ? `Edit ${file(text)}?` : 'Edit a file?', line: text || null, code: true, raw: null };
    case 'Write':
      return { title: text ? `Write ${file(text)}?` : 'Write a file?', line: text || null, code: true, raw: null };
    case 'Read':
      return { title: text ? `Read ${file(text)}?` : 'Read a file?', line: text || null, code: true, raw: null };
    case 'WebFetch': {
      let host: string | null = null;
      try {
        host = new URL(text).hostname || null;
      } catch {}
      return { title: host ? `Open ${host}?` : 'Open a web page?', line: text || null, code: false, raw: null };
    }
    case 'WebSearch':
      return { title: 'Search the web?', line: text ? `Looks for “${cut(f ? (str(f, 'query') ?? text) : text, 80)}”` : null, code: false, raw };
  }
  const mcp = /^mcp__(.+?)__(.+)$/.exec(tool);
  const title = mcp ? mcpTitle(mcp[1], mcp[2]) : `Use ${cap(tool.replace(/[_-]+/g, ' '))}?`;
  const line = f ? doing(f) : text ? cut(noIds(text)) : null;
  return { title, line, code: false, raw };
}

/** A choice as an ask's button says it. */
export function askChoiceLabel(c: string): string {
  if (c === 'approve' || c === 'allow') return 'Allow';
  if (c === 'approve-session') return 'Allow for this session';
  if (c === 'deny') return 'Deny';
  if (c === 'reply') return 'Reply';
  if (c === 'retry') return 'Try again';
  if (c === 'stop') return 'Leave stopped';
  return cap(c.replace(/[-_]/g, ' '));
}

/** The order an ask's buttons go in: allow first, deny last. */
export function askChoices(choices: readonly string[]): string[] {
  const rank = (c: string) => (c === 'approve' || c === 'allow' ? 0 : c === 'deny' ? 2 : c === 'dismiss' ? 3 : 1);
  return choices.filter((c) => c !== 'dismiss').sort((a, b) => rank(a) - rank(b));
}

/** One field of a tool's request, as Details lists it. */
export type AskField = { key: string; value: string };

/** Whether a JSON text parses whole (not cut short by the core's summary). */
const whole = (t: string) => {
  try {
    JSON.parse(t);
    return true;
  } catch {
    return false;
  }
};

const valueOf = (x: unknown) => (typeof x === 'string' ? x : (JSON.stringify(x, null, 2) ?? String(x)));

/** What an action of the Overseer's sets, each field of it; one left null is
 *  not set. None means there is nothing to approve it by. */
export const actionFields = (input?: Record<string, unknown> | null): AskField[] =>
  Object.entries(input ?? {})
    .filter(([, x]) => x !== null)
    .map(([key, x]) => ({ key, value: x === '' ? '(empty)' : valueOf(x) }));

/** A gate's whole request for Details: the tool and every field, nested ones
 *  as indented JSON, and `open` when the card's words leave anything out (a
 *  field they do not say, a nested value, an id, a request cut short), so the
 *  person sees all of it before Allow. `input` is the gate's own input when
 *  read (`gate.get`); without it, the item's summary. Null for a question. */
export function askDetails(
  it: AskItem,
  v: Pick<AskView, 'title' | 'line'>,
  input?: Record<string, unknown> | null
): { fields: AskField[]; open: boolean } | null {
  const tool = it.asked?.tool?.trim() || null;
  if (isOverseerAction(it)) {
    // Always open: the title is a summary, and a yes covers every field.
    const fields = actionFields(input);
    return fields.length === 0 ? null : { fields, open: true };
  }
  if (it.kind === 'question' || !tool) return null;
  const text = (it.asked?.text ?? '').trim();
  const f: Record<string, unknown> = input ?? fieldsOf(text) ?? (text ? { request: text } : {});
  const cutShort = !input && (text.endsWith('…') || (text.startsWith('{') && !whole(text)));
  const seen = `${v.title} ${v.line ?? ''}`;
  const said = (x: unknown) =>
    (typeof x === 'string' || typeof x === 'number' || typeof x === 'boolean') &&
    (String(x).trim() === '' || seen.includes(String(x).trim()));
  const fields = [
    { key: 'tool', value: tool },
    ...Object.entries(f).map(([key, x]) => ({
      key,
      value: valueOf(x),
    })),
  ];
  return { fields, open: cutShort || Object.values(f).some((x) => x !== null && !said(x)) };
}
