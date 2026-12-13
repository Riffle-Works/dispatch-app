import { describe, expect, test } from 'bun:test';

import type { Run } from '../src/core';
import { urlFromParams } from '../src/pairing';
import { generateKeyPair, pairingUrl, parsePairingUrl } from '../src/relay';
import {
  awaitsReview,
  byRecency,
  canMerge,
  canStop,
  isLive,
  isSettled,
  runStatus,
  stateText,
  titleOf,
} from '../src/runs';

describe('a pairing link opened from the camera', () => {
  const offer = {
    relay: 'wss://remote.dispatch.foo',
    daemonId: 'a'.repeat(32),
    daemonKey: generateKeyPair().publicKey,
    offerId: '0123456789abcdef',
    code: crypto.getRandomValues(new Uint8Array(32)),
    name: "Striker's Mac · dispatch",
  };

  test('rebuilds to the same offer the QR code carried', () => {
    const params = Object.fromEntries(
      new URL(pairingUrl(offer).replace('dispatch-remote:', 'https:'))
        .searchParams
    );
    const url = urlFromParams({ ...params, extra: 'ignored', c: params.c });
    expect(url).not.toBeNull();
    const parsed = parsePairingUrl(url ?? '');
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.offer.name).toBe(offer.name);
    expect(parsed.offer.offerId).toBe(offer.offerId);
    expect(parsed.offer.code).toEqual(offer.code);
    expect(url).not.toContain('extra');
  });

  test('is no pairing link without a code', () => {
    expect(urlFromParams({ r: offer.relay })).toBeNull();
    expect(urlFromParams({ c: ['a', 'b'] })).toBeNull();
  });
});

function run(over: Partial<Run>): Run {
  return {
    id: 'r-1',
    project: 'p-1',
    task: 't-1',
    agent: 'claude',
    state: 'ready',
    costUsd: 0.5,
    turns: 3,
    createdAtMs: 1_000,
    updatedAtMs: 1_000,
    ...over,
  };
}

describe('runs', () => {
  test('ready, a pull request open or failed checks wait for review', () => {
    expect(awaitsReview(run({}))).toBe(true);
    expect(awaitsReview(run({ state: 'pr-open' }))).toBe(true);
    expect(awaitsReview(run({ state: 'checks-failed' }))).toBe(true);
    expect(awaitsReview(run({ state: 'landed' }))).toBe(false);
    expect(awaitsReview(run({ state: 'working' }))).toBe(false);
  });

  test('only merged, closed and stopped runs fade as settled', () => {
    expect(isSettled(run({ state: 'landed' }))).toBe(true);
    expect(isSettled(run({ state: 'closed' }))).toBe(true);
    expect(isSettled(run({ state: 'stopped' }))).toBe(true);
    expect(isSettled(run({ state: 'failed' }))).toBe(false);
    expect(isSettled(run({}))).toBe(false);
  });

  test('merge applies to ready runs and open pull requests only', () => {
    expect(canMerge(run({}))).toBe(true);
    expect(canMerge(run({ state: 'pr-open' }))).toBe(true);
    expect(canMerge(run({ state: 'checks-failed' }))).toBe(false);
    expect(canStop(run({ state: 'working' }))).toBe(true);
    expect(canStop(run({}))).toBe(false);
  });

  test('marks each state with the desktop status colour', () => {
    expect(runStatus(run({ state: 'working' }))).toEqual({
      label: 'Live',
      tone: 'blue',
    });
    expect(runStatus(run({ state: 'waiting' })).tone).toBe('amber');
    expect(runStatus(run({}))).toEqual({ label: 'Review', tone: 'green' });
    expect(runStatus(run({ state: 'landed' }))).toEqual({
      label: 'Merged',
      tone: 'gray',
    });
    expect(runStatus(run({ state: 'failed' })).tone).toBe('red');
  });

  test('says what a run is doing in words', () => {
    expect(stateText(run({ state: 'waiting' }))).toBe('Waiting for you');
    expect(
      stateText(
        run({
          state: 'pr-open',
          pr: { number: 7, url: 'https://x/7', state: 'open' },
        })
      )
    ).toBe('Pull request #7 open');
    expect(stateText(run({ state: 'failed', reason: 'no agent' }))).toBe(
      'Failed: no agent'
    );
  });

  test('lists live runs first, then the newest', () => {
    const old = run({ id: 'old', updatedAtMs: 1 });
    const recent = run({ id: 'recent', updatedAtMs: 3 });
    const live = run({ id: 'live', state: 'working', updatedAtMs: 0 });
    expect([old, recent, live].sort(byRecency).map((r) => r.id)).toEqual([
      'live',
      'recent',
      'old',
    ]);
    expect(isLive(live)).toBe(true);
  });

  test("a task's title, or its id when it has none", () => {
    expect(titleOf({ title: 'Fix login' }, 't-1')).toBe('Fix login');
    expect(titleOf({ title: '  ' }, 't-1')).toBe('t-1');
    expect(titleOf({}, 't-1')).toBe('t-1');
  });
});
