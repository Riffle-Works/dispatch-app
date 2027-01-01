import assert from 'node:assert/strict';
import { test } from 'node:test';

import { windowsWords } from '../../windows-words.ts';
import { commandKey } from './platform.ts';

test('the command key is Ctrl on Windows and ⌘ on a Mac, alone', () => {
  const ctrl = { ctrlKey: true, metaKey: false };
  const meta = { ctrlKey: false, metaKey: true };
  const both = { ctrlKey: true, metaKey: true };
  assert.deepEqual([ctrl, meta, both].map((e) => commandKey(e, true)), [true, false, false]);
  assert.deepEqual([ctrl, meta, both].map((e) => commandKey(e, false)), [false, true, false]);
});

test('Windows words and keys replace the Mac ones', () => {
  assert.equal(windowsWords('Hide (⌥⌘])'), 'Hide (Ctrl+Alt+])');
  assert.equal(windowsWords("keys: '⌘⇧,'"), "keys: 'Ctrl+Shift+,'");
  assert.equal(windowsWords("['⌘[  ⌘]', 'x']"), "['Ctrl+[  Ctrl+]', 'x']");
  assert.equal(windowsWords('<Kbd>⌘</Kbd>'), '<Kbd>Ctrl</Kbd>');
  assert.equal(windowsWords('This Mac’s core; your Mac'), 'This PC’s core; your PC');
  assert.equal(windowsWords('Linux or macOS, a Machine'), 'Linux or macOS, a Machine');
});
