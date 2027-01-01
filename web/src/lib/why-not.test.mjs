import assert from 'node:assert/strict';
import { test } from 'node:test';
import { whyNot } from './why-not.ts';

test('GitHub’s reason is said, and its link is somewhere to go', () => {
  assert.deepEqual(
    whyNot('GitHub did not merge #12: Required status check "test" is failing. Merge it on GitHub: https://github.com/a/b/pull/12'),
    { text: 'GitHub did not merge #12: Required status check "test" is failing.', url: 'https://github.com/a/b/pull/12', connect: false }
  );
  assert.deepEqual(whyNot('GitHub did not merge #12: it has conflicts Merge it on GitHub: https://github.com/a/b/pull/12'), {
    text: 'GitHub did not merge #12: it has conflicts.',
    url: 'https://github.com/a/b/pull/12',
    connect: false,
  });
});

test('with no GitHub connection it offers to connect, and says no command', () => {
  assert.deepEqual(
    whyNot(
      'r-0123456789ab has no pull request: no GitHub connection, so no pull request: connect one (`dispatch-core integrate connect --provider github`), or set `landing.local: true` to merge into the base branch here'
    ),
    { text: 'Dispatch isn’t connected to GitHub for this project.', url: null, connect: true }
  );
  assert.deepEqual(whyNot('this core has no GitHub connection for p-1; merge #3 on GitHub: https://github.com/a/b/pull/3'), {
    text: 'Dispatch isn’t connected to GitHub for this project.',
    url: 'https://github.com/a/b/pull/3',
    connect: true,
  });
});

test('a run’s id is left out', () => {
  assert.deepEqual(whyNot(new Error('r-0123456789ab is working, not ready to merge A run is ready to merge once its checks pass.')), {
    text: 'This run is working, not ready to merge. A run is ready to merge once its checks pass.',
    url: null,
    connect: false,
  });
});

test('no words at all still says something', () => {
  assert.equal(whyNot('').text, 'The core gave no reason.');
  assert.equal(whyNot(undefined).text, 'The core gave no reason.');
});
