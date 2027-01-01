// node --test web/src/lib/github.test.mjs  (Node 22.6+ strips the types)
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { githubLinks, repoFor, repoIn } from './github.ts';

/** A core that answers each connect in turn: an Error's words refuse it. */
function setup(...answers) {
  const sent = [];
  const links = githubLinks(async (params) => {
    sent.push(params);
    const a = answers.shift();
    if (a instanceof Error) throw a.message;
  });
  return { links, sent };
}

test('one click connects, asking the person for nothing', async () => {
  const { links, sent } = setup('ok');
  assert.deepEqual(await links.connect('p-1'), { ok: true });
  assert.deepEqual(sent, [{ project: 'p-1', provider: 'github' }]);
});

test('a core that needs more opens the form, and what is typed there connects', async () => {
  const { links, sent } = setup(new Error('GitHub needs --token'), new Error('GitHub needs --repo owner/name'), 'ok');
  assert.deepEqual(await links.connect('p-1'), { ok: false, say: 'GitHub needs a token.', form: true });
  assert.deepEqual(await links.connect('p-1', { repo: '  ', token: 'ghp_x' }), {
    ok: false,
    say: 'GitHub needs a repository (owner/name).',
    form: true,
  });
  assert.deepEqual(await links.connect('p-1', { repo: ' https://github.com/a/b.git ', token: ' ghp_x ' }), { ok: true });
  assert.deepEqual(sent.slice(1), [
    { project: 'p-1', provider: 'github', token: 'ghp_x' },
    { project: 'p-1', provider: 'github', repo: 'a/b', token: 'ghp_x' },
  ]);
});

test('a refusal is said in plain words', async () => {
  const say = async (words) => (await setup(new Error(words)).links.connect('p-1', { token: 'ghp_x' })).say;
  assert.equal(await say('a token is one word'), 'A token is one word.');
  assert.equal(
    await say('only the operator may connect with their own sign-in; pass --token'),
    'Only the operator may connect with their own sign-in; pass a token.'
  );
  assert.equal(await say(''), 'The core gave no reason.');
});

test('with no core to ask, the form would not help', async () => {
  for (const words of ['no core is connected', 'the connection closed', 'no answer in time']) {
    const { links } = setup(new Error(words));
    assert.deepEqual(await links.connect('p-1'), { ok: false, say: 'Dispatch couldn’t reach its core. Try again.', form: false });
  }
});

test('a token the core repeats is not shown', async () => {
  const { links } = setup(new Error('bad credentials: ghp_secret'));
  assert.equal((await links.connect('p-1', { token: 'ghp_secret' })).say, 'Bad credentials: •••.');
});

test('connecting clears what was refused before it, in that project only', async () => {
  const { links } = setup(new Error('GitHub needs --token'), 'ok');
  const mine = links.times('p-1');
  const other = links.times('p-2');
  let told = 0;
  const stop = links.subscribe(() => told++);

  await links.connect('p-1');
  assert.equal(links.times('p-1'), mine, 'a refused connect clears nothing');
  assert.equal(told, 0);

  await links.connect('p-1', { token: 'ghp_x' });
  assert.ok(links.times('p-1') > mine);
  assert.equal(links.times('p-2'), other);
  assert.equal(told, 1, 'so what shows the message draws again');
  stop();
});

test('a repository is read out of a link, or as typed', () => {
  assert.equal(repoIn('https://github.com/a/b/pull/3'), 'a/b');
  assert.equal(repoIn('git@github.com:a/b.git'), 'a/b');
  assert.equal(repoIn('a/b'), 'a/b');
  assert.equal(repoIn('/Users/me/Sites/b'), null, 'a folder is not a repository');
  assert.equal(repoIn('https://gitlab.com/a/b'), null);
  assert.equal(repoIn(null), null);
});

test('the form starts with the repository the project’s pull requests are in', () => {
  const runs = [
    { project: 'p-2', pr: { url: 'https://github.com/x/y/pull/1' } },
    { project: 'p-1', pr: null },
    { project: 'p-1', pr: { url: 'https://github.com/a/b/pull/3' } },
  ];
  assert.equal(repoFor('p-1', runs), 'a/b');
  assert.equal(repoFor('p-3', runs), null);
  assert.equal(repoFor('p-1', runs, 'https://github.com/c/d/pull/9'), 'c/d', 'the refusal’s own link first');
});
