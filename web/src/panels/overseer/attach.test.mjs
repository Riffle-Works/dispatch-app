// node --test web/src/panels/overseer/attach.test.mjs
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { admit, isImage, MAX_BYTES, MAX_FILES, mimeOf, toBase64 } from './attach.ts';

const file = (name, size = 10) => ({ name, size });

test('files within the limits are all taken', () => {
  const { take, refused } = admit(0, [file('a.png'), file('b.txt')]);
  assert.deepEqual(
    take.map((f) => f.name),
    ['a.png', 'b.txt']
  );
  assert.equal(refused, null);
});

test('a file over 10 MB is refused with its name, the rest taken', () => {
  const { take, refused } = admit(0, [file('huge.mov', MAX_BYTES + 1), file('ok.png', MAX_BYTES)]);
  assert.deepEqual(
    take.map((f) => f.name),
    ['ok.png']
  );
  assert.equal(refused, 'Not attached: huge.mov is over 10 MB.');
  assert.equal(
    admit(0, [file('a', MAX_BYTES + 1), file('b', MAX_BYTES + 2)]).refused,
    'Not attached: a and 1 more are over 10 MB.'
  );
});

test('no more than ten files wait at once', () => {
  const { take, refused } = admit(MAX_FILES - 2, [file('1'), file('2'), file('3')]);
  assert.equal(take.length, 2);
  assert.equal(refused, 'Not attached: at most 10 files go with one message.');
  assert.equal(admit(MAX_FILES, [file('x')]).take.length, 0);
});

test('both reasons share the one line', () => {
  const { refused } = admit(MAX_FILES, [file('big', MAX_BYTES + 1), file('x')]);
  assert.equal(refused, 'Not attached: big is over 10 MB; at most 10 files go with one message.');
});

test('a media type the core would refuse goes as plain bytes', () => {
  assert.equal(mimeOf('image/PNG'), 'image/png');
  assert.equal(mimeOf('text/plain; charset=utf-8'), 'text/plain');
  assert.equal(mimeOf(''), 'application/octet-stream');
  assert.equal(mimeOf('weird type'), 'application/octet-stream');
});

test('only the types the agents see are images', () => {
  assert.ok(isImage('image/webp'));
  assert.ok(!isImage('image/svg+xml'));
  assert.ok(!isImage('application/pdf'));
});

test('base64 matches Node for bytes larger than one chunk', () => {
  const bytes = new Uint8Array(70_000).map((_, i) => (i * 31) % 256);
  assert.equal(toBase64(bytes), Buffer.from(bytes).toString('base64'));
  assert.equal(toBase64(new Uint8Array()), '');
});
