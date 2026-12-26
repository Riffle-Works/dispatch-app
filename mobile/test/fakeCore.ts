import type { StatusDef, Task } from '../src/core';
import { CoreClient } from '../src/rpc';

// A core's boards and its link to one phone, small and exact: it answers
// calls in order, and forwards events on their own, so an event may reach
// the phone before or after an answer that already shows it. A test decides
// each step.

type Fields = Record<string, unknown>;
interface Kept {
  fields: Fields;
  revs: Record<string, number>;
}
interface Board {
  id: string;
  home?: { machine: string; project: string };
  statuses: StatusDef[];
  tasks: Map<string, Kept>;
  trash: Map<string, Kept>;
  rev: number;
  /** The board is unreadable: `task.list` fails. */
  broken?: boolean;
}

export const STATUSES: StatusDef[] = [
  { name: 'todo', type: 'unstarted' },
  { name: 'doing', type: 'started' },
  { name: 'done', type: 'completed' },
  { name: 'dropped', type: 'canceled' },
];

export class FakeCore {
  readonly boards: Board[] = [];
  readonly calls: { method: string; bytes: number }[] = [];
  readonly client = new CoreClient({
    send: (text) => {
      if (this.away) throw new Error('not connected');
      this.inbox.push(text);
    },
  });
  private away = false;
  private inbox: string[] = [];
  private events: object[] = [];
  private out: string[] = [];
  private listening = true;
  private seq = 0;

  board(id: string, over: Partial<Board> = {}): Board {
    const board: Board = {
      id,
      statuses: STATUSES,
      tasks: new Map(),
      trash: new Map(),
      rev: 0,
      ...over,
    };
    this.boards.push(board);
    return board;
  }

  private find(id: unknown): Board {
    const board = this.boards.find((b) => b.id === id);
    if (board === undefined) throw new Error(`no board ${String(id)}`);
    return board;
  }

  emit(type: string, data: object): void {
    if (this.listening) this.events.push({ seq: ++this.seq, type, ...data });
  }

  // ---- changes, as the core's rules make and announce them

  create(b: Board, id: string, fields: Fields, quiet = false): void {
    b.rev++;
    const all = { status: 'todo', title: id, number: b.rev, ...fields };
    const revs = Object.fromEntries(Object.keys(all).map((k) => [k, b.rev]));
    b.tasks.set(id, { fields: all, revs });
    if (!quiet)
      this.emit('task.created', { project: b.id, id, rev: b.rev, fields: all });
  }

  set(b: Board, id: string, fields: Fields, quiet = false): void {
    const task = b.tasks.get(id);
    if (task === undefined) return;
    b.rev++;
    const all = { ...fields, updated: `at ${b.rev}` };
    task.fields = { ...task.fields, ...all };
    task.revs = { ...task.revs };
    for (const k of Object.keys(all)) task.revs[k] = b.rev;
    if (!quiet)
      this.emit('task.changed', { project: b.id, id, rev: b.rev, fields: all });
  }

  trash(b: Board, id: string): void {
    const task = b.tasks.get(id);
    if (task === undefined) return;
    b.rev++;
    b.tasks.delete(id);
    b.trash.set(id, task);
    this.emit('task.removed', { project: b.id, id, rev: b.rev });
  }

  restore(b: Board, id: string): void {
    const task = b.trash.get(id);
    if (task === undefined) return;
    b.rev++;
    b.trash.delete(id);
    b.tasks.set(id, task);
    // Its fields keep the revs they had, which the event does not say.
    this.emit('task.created', {
      project: b.id,
      id,
      rev: b.rev,
      fields: task.fields,
    });
  }

  // ---- reads

  private view(b: Board, id: string, t: Kept, records: unknown[]): Task {
    const blocks: string[] = [];
    const sub = { total: 0, done: 0 };
    for (const other of [...b.tasks.keys()].sort()) {
      const f = b.tasks.get(other)!.fields;
      if ((f.blockedBy as string[] | undefined)?.includes(id))
        blocks.push(other);
      if (f.parent !== id) continue;
      sub.total++;
      if (this.isDone(b, f.status)) sub.done++;
    }
    return {
      project: b.id,
      id,
      key: `K-${String(t.fields.number)}`,
      fields: { ...t.fields },
      revs: { ...t.revs },
      records,
      ...(blocks.length > 0 ? { blocks } : {}),
      ...(sub.total > 0 ? { subIssues: sub } : {}),
    };
  }

  private isDone(b: Board, status: unknown): boolean {
    const type = b.statuses.find((s) => s.name === status)?.type;
    return type === 'completed' || type === 'canceled';
  }

  list(b: Board): Task[] {
    return [...b.tasks.keys()]
      .sort()
      .filter((id) => !this.isDone(b, b.tasks.get(id)!.fields.status))
      .map((id) => this.view(b, id, b.tasks.get(id)!, []));
  }

  private answer(method: string, p: Fields): unknown {
    if (method === 'events.subscribe') {
      this.listening = true;
      return { seq: this.seq };
    }
    if (method === 'project.list')
      return {
        projects: this.boards.map(({ id, home }) => ({
          id,
          name: id,
          path: '/',
          ...(home ? { home } : {}),
        })),
      };
    const b = this.find(p.project);
    if (b.broken) return undefined;
    if (method === 'project.statuses.get') return { statuses: b.statuses };
    if (method === 'task.list') return { tasks: this.list(b) };
    const id = String(p.id);
    // One that moved is followed to where it is.
    for (const at of [b, ...this.boards]) {
      const task = at.tasks.get(id);
      if (task) return this.view(at, id, task, [{ kind: 'comment' }]);
    }
    return undefined;
  }

  // ---- the link, a step at a time

  /** Answers the oldest call. */
  serve(): boolean {
    const text = this.inbox.shift();
    if (text === undefined) return false;
    const { id, method, params } = JSON.parse(text);
    const result = this.answer(method, params);
    const sent = JSON.stringify(
      result === undefined
        ? { id, error: { code: -32001, message: 'no', data: { kind: 'not_found' } } }
        : { id, result }
    );
    this.calls.push({ method, bytes: sent.length });
    this.out.push(sent);
    return true;
  }

  /** Puts the oldest event on the link. */
  forward(): boolean {
    const event = this.events.shift();
    if (event === undefined) return false;
    this.out.push(JSON.stringify({ method: 'event', params: event }));
    return true;
  }

  /** Hands the phone the oldest message on the link. */
  deliver(): boolean {
    const text = this.out.shift();
    if (text === undefined) return false;
    this.client.receive(text);
    return true;
  }

  /** The phone was too slow: what waited is dropped and events end. */
  overflow(): void {
    this.events = [];
    this.listening = false;
    this.out.push(JSON.stringify({ method: 'missed', params: { seq: 0 } }));
  }

  /** The link goes: everything on it is lost, and so are later events. */
  drop(): void {
    this.inbox = [];
    this.events = [];
    this.out = [];
    this.listening = false;
    this.away = true;
    this.client.fail(new Error('lost'));
  }

  /** The link is back. */
  back(): void {
    this.away = false;
  }

  /** Runs the link until nothing moves. */
  async idle(): Promise<void> {
    for (let still = 0; still < 6; ) {
      let moved = false;
      while (this.forward() || this.serve() || this.deliver()) moved = true;
      await tick();
      still = moved ? 0 : still + 1;
    }
  }
}

/** Lets timers and promises run. */
export const tick = () => new Promise<void>((r) => setTimeout(r, 0));

/** Numbers in [0, 1) that are the same for the same seed. */
export function random(seed: number): () => number {
  let s = seed;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
