// node --test web/src/panels/scripts/model.test.mjs  (Node 22.6+ strips the types)
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { groupScripts, memberOf, runningIn, scriptKey } from './model.ts';

const dev = { name: 'dev', command: 'pnpm run dev', cwd: '/src/app', source: 'package', file: 'package.json' };
const check = { name: 'check', command: 'just check', cwd: '/src/app', source: 'just', file: 'justfile' };
const seed = { name: 'seed.py', command: "'./scripts/seed.py'", cwd: '/src/app', source: 'file', file: 'scripts/seed.py' };
const webDev = { ...dev, cwd: '/src/app/web', file: 'web/package.json' };

test('scripts group by source in a fixed order, pinned ones first as well', () => {
  const groups = groupScripts([seed, check, dev], [scriptKey(seed)]);
  assert.deepEqual(
    groups.map((g) => [g.id, g.items.map((s) => s.name)]),
    [
      ['pinned', ['seed.py']],
      ['package', ['dev']],
      ['just', ['check']],
      ['file', ['seed.py']],
    ]
  );
});

test('no pins, no Pinned group; an unknown source still shows', () => {
  const odd = { ...dev, source: 'cargo' };
  assert.deepEqual(
    groupScripts([odd, dev], []).map((g) => g.id),
    ['package', 'other']
  );
});

test('a script runs in the live terminal started with its command in its folder', () => {
  const t = (id, argv, cwd, state = 'live') => ({ id, argv, cwd, state });
  const terms = [
    t('t1', ['/bin/sh', '-c', 'pnpm run dev'], '/src/app', 'ended'),
    t('t2', ['/bin/sh', '-c', 'pnpm run dev'], '/src/app/web'),
    t('t3', ['/bin/zsh'], '/src/app'),
    t('t4', ['/bin/sh', '-c', 'pnpm run dev'], '/src/app'),
  ];
  assert.equal(runningIn(dev, terms)?.id, 't4');
  assert.equal(runningIn(webDev, terms)?.id, 't2');
  assert.equal(runningIn(check, terms), undefined);
  assert.equal(runningIn(dev, terms.slice(0, 3)), undefined, 'an ended one is not running');
});

test('the same name in two workspace members is two scripts', () => {
  assert.notEqual(scriptKey(dev), scriptKey(webDev));
  assert.equal(memberOf('/src/app', '/src/app/web'), 'web');
  assert.equal(memberOf('/src/app/', '/src/app/web'), 'web');
  assert.equal(memberOf('/src/app', '/src/app'), '');
});
