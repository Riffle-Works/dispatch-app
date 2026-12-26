import { describe, expect, test } from 'bun:test';

import type { Project } from '../src/core';
import { Store } from '../src/store';
import { readProject, TaskFeed } from '../src/taskFeed';
import type { ProjectTasks } from '../src/tasks';
import { FakeCore, random, STATUSES, tick } from './fakeCore';

const KEY = 'mac/tasks';

/** A phone showing the open tasks, as useOpenTasks wires it. */
function phone(core: FakeCore) {
  const store = new Store();
  const { client } = core;
  let missed = 0;
  const projects = () =>
    client.call('project.list', {}).then((r) => r.projects);
  const load = async () => {
    const had = store.get<ProjectTasks[]>(KEY);
    return Promise.all(
      (await projects()).map((p) =>
        readProject(
          client,
          p,
          had?.find((l) => l.project.id === p.id)
        )
      )
    );
  };
  const read = () => void store.load(KEY, load, missed).catch(() => {});
  const listen = () =>
    void client.call('events.subscribe', {}).catch(() => {});
  const feed = new TaskFeed({
    store,
    key: KEY,
    client,
    reread: () => store.load(KEY, load),
    projects,
    settleMs: 0,
  });
  client.onEvent((event) => {
    if (event.type.startsWith('task.')) feed.push(event);
  });
  client.onMissed(() => {
    missed++;
    listen();
    read();
  });
  const connect = () => {
    listen();
    read();
  };
  return {
    store,
    read,
    connect,
    shown: () => store.get<ProjectTasks[]>(KEY),
  };
}

/** What a phone opened now would read. */
const fresh = (core: FakeCore): ProjectTasks[] =>
  core.boards.map((b) => ({
    project: {
      id: b.id,
      name: b.id,
      path: '/',
      ...(b.home ? { home: b.home } : {}),
    } as Project,
    tasks: core.list(b),
    statuses: b.statuses,
  }));

/** A core with one board of `n` tasks, and a phone that has read it. */
async function opened(n = 3) {
  const core = new FakeCore();
  const board = core.board('p-1');
  for (let i = 0; i < n; i++) core.create(board, `t-${i}`, {});
  const p = phone(core);
  p.connect();
  await core.idle();
  core.calls.length = 0;
  const methods = () => core.calls.map((c) => c.method).sort();
  const same = () => expect(p.shown()).toEqual(fresh(core));
  return { core, board, methods, same, ...p };
}

describe('the open tasks, kept by events', () => {
  test('a changed task is applied without reading a list or the task', async () => {
    const { core, board, methods, same } = await opened(50);
    core.set(board, 't-1', { title: 'New', priority: 'high', due: null });
    await core.idle();
    same();
    expect(methods()).toEqual(['project.statuses.get']);
  });

  test('a new task is read alone, and lands in the core’s order', async () => {
    const { core, board, methods, same } = await opened();
    core.create(board, 't-00', {});
    await core.idle();
    same();
    expect(methods()).toEqual(['project.statuses.get', 'task.get']);
  });

  test('done leaves the list, reopened comes back', async () => {
    const { core, board, same, shown } = await opened();
    core.set(board, 't-1', { status: 'done' });
    await core.idle();
    same();
    expect(shown()?.[0]?.tasks.map((t) => t.id)).toEqual(['t-0', 't-2']);
    core.set(board, 't-1', { status: 'doing' });
    await core.idle();
    same();
  });

  test('blocks and sub-issues are read for the tasks that show them', async () => {
    const { core, board, methods, same, shown } = await opened(50);
    core.set(board, 't-1', { blockedBy: ['t-2', 't-3'], parent: 't-4' });
    await core.idle();
    same();
    expect(methods()).toEqual([
      'project.statuses.get',
      'task.get',
      'task.get',
      'task.get',
    ]);
    const parent = () => shown()?.[0]?.tasks.find((t) => t.id === 't-4');
    expect(parent()?.subIssues).toEqual({ total: 1, done: 0 });
    core.set(board, 't-1', { status: 'done', blockedBy: ['t-3'] });
    await core.idle();
    same();
    expect(parent()?.subIssues).toEqual({ total: 1, done: 1 });
    core.trash(board, 't-1');
    await core.idle();
    same();
  });

  test('a burst of new tasks reads the project once, not each task', async () => {
    const { core, board, methods, same } = await opened();
    for (let i = 0; i < 40; i++) core.create(board, `u-${i}`, {});
    await core.idle();
    same();
    expect(methods()).toEqual(['project.statuses.get', 'task.list']);
  });

  test('a linked project’s events only say when to read it', async () => {
    const core = new FakeCore();
    const mine = core.board('p-1');
    const theirs = core.board('p-2', { home: { machine: 'm', project: 'x' } });
    core.create(mine, 't-0', {});
    core.create(theirs, 'u-0', {});
    const p = phone(core);
    p.connect();
    await core.idle();
    // What a `board.reset` stands for, which a phone never hears.
    core.create(theirs, 'u-1', {}, true);
    core.set(theirs, 'u-0', { title: 'x' });
    await core.idle();
    expect(p.shown()).toEqual(fresh(core));
  });

  test('an import the phone heard nothing of is noticed', async () => {
    const { core, board, same } = await opened();
    for (let i = 0; i < 5; i++) core.create(board, `i-${i}`, {}, true);
    core.set(board, 'i-3', { title: 'x' });
    await core.idle();
    same();
  });

  test('statuses changed on the Mac are read with the next event', async () => {
    const { core, board, same } = await opened();
    core.set(board, 't-1', { status: 'doing' });
    await core.idle();
    board.statuses = STATUSES.map((s) =>
      s.name === 'doing' ? { ...s, type: 'completed' } : s
    );
    core.set(board, 't-2', { title: 'x' });
    await core.idle();
    same();
  });

  test('a project added later appears with its first event', async () => {
    const { core, same } = await opened();
    core.create(core.board('p-2'), 'u-0', {});
    await core.idle();
    same();
  });

  test('a read that fails keeps the list, and the next event mends it', async () => {
    const { core, board, read, same, shown } = await opened();
    board.broken = true;
    read();
    await core.idle();
    expect(shown()?.[0]?.tasks).toHaveLength(3);
    delete board.broken;
    core.create(board, 't-9', {}, true);
    core.set(board, 't-1', { title: 'x' });
    await core.idle();
    same();
  });

  test('changes made while the link was down are there once it is back', async () => {
    const { core, board, connect, same, shown } = await opened();
    core.set(board, 't-1', { parent: 't-2' });
    core.forward();
    core.deliver();
    await tick();
    await tick();
    // Lost with the reads the event led to in flight.
    core.drop();
    await tick();
    expect(shown()?.[0]?.tasks).toHaveLength(3);
    core.set(board, 't-2', { status: 'done' });
    core.create(board, 't-9', {});
    core.back();
    connect();
    await core.idle();
    same();
  });

  test('a removal from before a whole read does not undo what it says', async () => {
    const { core, board, same, shown } = await opened();
    core.trash(board, 't-1');
    core.forward();
    core.deliver();
    // Put back, but the event that says so is dropped.
    core.restore(board, 't-1');
    core.overflow();
    await core.idle();
    same();
    expect(shown()?.[0]?.tasks.some((t) => t.id === 't-1')).toBe(true);
  });

  test('a done task that is removed no longer shows as blocked', async () => {
    const { core, board, connect, same } = await opened();
    core.set(board, 't-1', { blockedBy: ['t-2'], status: 'done' });
    connect();
    await core.idle();
    same();
    core.trash(board, 't-1');
    await core.idle();
    same();
  });

  test('events the core dropped are made up for, and events go on', async () => {
    const { core, board, same } = await opened();
    core.set(board, 't-1', { title: 'lost' });
    core.overflow();
    await core.idle();
    same();
    core.set(board, 't-2', { title: 'heard' });
    await core.idle();
    same();
  });

  test('dropped events are made up for by a read asked for after them', async () => {
    const { core, board, read, same } = await opened();
    read();
    await tick();
    // Answered before the change, delivered after the word of the loss.
    while (core.serve()) await tick();
    core.deliver();
    await tick();
    while (core.serve()) await tick();
    core.set(board, 't-1', { title: 'lost' });
    core.overflow();
    await core.idle();
    same();
  });
});

describe('after any sequence of events', () => {
  for (let seed = 1; seed <= 300; seed++)
    test(`seed ${seed}`, async () => {
      const rnd = random(seed);
      const pick = <T>(of: readonly T[]): T =>
        of[Math.floor(rnd() * of.length)]!;
      const core = new FakeCore();
      core.board('p-1');
      core.board('p-2');
      if (rnd() < 0.2)
        core.board('p-3', { home: { machine: 'm', project: 'x' } });
      let made = 0;
      const ids = (b: (typeof core.boards)[number]) => [...b.tasks.keys()];
      const fields = (b: (typeof core.boards)[number]) => {
        const f: Record<string, unknown> = {};
        if (rnd() < 0.4) f.status = pick(STATUSES).name;
        if (rnd() < 0.3) f.title = `title ${Math.floor(rnd() * 9)}`;
        if (rnd() < 0.3) f.parent = rnd() < 0.3 ? null : pick(ids(b)) ?? null;
        if (rnd() < 0.3)
          f.blockedBy = ids(b).filter(() => rnd() < 0.15);
        return f;
      };
      const change = () => {
        const b = pick(core.boards);
        const id = pick(ids(b)) ?? '';
        const what = rnd();
        if (what < 0.2 || id === '')
          core.create(b, `${pick(['a', 'm', 'z'])}-${made++}`, fields(b));
        else if (what < 0.75) core.set(b, id, fields(b));
        else if (what < 0.83) core.trash(b, id);
        else if (what < 0.9) core.restore(b, pick([...b.trash.keys()]) ?? '');
        else if (what < 0.95) core.set(b, id, { number: 1000 + made++ });
        else {
          // Moved to another project.
          const to = pick(core.boards);
          const task = b.tasks.get(id)!;
          if (to === b || to.tasks.has(id) || to.trash.has(id)) return;
          core.trash(b, id);
          b.trash.delete(id);
          core.create(to, id, { ...task.fields, parent: null, blockedBy: [] });
        }
      };
      for (let i = 0; i < 12; i++) change();
      const p = phone(core);
      p.connect();
      for (let i = 0; i < 160; i++) {
        const step = rnd();
        if (step < 0.25) change();
        else if (step < 0.45) core.forward();
        else if (step < 0.65) core.serve();
        else if (step < 0.93) {
          core.deliver();
          await tick();
        } else if (step < 0.95) p.read();
        else if (step < 0.965) core.overflow();
        else if (step < 0.98) {
          core.drop();
          await tick();
          for (let n = Math.floor(rnd() * 4); n > 0; n--) change();
          core.back();
          p.connect();
        } else await core.idle();
      }
      await core.idle();
      expect(p.shown()).toEqual(fresh(core));
    });
});
