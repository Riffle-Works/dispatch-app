import { describe, expect, test } from 'bun:test';

import type { Attention, Run, Waiting } from '../src/core';
import {
  look,
  lookAtBrief,
  newsOf,
  notificationFor,
  parseSeen,
} from '../src/notify';

const MAC = "Ada's Mac";
const ALL = { waiting: true, failed: true, ready: true };

function waiting(over: Partial<Waiting> = {}): Waiting {
  return {
    item: 'm-1',
    kind: 'gate',
    project: 'p-1',
    task: 't-1',
    run: 'r-7',
    gateType: 'tool-approval',
    todo: 'Run r-7 waits on you.',
    choices: ['approve', 'deny'],
    method: 'gate.answer',
    asked: { source: 'run', tool: 'Bash', text: 'rm -rf build' },
    atMs: 1_000,
    ...over,
  };
}

function run(id: string, over: Partial<Run> = {}): Run {
  return {
    id,
    project: 'p-1',
    task: `t-${id}`,
    agent: 'claude',
    state: 'working',
    turns: 1,
    createdAtMs: 1_000,
    updatedAtMs: 2_000,
    ...over,
  };
}

const attention = (...items: Waiting[]): Attention => ({ items, reviews: [] });

describe('news', () => {
  test('the first look at a Mac announces nothing', () => {
    const l = look(
      null,
      attention(waiting()),
      [run('a', { state: 'failed' })],
      ALL
    );
    expect(l.news).toEqual([]);
    expect(l.seen.length).toBe(2);
    expect(l.badge).toBe(1);
  });

  test('a new attention item is news once', () => {
    const first = look([], attention(waiting()), [], ALL);
    expect(first.news.map((n) => [n.kind, n.title])).toEqual([
      ['waiting', 'Allow Bash?'],
    ]);
    const again = look(first.seen, attention(waiting()), [], ALL);
    expect(again.news).toEqual([]);
  });

  test('a failed run seen as an item and as a run buzzes once', () => {
    const item = waiting({ item: 'r-9', kind: 'failed', run: 'r-9' });
    const news = newsOf(attention(item), [run('r-9', { state: 'failed' })]);
    expect(news.map((n) => n.key)).toEqual(['run-failed:r-9']);
    expect(news[0]?.title).toBe('Run failed');
  });

  test('a security item is news with its run’s count', () => {
    const f = (severity: string) => ({ severity, title: 't', file: 'a', line: 1, why: 'w', fix: 'f' });
    const item = waiting({ item: 'r-9', kind: 'security', run: 'r-9', choices: ['send-back', 'dismiss'] });
    const flagged = run('r-9', { state: 'ready', security: { status: 'done', findings: [f('high'), f('critical'), f('low')] } });
    const news = newsOf(attention(item), [flagged]);
    expect(news.map((n) => [n.kind, n.title])).toEqual([
      ['waiting', '2 security issues'],
      ['ready', 'Ready to merge'],
    ]);
  });

  test('runs that fail or become ready are news; live ones are not', () => {
    const before = look([], attention(), [run('a'), run('b')], ALL);
    const after = look(
      before.seen,
      attention(),
      [
        run('a', { state: 'checks-failed' }),
        run('b', { state: 'ready' }),
        run('c'),
      ],
      ALL
    );
    expect(after.news.map((n) => [n.kind, n.title, n.run])).toEqual([
      ['failed', 'Checks failed', 'a'],
      ['ready', 'Ready to merge', 'b'],
    ]);
  });

  test('a run that fails, is fixed and fails again is news both times', () => {
    const failed = [run('a', { state: 'failed' })];
    const one = look([], attention(), failed, ALL);
    const fixing = look(
      one.seen,
      attention(),
      [run('a', { state: 'fixing' })],
      ALL
    );
    const two = look(fixing.seen, attention(), failed, ALL);
    expect(one.news.length).toBe(1);
    expect(two.news.length).toBe(1);
  });

  test('kinds turned off are left out but still remembered', () => {
    const l = look([], attention(waiting()), [run('a', { state: 'ready' })], {
      waiting: true,
      failed: true,
      ready: false,
    });
    expect(l.news.map((n) => n.kind)).toEqual(['waiting']);
    expect(l.seen).toContain('run-ready:a');
  });

  test('the badge counts what waits on you', () => {
    const l = look([], attention(waiting(), waiting({ item: 'm-2' })), [], ALL);
    expect(l.badge).toBe(2);
  });
});

describe('the notification', () => {
  test('one item: its title, the task title, and Needs you on tap', () => {
    const [n] = look([], attention(waiting()), [], ALL).news;
    const note = notificationFor(
      n === undefined ? [] : [n],
      MAC,
      () => 'Fix login'
    );
    expect(note).toEqual({ title: 'Allow Bash?', body: 'Fix login', url: '/' });
  });

  test('one run: names the Mac when the title is unknown, opens the run', () => {
    const news = look(
      [],
      attention(),
      [run('a', { state: 'failed' })],
      ALL
    ).news;
    expect(notificationFor(news, MAC)).toEqual({
      title: 'Run failed',
      body: MAC,
      url: '/run/a',
    });
  });

  test('never shows what a tool was given', () => {
    const news = look([], attention(waiting()), [], ALL).news;
    const note = notificationFor(news, MAC);
    expect(JSON.stringify(note)).not.toContain('rm -rf');
  });

  test('several: one notification with counts', () => {
    const news = look(
      [],
      attention(waiting(), waiting({ item: 'm-2' })),
      [run('a', { state: 'failed' }), run('b', { state: 'pr-open' })],
      ALL
    ).news;
    expect(notificationFor(news, MAC)).toEqual({
      title: `4 updates on ${MAC}`,
      body: '2 waiting · 1 failed · 1 ready to merge',
      url: '/',
    });
  });

  test('nothing new is no notification', () => {
    expect(notificationFor([], MAC)).toBeNull();
  });
});

describe('the stored keys', () => {
  test('read back what was written', () => {
    expect(parseSeen(JSON.stringify(['a', 'b']))).toEqual(['a', 'b']);
  });

  test('anything unreadable is a first look', () => {
    expect(parseSeen(null)).toBeNull();
    expect(parseSeen('{')).toBeNull();
    expect(parseSeen('[1]')).toBeNull();
  });
});

describe('the morning brief', () => {
  const HOUR = 3_600_000;
  const brief = { atMs: 10 * HOUR, headline: '2 PRs need you.' };

  test('a new one is told once, with its first line', () => {
    const first = lookAtBrief(null, brief, 11 * HOUR);
    expect(first).toEqual({
      note: { title: 'Morning brief', body: '2 PRs need you.', url: '/overseer' },
      seen: 10 * HOUR,
    });
    expect(lookAtBrief(first.seen, brief, 11 * HOUR).note).toBeNull();
  });

  test('the first look only remembers', () => {
    expect(lookAtBrief(undefined, brief, 11 * HOUR)).toEqual({
      note: null,
      seen: 10 * HOUR,
    });
  });

  test('one from hours ago is remembered, not told', () => {
    expect(lookAtBrief(null, brief, 15 * HOUR)).toEqual({
      note: null,
      seen: 10 * HOUR,
    });
  });

  test('a Mac that never posted one has none', () => {
    expect(lookAtBrief(null, null, HOUR)).toEqual({ note: null, seen: null });
  });
});
