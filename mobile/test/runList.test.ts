import { describe, expect, test } from 'bun:test';

import type { Attention, Run, RunState } from '../src/core';
import { look } from '../src/notify';
import { CoreClient } from '../src/rpc';
import { listRuns } from '../src/runList';
import {
  applyRunEvent,
  awaitsReview,
  byRecency,
  canMerge,
  canStop,
  isSettled,
  runStatus,
  securityIssues,
  stateText,
} from '../src/runs';
import { runsOf } from '../src/tasks';
import { sameRow, withTitles } from '../src/titles';

const STATES: RunState[] = [
  'starting',
  'working',
  'fixing',
  'waiting',
  'checking',
  'checks-failed',
  'reviewing',
  'ready',
  'pr-open',
  'landed',
  'closed',
  'failed',
  'stopped',
];

/** A run as the core keeps it, bulky parts and fields the phone has no type
 *  for included. */
function whole(i: number, state: RunState): Run {
  const long = 'a line a check printed\n'.repeat(50);
  const run = {
    id: `r-${i}`,
    project: `p-${i % 2}`,
    task: `t-${i % 5}`,
    agent: 'claude',
    state,
    reason: i % 3 === 0 ? null : 'usage limit',
    turns: 4,
    worktree: { path: '/w', branch: 'b' },
    verdict: long,
    context: long,
    pr:
      i % 2 === 0
        ? null
        : { number: i, url: `https://x.test/${i}`, state: 'open', pushed: 'a' },
    checks: [
      { name: 'test', command: 'make test', ok: i % 4 !== 0, output: long },
      { name: 'lint', command: 'make lint', ok: true },
    ],
    security:
      i % 3 === 1
        ? null
        : {
            status: i % 3 === 0 ? 'done' : 'running',
            head: 'a',
            findings: ['critical', 'high', 'low']
              .slice(i % 3)
              .map((severity) => ({
                severity,
                title: 't',
                file: 'f',
                line: 1,
                why: long,
                fix: 'x',
              })),
          },
    createdAtMs: 1,
    updatedAtMs: 1000 + ((i * 7) % 11),
  };
  return run;
}

/** That run as the core's `brief` answers it (crates/runner/src/brief.rs). */
function brief(run: Run): Run {
  return {
    id: run.id,
    project: run.project,
    task: run.task,
    agent: run.agent,
    state: run.state,
    updatedAtMs: run.updatedAtMs,
    ...(run.reason ? { reason: run.reason } : {}),
    ...(run.pr ? { pr: { number: run.pr.number, url: run.pr.url } } : {}),
    ...(run.checks?.length
      ? { checks: run.checks.map(({ name, ok }) => ({ name, ok })) }
      : {}),
    ...(run.security
      ? {
          security: {
            status: run.security.status,
            findings: run.security.findings.map(({ severity }) => ({
              severity,
            })),
          },
        }
      : {}),
  };
}

const RUNS = STATES.flatMap((s, i) => [whole(2 * i, s), whole(2 * i + 1, s)]);

/** A core that knows briefs or, from before them, refuses the word. */
class Core {
  asked: unknown[] = [];
  down = false;
  readonly client: CoreClient;
  constructor(
    public knowsBriefs: boolean,
    readonly runs = RUNS
  ) {
    this.client = new CoreClient({
      send: (text) => {
        const { id, method, params } = JSON.parse(text);
        expect(method).toBe('run.list');
        this.asked.push(params);
        const say = (body: object) =>
          this.client.receive(JSON.stringify({ jsonrpc: '2.0', id, ...body }));
        const fail = (code: number, message: string, kind: string) =>
          say({ error: { code, message, data: { kind } } });
        queueMicrotask(() => {
          if (this.down) fail(-32603, 'the store is busy', 'internal');
          else if (params.brief && !this.knowsBriefs)
            fail(-32602, 'unknown field `brief`', 'invalid_params');
          else if (params.brief)
            say({ result: { runs: [], briefs: this.runs.map(brief) } });
          else say({ result: { runs: this.runs } });
        });
      },
    });
  }
}
const BRIEF = { all: true, brief: true };
const WHOLE = { all: true };

describe('the list of runs', () => {
  test('is asked for in brief, in one call', async () => {
    const core = new Core(true);
    expect(await listRuns(core.client)).toEqual(RUNS.map(brief));
    expect(core.asked).toEqual([BRIEF]);
  });

  test('comes whole from a core before briefs, which is asked once', async () => {
    const core = new Core(false);
    expect(await listRuns(core.client)).toEqual(RUNS);
    expect(await listRuns(core.client)).toEqual(RUNS);
    expect(core.asked).toEqual([BRIEF, WHOLE, WHOLE]);
  });

  test('is asked for in brief again on a new link: the core may be newer', async () => {
    const core = new Core(false);
    await listRuns(core.client);
    core.client.fail(new Error('lost'));
    core.knowsBriefs = true;
    expect(await listRuns(core.client)).toEqual(RUNS.map(brief));
    expect(core.asked).toEqual([BRIEF, WHOLE, BRIEF]);
  });

  test('fails as before when the core cannot answer or the link is lost', async () => {
    const core = new Core(true);
    core.down = true;
    await expect(listRuns(core.client)).rejects.toThrow('the store is busy');
    core.down = false;
    const lost = listRuns(core.client);
    core.client.fail(new Error('lost'));
    await expect(lost).rejects.toThrow('lost');
    expect(core.asked).toEqual([BRIEF, BRIEF]);
    expect(await listRuns(core.client)).toHaveLength(RUNS.length);
  });

  test('of a Mac with no runs is empty', async () => {
    expect(await listRuns(new Core(true, []).client)).toEqual([]);
    expect(await listRuns(new Core(false, []).client)).toEqual([]);
  });
});

describe('a run in brief', () => {
  const briefs = RUNS.map(brief);

  test('reads the same as the whole run on every screen', () => {
    for (const [i, run] of RUNS.entries()) {
      const b = briefs[i]!;
      for (const read of [
        stateText,
        runStatus,
        securityIssues,
        awaitsReview,
        canMerge,
        canStop,
        isSettled,
        (r: Run) => r.agent,
        (r: Run) => (r.pr ? [r.pr.number, r.pr.url] : null),
        (r: Run) => (r.checks ?? []).filter((c) => !c.ok).map((c) => c.name),
      ])
        expect(read(b)).toEqual(read(run) as never);
      const [x, y] = [run, b].map(
        (r) => withTitles([r], undefined, undefined)[0]!
      );
      expect(sameRow({ ...x!, reason: x!.reason ?? undefined }, y!)).toBe(true);
    }
    const ids = (runs: Run[]) => runs.map((r) => r.id);
    expect(ids(briefs.slice().sort(byRecency))).toEqual(
      ids(RUNS.slice().sort(byRecency))
    );
    expect(ids(runsOf(briefs, 'p-1', 't-2'))).toEqual(
      ids(runsOf(RUNS, 'p-1', 't-2'))
    );
  });

  test('is the same news, with nothing announced twice after an update', () => {
    const attention: Attention = {
      reviews: [],
      items: RUNS.slice(0, 6).map((r) => ({
        item: r.id,
        kind: 'security',
        project: r.project,
        task: r.task,
        run: r.id,
        todo: '',
        choices: [],
        method: '',
        atMs: 1,
      })),
    };
    const kinds = { waiting: true, failed: true, ready: true };
    const before = look([], attention, RUNS, kinds);
    expect(look([], attention, briefs, kinds)).toEqual(before);
    expect(before.news.length).toBeGreaterThan(6);
    expect(look(before.seen, attention, briefs, kinds).news).toEqual([]);
  });

  test('gives way to the whole run an event carries', () => {
    const run = { ...RUNS[4]!, state: 'landed' as const };
    const next = applyRunEvent(briefs, { seq: 1, type: 'run.changed', run })!;
    expect(next[4]).toBe(run);
    const security = { status: 'done', findings: [{ severity: 'high' }] };
    const flagged = applyRunEvent(briefs, {
      seq: 2,
      type: 'run.security',
      run: 'r-3' as never,
      security,
    })!;
    expect(securityIssues(flagged[3]!)).toBe(1);
  });
});
