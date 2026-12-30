// node --test web/src/shell/side.test.mjs  (Node 22.6+ strips the types)
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { savedChoice, sideShown, tight } from './side.ts';

const wide = { choice: null, waited: false, tight: false, over: false };

test('the column opens by itself once something waits in it, until the person chooses', () => {
  assert.equal(sideShown(wide), false);
  assert.equal(sideShown({ ...wide, waited: true }), true);
  assert.equal(sideShown({ ...wide, waited: true, choice: 'hidden' }), false);
  assert.equal(sideShown({ ...wide, choice: 'shown' }), true);
});

test('with no room it shows only when asked, whatever was chosen in a wide window', () => {
  const narrow = { ...wide, tight: true, waited: true, choice: 'shown' };
  assert.equal(sideShown(narrow), false);
  assert.equal(sideShown({ ...narrow, choice: 'hidden', over: true }), true);
});

test('a view keeps 440px beside the column, and an unmeasured one has room', () => {
  assert.equal(tight(0, 280), false);
  assert.equal(tight(720, 280), false);
  assert.equal(tight(719, 280), true);
});

test("the old flag's hidden was everyone's default, so only its shown counts", () => {
  assert.equal(savedChoice(null, null), null);
  assert.equal(savedChoice(null, '1'), null);
  assert.equal(savedChoice(null, '0'), 'shown');
  assert.equal(savedChoice('hidden', '0'), 'hidden');
});
