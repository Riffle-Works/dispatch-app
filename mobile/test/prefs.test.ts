import { describe, expect, test } from 'bun:test';

import { DEFAULT_PREFS, parsePrefs } from '../src/prefs';

describe('stored settings', () => {
  test('nothing stored is the defaults, notifications off', () => {
    expect(parsePrefs(null)).toEqual(DEFAULT_PREFS);
    expect(DEFAULT_PREFS.notifications.enabled).toBe(false);
  });

  test('read back what was written', () => {
    const prefs = {
      notifications: {
        enabled: true,
        waiting: false,
        failed: true,
        ready: false,
        brief: false,
        background: false,
      },
    };
    expect(parsePrefs(JSON.stringify(prefs))).toEqual(prefs);
  });

  test('a missing or wrong field falls back to its default', () => {
    const parsed = parsePrefs(
      JSON.stringify({ notifications: { enabled: true, ready: 'yes' } })
    );
    expect(parsed.notifications).toEqual({
      ...DEFAULT_PREFS.notifications,
      enabled: true,
    });
  });

  test('anything unreadable is the defaults', () => {
    expect(parsePrefs('{')).toEqual(DEFAULT_PREFS);
    expect(parsePrefs('3')).toEqual(DEFAULT_PREFS);
  });
});
