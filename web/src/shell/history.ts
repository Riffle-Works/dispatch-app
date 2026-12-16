// Back and forward, like a browser: a list of places (a panel, its arguments,
// the task open over it) and where in it the window is. Pure, so it's tested
// on its own (`history.test.mjs`); `nav.ts` keeps the one the window uses.
import { sameJson } from '../lib/same.ts';

export type TaskRef = { project: string; id: string };
export type Place = { view: string; args: Record<string, unknown> | undefined; task: TaskRef | null };
export type History = { places: readonly Place[]; at: number };

/** The most places kept; the oldest go first. */
export const LIMIT = 100;

export const start = (place: Place): History => ({ places: [place], at: 0 });

export const here = (h: History): Place => h.places[h.at];

export const samePlace = (a: Place, b: Place): boolean =>
  a.view === b.view &&
  a.task?.project === b.task?.project &&
  a.task?.id === b.task?.id &&
  sameJson(a.args ?? {}, b.args ?? {});

/** Goes somewhere new: drops what was forward. Staying put changes nothing. */
export function go(h: History, place: Place): History {
  if (samePlace(here(h), place)) return h;
  const places = [...h.places.slice(0, h.at + 1), place].slice(-LIMIT);
  return { places, at: places.length - 1 };
}

/** Leaves the task open here (Esc on the modal): steps back when that is
 *  where it leads, so forward opens the task again; else replaces this place. */
export function closeTask(h: History): History {
  const cur = here(h);
  if (!cur.task) return h;
  const place = { ...cur, task: null };
  if (h.at > 0 && samePlace(h.places[h.at - 1], place)) return { ...h, at: h.at - 1 };
  const places = [...h.places];
  places[h.at] = place;
  return { places, at: h.at };
}

export const canBack = (h: History) => h.at > 0;
export const canForward = (h: History) => h.at < h.places.length - 1;

export const back = (h: History): History => (canBack(h) ? { ...h, at: h.at - 1 } : h);
export const forward = (h: History): History => (canForward(h) ? { ...h, at: h.at + 1 } : h);
