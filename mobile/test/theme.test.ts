import { describe, expect, test } from 'bun:test';

import { block, generateTheme, resolve } from '../scripts/theme';

// A token file shaped like the Mac app's web/src/styles/tokens.css.
const CSS = `
:root {
  /* comments are skipped */
  --surface-card: #ffffff;
  --accent: #5e6ad2;
  --accent-border: color-mix(in srgb, var(--accent) 50%, var(--surface-card));
  --text-primary: #282a30;
}
@media (prefers-color-scheme: dark) {
  :root:not([data-theme="light"]) { --accent: #000000; }
}
:root[data-theme="dark"] {
  --surface-card: #000000;
  --text-primary: #eeeeee;
}
`;

describe('the theme generator', () => {
  test('reads a block’s tokens', () => {
    const light = block(CSS, ':root');
    expect(light.get('accent')).toBe('#5e6ad2');
    expect(block(CSS, ':root[data-theme="dark"]').get('text-primary')).toBe(
      '#eeeeee'
    );
  });

  test('resolves var() and color-mix()', () => {
    const light = block(CSS, ':root');
    expect(resolve('accent-border', light)).toBe('#afb5e9');
  });

  test('dark tokens fall back to light ones, mixed with dark values', () => {
    const light = block(CSS, ':root');
    const dark = block(CSS, ':root[data-theme="dark"]');
    expect(resolve('accent', dark, light)).toBe('#5e6ad2');
    expect(resolve('accent-border', dark, light)).toBe('#2f3569');
  });

  test('the checked-in theme has every key in both schemes', async () => {
    const { light, dark } = await import('../src/theme.gen');
    expect(Object.keys(dark).sort()).toEqual(Object.keys(light).sort());
    for (const v of [...Object.values(light), ...Object.values(dark)])
      expect(v).toMatch(/^(#[0-9a-f]{6}|rgba\()/);
  });

  test('a token the phone needs and the file lacks is an error', () => {
    expect(() => generateTheme(CSS)).toThrow(/no --surface-panel/);
  });
});
