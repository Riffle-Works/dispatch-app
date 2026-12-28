// Who the My week picker offers. Tasks name one person several ways (`ada` from
// an import, `human:ada` from a picker), so each person shows once, and none of
// your own names shows beside you. Pure, so `node --test` runs people.test.mjs.

const bare = (person: string) => person.replace(/^human:/, '');

/** `me` first, then the others by the name tasks use, each once; `chosen` is
 *  always in, under the exact name it was picked by. */
export function peopleOf(
  me: { person: string; names: readonly string[] } | null,
  others: readonly string[],
  chosen: string | null
): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  const add = (person: string | null, names: readonly string[] = []) => {
    if (!person || seen.has(bare(person))) return;
    out.push(person);
    for (const n of [person, ...names]) seen.add(bare(n));
  };
  if (chosen !== null && (!me || bare(chosen) !== bare(me.person))) {
    // Kept as picked, so the picker's value is one of its items.
    if (me) add(me.person, me.names.filter((n) => bare(n) !== bare(chosen)));
    add(chosen);
  } else add(me?.person ?? null, me?.names);
  for (const p of others) add(p);
  return out;
}
