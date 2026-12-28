// Which rows a windowed list of tab stops draws beyond those on screen. No
// React, so `window.test.mjs` runs on Node.

/** `drawn` (row numbers, ascending) and the rows Tab may go to from outside or
 *  from `focused` (-1 for none): the list's ends, that row and its neighbours. */
export function withTabStops(drawn: number[], focused: number, count: number): number[] {
  const stops = focused < 0 ? [0, count - 1] : [0, focused - 1, focused, focused + 1, count - 1];
  const more = stops.filter((i) => i >= 0 && i < count && !drawn.includes(i));
  return more.length === 0 ? drawn : [...new Set([...drawn, ...more])].sort((a, b) => a - b);
}
