// node --test web/src/lib/github.test.mjs  (Node 22.6+ strips the types)
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { githubLinks, repoFor, repoIn } from './github.ts';

/** A core that answers each connect in turn: an Error's words refuse it.
 *  `connected`: the projects it says are connected already. */
function setup(...answers) {
  const sent = [];
  const connected = new Set();
  const links = githubLinks({
    connected: async (project) => connected.has(project),
    connect: async (params) => {
      sent.push(params);
      const a = answers.shift();
      if (a instanceof Error) throw a.message;
    },
  });
  return { links, sent, connected };
}
const refusal = async (words, typed = { token: 'ghp_x' }) => setup(new Error(words)).links.connect('p-1', typed);

// What a core that finds both by itself says when it cannot (dispatch-core's github_defaults.rs).
const SIGNED_OUT =
  '`gh` is not signed in to GitHub. Run `dispatch-core integrate connect --project p-1 --provider github --repo acme/my.app --token <token>`.';
const NO_ORIGIN =
  '`my.shop` has no GitHub `origin` remote, and `gh` is not installed. Run `dispatch-core integrate connect --project p-1 --provider github --repo <owner>/<name> --token <token>`.';

test('one click connects, asking the person for nothing', async () => {
  const { links, sent } = setup('ok');
  assert.deepEqual(await links.connect('p-1'), { ok: true });
  assert.deepEqual(sent, [{ project: 'p-1', provider: 'github' }]);
});

test('a core that needs more opens the form, and what is typed there connects', async () => {
  const { links, sent } = setup(new Error('GitHub needs --token'), new Error('GitHub needs --repo owner/name'), 'ok');
  assert.deepEqual(await links.connect('p-1'), { ok: false, say: 'GitHub needs a token.', form: true, repo: null });
  assert.deepEqual(await links.connect('p-1', { repo: '  ', token: 'ghp_x' }), {
    ok: false,
    say: 'GitHub needs a repository (owner/name).',
    form: true,
    repo: null,
  });
  assert.deepEqual(await links.connect('p-1', { repo: ' https://github.com/a/b.git ', token: ' ghp_x ' }), { ok: true });
  assert.deepEqual(sent.slice(1), [
    { project: 'p-1', provider: 'github', token: 'ghp_x' },
    { project: 'p-1', provider: 'github', repo: 'a/b', token: 'ghp_x' },
  ]);
});

test('a project connected already is left as it is, its settings too', async () => {
  const { links, sent, connected } = setup('ok');
  connected.add('p-1');
  const before = links.times('p-1');
  assert.deepEqual(await links.connect('p-1', { token: 'ghp_x' }), { ok: true });
  assert.deepEqual(sent, []);
  assert.ok(links.times('p-1') > before, 'and what was refused before is cleared');
});

test('a refusal is said in plain words', async () => {
  assert.equal((await refusal('a token is one word')).say, 'A token is one word.');
  assert.equal(
    (await refusal('only the operator may connect with their own sign-in; pass --token')).say,
    'Only the operator may connect with their own sign-in; pass a token.'
  );
  assert.equal((await refusal('')).say, 'The core gave no reason.');
});

test('a command to run in a terminal is left out, and the repository it names is kept', async () => {
  assert.deepEqual(await refusal(SIGNED_OUT), {
    ok: false,
    say: 'gh is not signed in to GitHub.',
    form: true,
    repo: 'acme/my.app',
  });
  assert.deepEqual(await refusal(NO_ORIGIN), {
    ok: false,
    say: 'my.shop has no GitHub origin remote, and gh is not installed.',
    form: true,
    repo: null,
  });
  assert.equal((await refusal('It failed. Run dispatch-core integrate connect --token x')).say, 'It failed.');
});

test('with no core to ask, the form would not help', async () => {
  for (const words of [
    'no core is connected',
    'the connection closed',
    'no answer in time',
    'Broken pipe (os error 32)',
    'Connection reset by peer (os error 54)',
  ])
    assert.deepEqual(await refusal(words), { ok: false, say: 'Dispatch couldn’t reach its core. Try again.', form: false, repo: null });
  const gh = await refusal('`gh` could not be asked (No such file or directory (os error 2)). Run `dispatch-core x`.');
  assert.equal(gh.form, true, 'the core answered: only its `gh` did not');
});

test('a token the core repeats is not shown', async () => {
  assert.equal((await refusal('bad credentials: ghp_secret', { token: 'ghp_secret' })).say, 'Bad credentials: •••.');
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

test('a connection made elsewhere is found by looking', async () => {
  const { links, connected } = setup();
  await links.look('p-1');
  assert.equal(links.times('p-1'), 0);
  connected.add('p-1');
  await links.look('p-1');
  assert.equal(links.times('p-1'), 1);
});

test('a repository is read out of a link, or as typed', () => {
  for (const t of [
    'a/b',
    ' a/b/ ',
    'github.com/a/b',
    'www.github.com/a/b',
    'https://www.github.com/a/b.git',
    'https://github.com/a/b/pull/3',
    'https://me:tok@github.com/a/b',
    'git@github.com:a/b.git',
    'ssh://git@ssh.github.com:443/a/b.git',
  ])
    assert.equal(repoIn(t), 'a/b', t);
  for (const t of ['/Users/me/Sites/b', 'a/b/c', 'https://gitlab.com/a/b', 'gitlab.com/a', 'github.com/a', 'https://github.com/a', 'a', '', null])
    assert.equal(repoIn(t), null, String(t));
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
