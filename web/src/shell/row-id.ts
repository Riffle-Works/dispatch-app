// How wide the lists' id column is: the longest task key there is, so a list
// of `APP-39`s wastes no room and no `AUDIO-1204` is cut. One width for every list.
import { useLayoutEffect } from 'react';

import { type Task, useCore } from '@/core/store';

let last: { tasks: unknown; longest: number } = { tasks: undefined, longest: 0 };

/** Worked out once per task list, however often the store changes. */
function longestKey(tasks: unknown[] | undefined): number {
  if (last.tasks !== tasks) {
    let longest = 0;
    for (const t of (tasks ?? []) as Task[]) longest = Math.max(longest, t.key?.length ?? 0);
    last = { tasks, longest };
  }
  return last.longest;
}

/** Sets `--row-id`, which `ListRow` and the issue rows size their id by. */
export function useRowId() {
  const n = useCore((s) => longestKey(s.lists.tasks));
  useLayoutEffect(() => {
    // A key is capitals and digits, about 0.63em each; past 14 it is cut.
    if (n > 0) document.documentElement.style.setProperty('--row-id', `${Math.round(Math.min(n, 14) * 7.7 + 2)}px`);
  }, [n]);
}
