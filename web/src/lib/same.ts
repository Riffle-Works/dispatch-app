// Comparing data the core sends, by contents: every answer and event is
// fresh JSON, so identity says nothing about whether anything changed.

/** Whether two JSON values are equal. */
export function sameJson(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const ka = Object.keys(a);
  if (ka.length !== Object.keys(b).length) return false;
  const ra = a as Record<string, unknown>;
  const rb = b as Record<string, unknown>;
  return ka.every((k) => Object.hasOwn(rb, k) && sameJson(ra[k], rb[k]));
}

/** `next`, with each value that equals `prev`'s under the same key swapped
 *  for `prev`'s object, so memo'd children given those values stay put. */
export function keepSame<K, V>(prev: ReadonlyMap<K, V>, next: Map<K, V>): Map<K, V> {
  for (const [k, v] of next) {
    const old = prev.get(k);
    if (old !== undefined && old !== v && sameJson(old, v)) next.set(k, old);
  }
  return next;
}
