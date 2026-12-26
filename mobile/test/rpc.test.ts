import { describe, expect, test } from 'bun:test';

import { CoreClient, CoreError } from '../src/rpc';

function client() {
  const sent: { id: number; method: string; params: unknown }[] = [];
  const c = new CoreClient(
    { send: (text) => sent.push(JSON.parse(text)) },
    1000
  );
  return { c, sent };
}

describe('the core client', () => {
  test('matches each answer to its call', async () => {
    const { c, sent } = client();
    const a = c.call('run.get', { run: 'r-1' });
    const b = c.call('core.status', {});
    expect(sent.map((s) => s.method)).toEqual(['run.get', 'core.status']);
    c.receive(
      JSON.stringify({ jsonrpc: '2.0', id: sent[1]!.id, result: { seq: 4 } })
    );
    c.receive(
      JSON.stringify({ jsonrpc: '2.0', id: sent[0]!.id, result: { id: 'r-1' } })
    );
    expect(await b).toEqual({ seq: 4 } as never);
    expect((await a).id).toBe('r-1');
  });

  test('rejects with the core’s words and hint', async () => {
    const { c, sent } = client();
    const call = c.call('run.stop', { run: 'r-1' });
    c.receive(
      JSON.stringify({
        jsonrpc: '2.0',
        id: sent[0]!.id,
        error: {
          code: -32003,
          message: '`run.stop` is not open to a phone',
          data: { kind: 'forbidden', hint: 'Do it on the machine.' },
        },
      })
    );
    const error = await call.catch((e: unknown) => e);
    expect(error).toBeInstanceOf(CoreError);
    expect((error as CoreError).kind).toBe('forbidden');
    expect((error as CoreError).message).toBe(
      '`run.stop` is not open to a phone Do it on the machine.'
    );
  });

  test('says when the core dropped events', () => {
    const { c } = client();
    let missed = 0;
    c.onMissed(() => missed++);
    c.receive('{"jsonrpc":"2.0","method":"missed","params":{"seq":4}}');
    c.receive('{"jsonrpc":"2.0","method":"heartbeat","params":{"seq":4}}');
    expect(missed).toBe(1);
  });

  test('hands events to listeners and ignores other notifications', () => {
    const { c } = client();
    const seen: string[] = [];
    c.onEvent((e) => seen.push(e.type));
    c.receive(
      JSON.stringify({
        jsonrpc: '2.0',
        method: 'event',
        params: { seq: 1, type: 'run.changed' },
      })
    );
    c.receive(
      JSON.stringify({ jsonrpc: '2.0', method: 'heartbeat', params: {} })
    );
    c.receive('not json');
    expect(seen).toEqual(['run.changed']);
  });

  test('fails waiting calls when the session ends', async () => {
    const { c } = client();
    const call = c.call('core.status', {});
    c.fail(new Error('lost'));
    expect(await call.catch((e: Error) => e.message)).toBe('lost');
  });
});
