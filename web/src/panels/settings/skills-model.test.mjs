// node --test web/src/panels/settings/skills-model.test.mjs  (Node 22.6+ strips the types)
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { groupSkills, oneLine } from './skills-model.ts';

const skill = (name, source, extra = {}) => ({ name, source, path: `/x/${name}`, runs: true, overseer: false, ...extra });

test('skills group as Yours, This project, Plugins, leaving out empty groups', () => {
  const groups = groupSkills([
    skill('feature-dev:review', 'plugin'),
    skill('deploy', 'project'),
    skill('commit', 'user'),
    skill('tidy', 'user'),
  ]);
  assert.deepEqual(
    groups.map((g) => [g.title, g.skills.map((s) => s.name)]),
    [
      ['Yours', ['commit', 'tidy']],
      ['This project', ['deploy']],
      ['Plugins', ['feature-dev:review']],
    ]
  );
  assert.deepEqual(groupSkills([skill('commit', 'user')]).map((g) => g.title), ['Yours']);
  assert.deepEqual(groupSkills([]), []);
});

test('a description shows as its first line', () => {
  assert.equal(oneLine('Use when shipping.\nThen more detail.'), 'Use when shipping.');
  assert.equal(oneLine('\n  Lead   with\tthe action  \n'), 'Lead with the action');
  assert.equal(oneLine('  \n '), undefined);
  assert.equal(oneLine(null), undefined);
  assert.equal(oneLine(undefined), undefined);
});
