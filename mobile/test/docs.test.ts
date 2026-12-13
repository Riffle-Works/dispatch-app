import { describe, expect, test } from 'bun:test';

import { byUpdated, docChip, withoutTitle } from '../src/docs';

describe('a doc as a chip', () => {
  test('puts a conflict, then unreviewed changes, before its status', () => {
    const doc = {
      conflicted: false,
      unreviewed: false,
      status: 'accepted' as const,
    };
    expect(docChip(doc)).toEqual({ label: 'Accepted', tone: 'green' });
    expect(docChip({ ...doc, status: 'draft' }).label).toBe('Draft');
    expect(docChip({ ...doc, unreviewed: true }).label).toBe('Unreviewed');
    expect(docChip({ ...doc, unreviewed: true, conflicted: true }).label).toBe(
      'Conflict'
    );
  });
});

describe('docs on the phone', () => {
  test('list the most recently changed first', () => {
    const docs = [{ updatedMs: 1 }, { updatedMs: 3 }, { updatedMs: 2 }];
    expect(docs.sort(byUpdated).map((d) => d.updatedMs)).toEqual([3, 2, 1]);
  });

  test('drop a first heading that only repeats the title', () => {
    expect(withoutTitle('# Plan\n\nBody', 'Plan')).toBe('Body');
    expect(withoutTitle('  ## plan ##\r\nBody', 'Plan')).toBe('Body');
    expect(withoutTitle('# Plan', 'Plan')).toBe('');
    expect(withoutTitle('# Other\nBody', 'Plan')).toBe('# Other\nBody');
    expect(withoutTitle('Intro\n# Plan', 'Plan')).toBe('Intro\n# Plan');
  });
});
