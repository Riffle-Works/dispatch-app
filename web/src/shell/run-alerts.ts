// Which runs to tell the person about outside the window: one that is ready
// to merge, and one that failed. Each is said once; one that goes back to its
// agent and comes out again is news again. Pure, for node --test;
// `AskAlerts.tsx` does the telling.

export type RunItem = { item: string; kind: string; run?: string | null; atMs: number };
export type RunNews = { key: string; kind: 'ready' | 'failed'; title: string };
/** What the person wants to hear of, in Settings. */
export type RunKinds = Record<RunNews['kind'], boolean>;

/** The core's kinds of waiting item that are news here, in a title's words.
 *  (Out of usage is an ask: `isAsk`.) */
const TITLES: Record<string, [RunNews['kind'], string]> = {
  review: ['ready', 'Ready to merge'],
  pr: ['ready', 'Pull request open'],
  failed: ['failed', 'Run failed'],
  'checks-failed': ['failed', 'Checks failed'],
  unfinished: ['failed', 'Run not finished'],
  interrupted: ['failed', 'Run interrupted'],
};

/** An item as news, or null when it is not. One key per run and kind, so a
 *  ready run that then opens its pull request is one piece of news. */
export function runNews(it: RunItem): RunNews | null {
  if (!Object.hasOwn(TITLES, it.kind)) return null;
  const [kind, title] = TITLES[it.kind];
  return { key: `${kind}:${it.run ?? it.item}`, kind, title };
}

/** `now`: what waits; `at`: when each thing ever seen last happened. */
export type RunSeen = { ready: boolean; now: ReadonlySet<string>; at: ReadonlyMap<string, number> };
export const NO_RUNS_SEEN: RunSeen = { ready: false, now: new Set(), at: new Map() };

/** The runs to notify about now, and what is seen after. The first call only
 *  takes note. One that drops out of a read and is back unchanged (the core
 *  was slow to answer) is not news; one that happened again is. */
export function newRuns<T extends RunItem>(seen: RunSeen, items: readonly T[]): { notify: (T & { news: RunNews })[]; seen: RunSeen } {
  const now = new Set<string>();
  const at = new Map(seen.at);
  const notify: (T & { news: RunNews })[] = [];
  for (const it of items) {
    const news = runNews(it);
    if (!news || now.has(news.key)) continue;
    now.add(news.key);
    if (seen.ready && !seen.now.has(news.key) && seen.at.get(news.key) !== it.atMs) notify.push({ ...it, news });
    at.set(news.key, it.atMs);
  }
  return { notify, seen: { ready: true, now, at } };
}

/** One notification for all of them: the run's task when there is one, a
 *  count when several finished together. Null for none. */
export function runAlert(runs: readonly { news: RunNews; name: string; project: string | null }[]): { title: string; body: string } | null {
  const [one] = runs;
  if (!one) return null;
  if (runs.length === 1) return { title: one.news.title, body: [one.name, one.project].filter(Boolean).join('\n') };
  const ready = runs.filter((r) => r.news.kind === 'ready').length;
  const failed = runs.length - ready;
  return {
    title: `${runs.length} runs finished`,
    body: [ready > 0 && `${ready} ready`, failed > 0 && `${failed} failed`].filter(Boolean).join(' · '),
  };
}
