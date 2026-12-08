// The property controls' data, with no React and no imports: option lists,
// the fallbacks that read today's task fields, estimate scales and due dates.
// Kept import-free so `node --test` runs model.test.mjs against it as is.
//
// Every picker takes its options as a prop. Until the core has a people
// directory (C1), a label registry (D1) and cycles (H1), the `…FromTasks`
// helpers derive the lists from what tasks already carry; when those land, the
// caller passes the core's records instead and nothing here changes.

/** One choice in a picker. `value` is what the core stores. */
export interface PropertyOption {
  value: string;
  label: string;
  /** Extra words the search matches (an email, a handle, an old name). */
  keywords?: string[];
  /** A dot colour (labels, projects) as any CSS colour. */
  color?: string;
  /** A second, muted line of text on the right (a date range, a count). */
  detail?: string;
  /** A digit key that picks it while the search is empty (Linear: `1`–`9`, `0`). */
  shortcut?: string;
  /** A group heading the option sits under. */
  group?: string;
  disabled?: boolean;
}

/** The "none" value every single-select picker offers first. */
export const NONE = '';

// ---------------------------------------------------------------- status

/** Linear's workflow order, then Dispatch's own states, as the board orders them. */
export const STATUS_ORDER = [
  'triage',
  'backlog',
  'todo',
  'draft',
  'ready',
  'in-progress',
  'working',
  'review',
  'done',
  'landed',
  'canceled',
  'dropped',
];

/** Linear's default workflow, for a project that names no statuses. */
export const DEFAULT_STATUSES = ['backlog', 'todo', 'in-progress', 'review', 'done', 'canceled'];

const STATUS_NAMES: Record<string, string> = {
  triage: 'Triage',
  backlog: 'Backlog',
  todo: 'Todo',
  draft: 'Draft',
  ready: 'Ready',
  'in-progress': 'In progress',
  working: 'Working',
  review: 'In review',
  done: 'Done',
  landed: 'Landed',
  canceled: 'Canceled',
  dropped: 'Dropped',
};

/** Linear's status categories: searchable (`started` finds In progress and In review). */
const STATUS_CATEGORY: Record<string, string> = {
  triage: 'Triage',
  backlog: 'Backlog',
  todo: 'Unstarted',
  draft: 'Unstarted',
  ready: 'Unstarted',
  'in-progress': 'Started',
  working: 'Started',
  review: 'Started',
  done: 'Completed',
  landed: 'Completed',
  canceled: 'Canceled',
  dropped: 'Canceled',
};

export const statusName = (s: string) =>
  STATUS_NAMES[s] ?? (s ? s[0].toUpperCase() + s.slice(1).replace(/-/g, ' ') : 'No status');

/** The status options for a project's statuses (or the default workflow),
 * in board order, numbered `1`… for the digit keys. */
export function statusOptions(statuses?: readonly string[]): PropertyOption[] {
  const list = statuses?.length ? [...statuses] : [...DEFAULT_STATUSES];
  list.sort((a, b) => rank(STATUS_ORDER, a) - rank(STATUS_ORDER, b));
  return numbered(
    list.map((s) => ({ value: s, label: statusName(s), keywords: [s, STATUS_CATEGORY[s] ?? ''] }))
  );
}

// ---------------------------------------------------------------- priority

export const PRIORITY_ORDER = ['none', 'urgent', 'high', 'medium', 'low'];

const PRIORITY_NAMES: Record<string, string> = {
  none: 'No priority',
  urgent: 'Urgent',
  high: 'High',
  medium: 'Medium',
  low: 'Low',
};

export const priorityName = (p?: string | null) => PRIORITY_NAMES[p || 'none'] ?? String(p);

/** Linear's priority menu: No priority `0`, Urgent `1` … Low `4`. */
export function priorityOptions(): PropertyOption[] {
  return PRIORITY_ORDER.map((p, i) => ({
    value: p,
    label: priorityName(p),
    keywords: [p, `p${i}`],
    shortcut: String(i),
  }));
}

// ---------------------------------------------------------------- people

/** `human:wyat` → `wyat`; anything else as is. */
export const personName = (address: string) => address.replace(/^(human|agent):/, '') || address;

export const isAgent = (address: string) => address.startsWith('agent:');

/** Initials for an avatar: `wyat` → `W`, `ada lovelace` → `AL`. */
export function initials(name: string) {
  const parts = name.trim().split(/[\s._-]+/).filter(Boolean);
  if (!parts.length) return '?';
  return (parts.length > 1 ? parts[0][0] + parts[parts.length - 1][0] : parts[0][0]).toUpperCase();
}

/** Assignees until the people directory (C1): every address tasks are
 * assigned to, plus any extra addresses (teammates, the viewer), sorted by
 * name with the viewer first. */
export function peopleFromTasks(
  tasks: readonly { fields: Record<string, unknown> }[],
  extra: readonly string[] = [],
  me?: string
): PropertyOption[] {
  const seen = new Set<string>();
  for (const t of tasks) {
    for (const key of ['assignee', 'creator']) {
      const a = t.fields[key];
      if (typeof a === 'string' && a && a !== 'none') seen.add(a);
    }
  }
  for (const a of extra) if (a) seen.add(a);
  if (me) seen.add(me);
  return [...seen]
    .map((a) => ({
      value: a,
      label: personName(a),
      keywords: [a],
      group: isAgent(a) ? 'Agents' : 'People',
    }))
    .sort((a, b) => Number(b.value === me) - Number(a.value === me) || a.label.localeCompare(b.label));
}

// ---------------------------------------------------------------- labels

/** Labels until the registry (D1): every label tasks carry, by how often it
 * is used, with its colour from `color` (the caller's `labelColor`). */
export function labelsFromTasks(
  tasks: readonly { fields: Record<string, unknown> }[],
  color?: (name: string) => string
): PropertyOption[] {
  const count = new Map<string, number>();
  for (const t of tasks) {
    const ls = t.fields.labels;
    if (Array.isArray(ls)) for (const l of ls) if (typeof l === 'string' && l) count.set(l, (count.get(l) ?? 0) + 1);
  }
  return [...count]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([l]) => ({ value: l, label: l, color: color?.(l) }));
}

/** Toggle one value in a multi-select's list, keeping the list's order. */
export function toggle(list: readonly string[], value: string): string[] {
  return list.includes(value) ? list.filter((v) => v !== value) : [...list, value];
}

// ---------------------------------------------------------------- estimate

export type EstimateScale = 'linear' | 'exponential' | 'fibonacci' | 'tshirt';

const SCALES: Record<EstimateScale, number[]> = {
  linear: [1, 2, 3, 4, 5],
  exponential: [1, 2, 4, 8, 16],
  fibonacci: [1, 2, 3, 5, 8],
  tshirt: [1, 2, 3, 5, 8],
};
const TSHIRT = ['XS', 'S', 'M', 'L', 'XL'];

export function estimateName(points: number | null | undefined, scale: EstimateScale = 'fibonacci') {
  if (points == null || !Number.isFinite(points)) return 'No estimate';
  if (scale === 'tshirt') {
    const i = SCALES.tshirt.indexOf(points);
    if (i >= 0) return TSHIRT[i];
  }
  return `${points} ${points === 1 ? 'point' : 'points'}`;
}

/** Linear's estimate menu for a scale: No estimate `0`, then the points `1`…. */
export function estimateOptions(scale: EstimateScale = 'fibonacci'): PropertyOption[] {
  return [
    { value: NONE, label: 'No estimate', shortcut: '0' },
    ...SCALES[scale].map((n, i) => ({
      value: String(n),
      label: estimateName(n, scale),
      keywords: [String(n)],
      shortcut: String(i + 1),
    })),
  ];
}

// ---------------------------------------------------------------- dates

/** A day as the core stores it: `YYYY-MM-DD`, local time. */
export function isoDay(d: Date) {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** `YYYY-MM-DD` → a local Date at midnight, or null. */
export function fromIsoDay(s?: string | null): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s ?? '');
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return Number.isNaN(d.getTime()) ? null : d;
}

export const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());

const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

/** The next `weekday` (0 = Sunday) after today; a week out if today is it. */
function nextWeekday(today: Date, weekday: number) {
  const diff = (weekday - today.getDay() + 7) % 7 || 7;
  return addDays(today, diff);
}

/** Linear's quick due dates, from `today`. */
export function dueQuickPicks(today = new Date()): { label: string; day: string }[] {
  const t = startOfDay(today);
  const friday = t.getDay() === 5 ? t : nextWeekday(t, 5);
  return [
    { label: 'Today', day: isoDay(t) },
    { label: 'Tomorrow', day: isoDay(addDays(t, 1)) },
    { label: 'End of this week', day: isoDay(friday) },
    { label: 'In one week', day: isoDay(addDays(t, 7)) },
    { label: 'In two weeks', day: isoDay(addDays(t, 14)) },
    { label: 'In one month', day: isoDay(new Date(t.getFullYear(), t.getMonth() + 1, t.getDate())) },
  ];
}

/** What someone types into a date picker → a day, or null. Understands
 * `today`, `tomorrow`, `yesterday`, weekdays (`fri`, `next monday`),
 * `3d` / `in 3 days` / `2w` / `1m`, `dec 20` / `20 dec`, `12/20`, and ISO. */
export function parseDay(input: string, today = new Date()): string | null {
  const t = startOfDay(today);
  const s = input.trim().toLowerCase().replace(/\s+/g, ' ');
  if (!s) return null;
  if (s === 'today' || s === 'tod') return isoDay(t);
  if (s === 'tomorrow' || s === 'tom' || s === 'tmr') return isoDay(addDays(t, 1));
  if (s === 'yesterday') return isoDay(addDays(t, -1));
  const iso = fromIsoDay(s);
  if (iso && /^\d{4}-\d{2}-\d{2}$/.test(s)) return isoDay(iso);
  const rel = /^(?:in )?(\d{1,3}) ?(d|day|days|w|wk|week|weeks|m|mo|month|months)$/.exec(s);
  if (rel) {
    const n = Number(rel[1]);
    const u = rel[2][0];
    if (u === 'd') return isoDay(addDays(t, n));
    if (u === 'w') return isoDay(addDays(t, n * 7));
    return isoDay(new Date(t.getFullYear(), t.getMonth() + n, t.getDate()));
  }
  const wd = /^(?:next )?([a-z]{3,9})$/.exec(s);
  if (wd) {
    const i = WEEKDAYS.findIndex((w) => w.startsWith(wd[1]));
    if (i >= 0 && wd[1].length >= 3) return isoDay(nextWeekday(t, i));
  }
  const md =
    /^([a-z]{3,9}) (\d{1,2})(?:,? (\d{4}))?$/.exec(s) ?? /^(\d{1,2}) ([a-z]{3,9})(?: (\d{4}))?$/.exec(s);
  if (md) {
    const [name, day] = /^\d/.test(md[1]) ? [md[2], md[1]] : [md[1], md[2]];
    const mi = MONTHS.findIndex((m) => name.startsWith(m));
    if (mi >= 0) return future(t, mi, Number(day), md[3]);
  }
  const slash = /^(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?$/.exec(s);
  if (slash) {
    const y = slash[3] ? (slash[3].length === 2 ? `20${slash[3]}` : slash[3]) : undefined;
    return future(t, Number(slash[1]) - 1, Number(slash[2]), y);
  }
  return null;
}

/** A month and day: this year, or next year when it has passed (no year given). */
function future(today: Date, month: number, day: number, year?: string) {
  if (month < 0 || month > 11 || day < 1 || day > 31) return null;
  let d = new Date(year ? Number(year) : today.getFullYear(), month, day);
  if (d.getMonth() !== month) return null;
  if (!year && d < today) d = new Date(today.getFullYear() + 1, month, day);
  return isoDay(d);
}

/** A day for a chip: `Today`, `Tomorrow`, `Yesterday`, `Fri`, `Dec 20`, `Dec 20, 2027`. */
export function dayName(day?: string | null, today = new Date()): string {
  const d = fromIsoDay(day);
  if (!d) return 'No date';
  const t = startOfDay(today);
  const diff = Math.round((d.getTime() - t.getTime()) / 86_400_000);
  if (diff === 0) return 'Today';
  if (diff === 1) return 'Tomorrow';
  if (diff === -1) return 'Yesterday';
  const mon = MONTHS[d.getMonth()];
  const short = `${mon[0].toUpperCase()}${mon.slice(1)} ${d.getDate()}`;
  if (diff > 1 && diff < 7) return WEEKDAYS[d.getDay()].slice(0, 3).replace(/^./, (c) => c.toUpperCase());
  return d.getFullYear() === t.getFullYear() ? short : `${short}, ${d.getFullYear()}`;
}

/** Whether a due day has passed (`overdue`) or is within two days (`soon`). */
export function dueState(day?: string | null, today = new Date()): 'overdue' | 'soon' | 'later' | 'none' {
  const d = fromIsoDay(day);
  if (!d) return 'none';
  const diff = Math.round((d.getTime() - startOfDay(today).getTime()) / 86_400_000);
  return diff < 0 ? 'overdue' : diff <= 2 ? 'soon' : 'later';
}

/** The weeks of a month grid, Monday first, each day as a Date (leading and
 * trailing days from the neighbouring months included). */
export function monthGrid(year: number, month: number): Date[][] {
  const first = new Date(year, month, 1);
  const lead = (first.getDay() + 6) % 7;
  const start = addDays(first, -lead);
  const weeks: Date[][] = [];
  for (let w = 0; w < 6; w++) {
    const week = Array.from({ length: 7 }, (_, i) => addDays(start, w * 7 + i));
    if (w > 3 && week[0].getMonth() !== month) break;
    weeks.push(week);
  }
  return weeks;
}

// ---------------------------------------------------------------- matching

/** Whether an option matches a search: every word is a prefix of a word in
 * its label or keywords, or a substring of the label (`prog` → In progress). */
export function matches(option: PropertyOption, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  const hay = [option.label, ...(option.keywords ?? [])].join(' ').toLowerCase();
  return q.split(/\s+/).every((w) => hay.includes(w));
}

/** The option a digit key picks while the search is empty. */
export const byShortcut = (options: readonly PropertyOption[], key: string) =>
  options.find((o) => o.shortcut === key && !o.disabled);

// ---------------------------------------------------------------- helpers

const rank = (order: string[], v: string) => {
  const i = order.indexOf(v);
  return i < 0 ? order.length : i;
};

/** Number options `1`–`9` (then none) for the digit keys. */
function numbered(options: PropertyOption[]): PropertyOption[] {
  return options.map((o, i) => (i < 9 ? { ...o, shortcut: String(i + 1) } : o));
}
