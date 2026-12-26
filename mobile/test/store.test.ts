import { describe, expect, jest, test } from 'bun:test';

import type { Run } from '../src/core';
import { applyRunEvent, securityIssues } from '../src/runs';
import { type Disk, Store } from '../src/store';
import { missingTitles, sameRow, withTitles } from '../src/titles';

function memoryDisk(start: Record<string, string> = {}) {
  const files = new Map(Object.entries(start));
  const disk: Disk = {
    read: (key) => files.get(key) ?? null,
    write: (key, text) => {
      files.set(key, text);
    },
  };
  return { disk, files };
}

const run = (id: string, over: Partial<Run> = {}): Run => ({
  id,
  project: 'p-1',
  task: `t-${id}`,
  agent: 'claude',
  state: 'working',
  turns: 0,
  createdAtMs: 1,
  updatedAtMs: 1,
  ...over,
});

describe('the store', () => {
  test('draws the last launch’s data before any read', () => {
    const { disk } = memoryDisk({ 'mac/runs': JSON.stringify([run('a')]) });
    const store = new Store(disk);
    expect(store.get<Run[]>('mac/runs')?.[0]?.id).toBe('a');
  });

  test('a second reader joins the read in flight', async () => {
    const store = new Store();
    let calls = 0;
    const load = () => {
      calls++;
      return new Promise<number>((r) => setTimeout(() => r(7), 5));
    };
    const [a, b] = await Promise.all([
      store.load('k', load),
      store.load('k', load),
    ]);
    expect([a, b, calls]).toEqual([7, 7, 1]);
    expect(store.get('k')).toBe(7);
  });

  test('a change applied during a read is not undone by it', async () => {
    const store = new Store();
    store.set('k', 1);
    const read = store.load(
      'k',
      () => new Promise<number>((r) => setTimeout(() => r(2), 5))
    );
    store.set('k', 3);
    await read;
    expect(store.get('k')).toBe(3);
  });

  test('an update made during a read is made again on its answer', async () => {
    const store = new Store();
    store.set('k', ['old']);
    const read = store.load(
      'k',
      () => new Promise<string[]>((r) => setTimeout(() => r(['a', 'b']), 5))
    );
    const add = (l: string[]) => (l.includes('c') ? l : [...l, 'c']);
    expect(store.update('k', add)).toBe(true);
    expect(store.get<string[]>('k')).toEqual(['old', 'c']);
    await read;
    expect(store.get<string[]>('k')).toEqual(['a', 'b', 'c']);
  });

  test('a read that must see more does not join an older one', async () => {
    const store = new Store();
    let calls = 0;
    const load = () => {
      const n = ++calls;
      return new Promise<number>((r) => setTimeout(() => r(n), 5));
    };
    const first = store.load('k', load);
    const later = [store.load('k', load, 1), store.load('k', load, 1)];
    expect(await first).toBe(1);
    expect(await Promise.all(later)).toEqual([2, 2]);
    expect(store.get<number>('k')).toBe(2);
  });

  test('tells readers of a change, and writes it to disk on flush', () => {
    const { disk, files } = memoryDisk();
    const store = new Store(disk);
    let heard = 0;
    store.subscribe('k', () => heard++);
    store.set('k', { n: 1 });
    expect(heard).toBe(1);
    store.flush();
    expect(files.get('k')).toBe('{"n":1}');
  });

  test('writes soon after a first change, then no more than twice a minute', () => {
    jest.useFakeTimers();
    try {
      const { disk } = memoryDisk();
      let writes = 0;
      const store = new Store({ ...disk, write: () => void writes++ });
      store.set('k', 0);
      jest.advanceTimersByTime(1000);
      expect(writes).toBe(1);
      for (let i = 1; i <= 150; i++) {
        store.set('k', i);
        jest.advanceTimersByTime(1000);
      }
      expect(writes).toBeLessThanOrEqual(6);
      // Leaving the app: what waited is written now, and once.
      store.set('k', 'last');
      const before = writes;
      store.flush();
      store.flush();
      expect(writes).toBe(before + 1);
    } finally {
      jest.useRealTimers();
    }
  });

  test('a launch after a kill draws the last write, then what it reads', async () => {
    const { disk } = memoryDisk();
    const killed = new Store(disk);
    killed.set('k', 'written');
    killed.flush();
    killed.set('k', 'never written');
    const next = new Store(disk);
    expect(next.get<string>('k')).toBe('written');
    await next.load('k', () => Promise.resolve('read'));
    expect(next.get<string>('k')).toBe('read');
  });

  test('an unreadable file is no data, not a crash', () => {
    const { disk } = memoryDisk({ k: '{not json' });
    expect(new Store(disk).get('k')).toBeUndefined();
  });

  test('update leaves data it cannot change alone', () => {
    const store = new Store();
    expect(store.update('k', () => 1)).toBe(false);
    store.set('k', 1);
    expect(store.update<number>('k', () => undefined)).toBe(false);
    expect(store.update<number>('k', (n) => n + 1)).toBe(true);
    expect(store.get('k')).toBe(2);
  });
});

describe('a run event', () => {
  test('replaces the run with its id', () => {
    const runs = [run('a'), run('b')];
    const next = applyRunEvent(runs, {
      seq: 1,
      type: 'run.changed',
      run: run('b', { state: 'ready' }),
    });
    expect(next?.map((r) => r.state)).toEqual(['working', 'ready']);
  });

  test('puts a new run first, once however often it is applied', () => {
    const event = { seq: 1, type: 'run.started', run: run('c') };
    const once = applyRunEvent([run('a')], event) ?? [];
    const twice = applyRunEvent(once, event) ?? [];
    expect(twice.map((r) => r.id)).toEqual(['c', 'a']);
  });

  test('a security pass replaces only its run’s security', () => {
    const security = {
      status: 'done',
      findings: [
        { severity: 'critical', title: 't', file: 'a', line: 1, why: 'w', fix: 'f' },
        { severity: 'low', title: 't', file: 'a', line: 2, why: 'w', fix: 'f' },
      ],
    };
    const runs = [run('a'), run('b')];
    const next = applyRunEvent(runs, { seq: 1, type: 'run.security', run: 'b', security } as never) ?? [];
    expect(next[0]).toBe(runs[0]);
    expect(next[1]?.security).toEqual(security);
    expect(next[1]?.state).toBe('working');
    expect(applyRunEvent(runs, { seq: 2, type: 'run.security', run: 'z', security } as never)).toBe(runs);
  });

  test('a run’s security issues are the high and critical findings of a finished pass', () => {
    const f = (severity: string) => ({ severity, title: 't', file: 'a', line: 1, why: 'w', fix: 'f' });
    const findings = [f('critical'), f('high'), f('medium'), f('low')];
    expect(securityIssues(run('a', { security: { status: 'done', findings } }))).toBe(2);
    expect(securityIssues(run('a', { security: { status: 'running', findings } }))).toBe(0);
    expect(securityIssues(run('a', { security: null }))).toBe(0);
    expect(securityIssues(run('a'))).toBe(0);
  });

  test('without a run, asks for a read', () => {
    expect(applyRunEvent([run('a')], { seq: 1, type: 'run.changed' })).toBe(
      undefined
    );
  });
});

describe('titles', () => {
  test('asks only for tasks never seen, each once', () => {
    const runs = [run('a'), run('b'), run('c', { task: 't-a' })];
    expect(missingTitles(runs, { 'p-1/t-a': 'Known' })).toEqual([
      { project: 'p-1', task: 't-b' },
    ]);
  });

  test('a run never shows its task id while its title is unknown', () => {
    const [shown] = withTitles([run('a')], undefined, [
      { id: 'p-1', name: 'perf', path: '/x' },
    ]);
    expect(shown?.title).toBe('Untitled task');
    expect(shown?.projectName).toBe('perf');
    expect(withTitles([run('a')], undefined, [])[0]?.projectName).toBe('');
  });

  test('a row redraws only when what it shows changed', () => {
    const [a] = withTitles([run('a')], {}, []);
    const [b] = withTitles([run('a', { turns: 3 })], {}, []);
    const [c] = withTitles([run('a', { state: 'ready' })], {}, []);
    expect(sameRow(a!, b!)).toBe(true);
    expect(sameRow(a!, c!)).toBe(false);
  });
});
