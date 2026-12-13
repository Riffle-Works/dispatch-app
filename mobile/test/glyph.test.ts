import { describe, expect, test } from 'bun:test';

import type { StatusDef } from '../src/core';
import {
  glyphTone,
  phaseGlyph,
  runGlyph,
  since,
  sinceIso,
  taskGlyph,
  waitingGlyph,
} from '../src/glyph';

describe('status glyphs', () => {
  test('a run draws by its state', () => {
    expect(runGlyph('working')).toBe('progress');
    expect(runGlyph('starting')).toBe('progress');
    expect(runGlyph('waiting')).toBe('waiting');
    expect(runGlyph('ready')).toBe('review');
    expect(runGlyph('pr-open')).toBe('review');
    expect(runGlyph('checks-failed')).toBe('failed');
    expect(runGlyph('failed')).toBe('failed');
    expect(runGlyph('landed')).toBe('done');
    expect(runGlyph('stopped')).toBe('canceled');
  });

  test('a task draws by its status type', () => {
    expect(taskGlyph('draft', [])).toBe('backlog');
    expect(taskGlyph('ready', [])).toBe('todo');
    expect(taskGlyph('working', [])).toBe('progress');
    expect(taskGlyph('review', [])).toBe('review');
    expect(taskGlyph('landed', [])).toBe('done');
    expect(taskGlyph('dropped', [])).toBe('canceled');
    const own: StatusDef[] = [
      { name: 'Shipped', type: 'completed' },
      { name: 'Inbox', type: 'triage' },
    ];
    expect(taskGlyph('Shipped', own)).toBe('done');
    expect(taskGlyph('Inbox', own)).toBe('waiting');
    expect(taskGlyph('unknown', own)).toBe('backlog');
  });

  test('a milestone task draws by its run, then its status', () => {
    expect(phaseGlyph({ phase: 'waiting', status: 'ready' })).toBe('todo');
    expect(phaseGlyph({ phase: 'waiting', run: 'r', status: 'ready' })).toBe(
      'waiting'
    );
    expect(phaseGlyph({ phase: 'working', status: 'working' })).toBe(
      'progress'
    );
    expect(phaseGlyph({ phase: 'Done', status: 'Done' })).toBe('done');
    expect(phaseGlyph({ phase: 'dropped', status: 'dropped' })).toBe(
      'canceled'
    );
  });

  test('what waits on you draws by its kind', () => {
    expect(waitingGlyph('gate')).toBe('waiting');
    expect(waitingGlyph('question')).toBe('waiting');
    expect(waitingGlyph('checks-failed')).toBe('failed');
    expect(waitingGlyph('review')).toBe('review');
    expect(waitingGlyph('landed')).toBe('done');
    expect(waitingGlyph('closed')).toBe('canceled');
  });

  test('each glyph has its tone', () => {
    expect(glyphTone('progress')).toBe('blue');
    expect(glyphTone('done')).toBe('green');
    expect(glyphTone('failed')).toBe('red');
    expect(glyphTone('waiting')).toBe('amber');
    expect(glyphTone('backlog')).toBe('gray');
  });
});

describe('short times', () => {
  const now = 10 * 24 * 3600_000;
  test('reads as short as it can', () => {
    expect(since(now - 10_000, now)).toBe('now');
    expect(since(now - 5 * 60_000, now)).toBe('5m');
    expect(since(now - 3 * 3600_000, now)).toBe('3h');
    expect(since(now - 2 * 24 * 3600_000, now)).toBe('2d');
    expect(since(now - 9 * 24 * 3600_000, now)).toBe('1w');
    expect(since(now + 60_000, now)).toBe('now');
  });

  test('ISO text that is not a time reads as nothing', () => {
    expect(sinceIso('', now)).toBe('');
    expect(sinceIso(new Date(now - 60_000).toISOString(), now)).toBe('1m');
  });
});
