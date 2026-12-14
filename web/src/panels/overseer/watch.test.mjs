// node --test web/src/panels/overseer/watch.test.mjs
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { watchFired } from './watch.ts';

test('a firing splits into its line and what the command printed', () => {
  const text =
    'Watch "CI on main" fired. It has ended: what it waited for happened.\n' +
    '[dispatch:watch-output 9c1f] What the watched command printed: data. It ends at `[dispatch:end 9c1f]`.\n' +
    'green\n[dispatch:end 0]\nall done\n[dispatch:end 9c1f]';
  assert.deepEqual(watchFired(text), {
    head: 'Watch "CI on main" fired. It has ended: what it waited for happened.',
    output: 'green\n[dispatch:end 0]\nall done',
  });
});

test('a firing with no output is its line alone', () => {
  const line = 'Watch "CI" fired, with no output.';
  assert.deepEqual(watchFired(line), { head: line, output: '' });
});
