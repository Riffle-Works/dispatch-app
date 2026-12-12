// node --test web/src/panels/session/sim.test.mjs
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { pointFor } from './sim.ts';

// iPhone 17: 1206×2622 px at 3× is 402×874 pt.
const frame = { width: 1206, height: 2622, scale: 3 };

test('a click maps through object-contain letterboxing to device points', () => {
  // A 500×600 box: the frame is drawn 600 high, 276 wide, centred (112 px of letterbox each side).
  const box = { left: 0, top: 0, width: 500, height: 600 };
  const w = 1206 * (600 / 2622);
  const left = (500 - w) / 2;
  assert.deepEqual(pointFor(left, 0, box, frame), { x: 0, y: 0 });
  assert.deepEqual(pointFor(left + w, 600, box, frame), { x: 402, y: 874 });
  assert.deepEqual(pointFor(250, 300, box, frame), { x: 201, y: 437 });
});

test('the letterbox and an unknown scale give no point', () => {
  const box = { left: 10, top: 10, width: 500, height: 600 };
  assert.equal(pointFor(15, 300, box, frame), null);
  assert.equal(pointFor(260, 300, box, { ...frame, scale: 0 }), null);
});
