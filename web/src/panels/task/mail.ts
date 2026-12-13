// Which inbox items are about a task. Pure, so `mail.test.mjs` checks it.

type InboxItem = { message: unknown; delivery?: unknown };

/** Whether any string inside `v` (an object's values, an array's items)
 *  contains `id`. Walks the value instead of stringifying it. */
function holds(v: unknown, id: string): boolean {
  if (typeof v === 'string') return v.includes(id);
  if (Array.isArray(v)) return v.some((x) => holds(x, id));
  if (v && typeof v === 'object') return Object.values(v).some((x) => holds(x, id));
  return false;
}

/** Whether an inbox item mentions the task: in its body, its addresses or
 *  its structured data (a gate's or notice's), or its delivery's recipient. */
export function mentions(item: InboxItem, id: string): boolean {
  const m = (item.message ?? {}) as { body?: unknown; from?: unknown; to?: unknown; data?: unknown };
  const d = (item.delivery ?? {}) as { recipient?: unknown };
  return [m.body, m.from, m.to, d.recipient, m.data].some((v) => holds(v, id));
}
