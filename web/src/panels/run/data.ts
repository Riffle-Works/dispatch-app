// What the run page reads beyond the store: the run's log (`run_log`, then
// each new entry from `core://runlog`) and its diff (`run.diff`, again whenever
// the run's state moves). Both keep showing the last data while reading again.
import { useEffect, useRef, useState } from 'react';

import { applyRunLog } from '@/core/runlog';
import { call, followRunLog, useCoreEvent } from '@/core/store';

import type { Entry } from './log';

/** The run's log, oldest first; null until the first read. The Tauri host
 *  follows it while shown (`followRunLog`) and sends each new entry alone; a
 *  host without `run_log` (the dev bridge) is read with `run.log` again on
 *  each `run.` event. */
export function useRunLog(id: string | undefined): Entry[] | null {
  const [log, setLog] = useState<{ id: string; entries: Entry[] | null } | null>(null);
  const [tick, setTick] = useState(0);
  const direct = useRef(false);
  useEffect(() => {
    if (!id) return;
    let live = true;
    const readDirect = () =>
      call('run.log', { run: id })
        .then((answer) => live && setLog({ id, entries: answer.entries as Entry[] }))
        .catch(() => {});
    if (direct.current) {
      readDirect();
      return () => {
        live = false;
      };
    }
    setLog((l) => (l?.id === id ? l : { id, entries: null }));
    const stop = followRunLog<Entry>(
      id,
      (msg) => setLog((l) => ({ id, entries: applyRunLog(l?.id === id ? l.entries : null, msg) })),
      () => {
        direct.current = true;
        readDirect();
      }
    );
    return () => {
      live = false;
      stop();
    };
  }, [id, tick]);
  useCoreEvent(['run.'], () => direct.current && setTick((n) => n + 1));
  return log && log.id === id ? log.entries : null;
}

export type DiffFile = {
  path: string;
  oldPath?: string | null;
  status: string;
  additions: number;
  deletions: number;
  binary: boolean;
  hunks: { header?: string; lines?: { kind: string; text?: string }[] }[];
};
export type DiffRead =
  | { state: 'reading'; files: DiffFile[] }
  | { state: 'ready'; files: DiffFile[]; truncated: boolean }
  | { state: 'error'; files: DiffFile[]; error: string };

/** The run's changes, read when asked for and again when its state moves. */
export function useDiff(id: string | undefined, state: string | undefined, want: boolean): DiffRead | null {
  const [diff, setDiff] = useState<{ id: string; read: DiffRead } | null>(null);
  useEffect(() => {
    if (!id || !want) return;
    let live = true;
    setDiff((d) => ({ id, read: { state: 'reading', files: d?.id === id ? d.read.files : [] } }));
    call('run.diff', { run: id })
      .then((a) => {
        const answer = a as unknown as { files?: DiffFile[]; truncated?: boolean };
        if (live) setDiff({ id, read: { state: 'ready', files: answer.files ?? [], truncated: !!answer.truncated } });
      })
      .catch((e) => live && setDiff({ id, read: { state: 'error', files: [], error: String(e) } }));
    return () => {
      live = false;
    };
  }, [id, state, want]);
  return diff && diff.id === id ? diff.read : null;
}
