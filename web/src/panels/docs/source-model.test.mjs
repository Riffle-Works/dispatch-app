// node --test web/src/panels/docs/source-model.test.mjs  (Node 22.6+ strips the types)
import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  choiceOf,
  docAuthor,
  docFlags,
  folderName,
  folderProblem,
  movable,
  sourceLabel,
} from './source-model.ts';

const places = [
  { id: 'p-app', name: 'App', path: '/src/app' },
  { id: 'p-hb', name: 'Handbook', path: '/src/handbook' },
];
const src = (extra) => ({ project: 'p-app', kind: 'folder', docs: 0, skipped: [], ...extra });

test('the source reads as Dispatch, this repo, or another project', () => {
  assert.equal(choiceOf(null, 'p-app', places), 'core');
  assert.equal(choiceOf(src({ kind: 'core' }), 'p-app', places), 'core');
  assert.equal(choiceOf(src({ folder: 'docs' }), 'p-app', places), 'here');
  assert.equal(choiceOf(src({ folder: 'docs', from: 'p-app' }), 'p-app', places), 'here');
  assert.equal(choiceOf(src({ folder: 'docs', from: 'Handbook' }), 'p-app', places), 'other');
  assert.equal(choiceOf(src({ folder: 'docs', from: '/src/handbook' }), 'p-app', places), 'other');
});

test('the header names the folder, and the project when it is another', () => {
  assert.equal(sourceLabel(src({ kind: 'core' }), 'p-app', places), 'Dispatch');
  assert.equal(sourceLabel(src({ folder: 'docs/' }), 'p-app', places), 'docs/');
  assert.equal(sourceLabel(src({ folder: 'guides', from: 'p-hb' }), 'p-app', places), 'guides/ in Handbook');
  assert.equal(sourceLabel(src({ folder: 'guides', from: 'gone' }), 'p-app', places), 'guides/ in gone');
  assert.equal(folderName('  docs// '), 'docs/');
  assert.equal(folderName(null), '');
});

test('a folder must be relative and stay inside the repo', () => {
  assert.equal(folderProblem('docs'), null);
  assert.equal(folderProblem('docs/guides'), null);
  assert.equal(folderProblem(' '), 'Name a folder.');
  assert.match(folderProblem('/etc'), /Relative/);
  assert.match(folderProblem('~/docs'), /Relative/);
  assert.match(folderProblem('C:\\docs'), /Relative/);
  assert.match(folderProblem('../other'), /\.\./);
  assert.match(folderProblem('docs/./x'), /\./);
  assert.equal(folderProblem('docs..old'), null, 'dots inside a name are fine');
});

test('a doc changed on disk reads as changed outside, not as agent text', () => {
  const doc = (extra) => ({ unreviewed: false, updatedBy: 'human:wyat', ...extra });
  assert.deepEqual(docFlags(doc({})), { outside: false, unreviewed: false, uncommitted: false });
  assert.deepEqual(docFlags(doc({ unreviewed: true, updatedBy: 'repo' })), {
    outside: true,
    unreviewed: false,
    uncommitted: false,
  });
  assert.equal(docFlags(doc({ unreviewed: true, updatedBy: 'run:r-1' })).unreviewed, true);
  // Reviewed, it no longer says so, though the last author is still the repo.
  assert.equal(docFlags(doc({ updatedBy: 'repo' })).outside, false);
  assert.equal(docFlags(doc({ file: { path: 'a.md', uncommitted: true } })).uncommitted, true);
  assert.equal(
    docFlags(doc({ file: { path: 'a.md', uncommitted: null } })).uncommitted,
    false,
    'git could not say'
  );
});

test('a move copies the project’s live team docs the core keeps', () => {
  const d = (extra) => ({ project: 'p-app', scope: 'team', status: 'draft', ...extra });
  const docs = [
    d({}),
    d({ status: 'accepted' }),
    d({ status: 'archived' }),
    d({ scope: 'personal' }),
    d({ project: 'p-hb' }),
    d({ file: { path: 'x.md' } }),
  ];
  assert.equal(movable(docs, 'p-app'), 2);
});

test('the info line names the author, never by id', () => {
  const task = (run) => (run === 'r-1' ? 'T-4 Plan search' : null);
  assert.deepEqual(docAuthor('run:r-1', task), { name: 'T-4 Plan search', run: 'r-1' });
  assert.equal(docAuthor('run:r-9', task), null);
  assert.deepEqual(docAuthor('human:wyat', task), { name: 'wyat' });
  assert.deepEqual(docAuthor('agent:claude', task), { name: 'claude' });
  assert.deepEqual(docAuthor('repo', task), { name: 'repo' });
  assert.equal(docAuthor('', task), null);
});
