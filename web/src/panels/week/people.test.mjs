import assert from 'node:assert/strict';
import { test } from 'node:test';

import { peopleOf } from './people.ts';

const me = { person: 'human:ada', names: ['ada', 'human:ada', 'human:mac'] };

test('one person under several names shows once, you first', () => {
  assert.deepEqual(peopleOf(me, ['ada', 'bob', 'human:ada', 'human:bob', 'human:mac'], null), ['human:ada', 'bob']);
});

test('the person picked stays in the list as picked', () => {
  assert.deepEqual(peopleOf(me, ['bob', 'human:bob'], 'human:bob'), ['human:ada', 'human:bob']);
  assert.deepEqual(peopleOf(me, ['bob'], 'zed'), ['human:ada', 'zed', 'bob']);
});

test('before the core has said who you are, the others still show', () => {
  assert.deepEqual(peopleOf(null, ['bob'], null), ['bob']);
});
