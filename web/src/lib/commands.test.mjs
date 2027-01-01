// node --test web/src/lib/commands.test.mjs
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { folderFor, projectNamed, runnable } from './commands.ts';

test('only shell blocks can be run, exactly as shown', () => {
  const source = "cd web &&\n  pnpm build   # it's \"quoted\" \\\n  --flag\n";
  for (const lang of ['sh', 'bash', 'zsh', 'shell', 'BASH']) assert.equal(runnable(lang, source), source, lang);
  for (const lang of [undefined, '', 'ts', 'json', 'python', 'fish', 'text', 'diff', 'powershell'])
    assert.equal(runnable(lang, source), null, String(lang));
  assert.equal(runnable('sh', '  \n'), null);
});

test('a console block gives its commands without prompts or output', () => {
  assert.equal(runnable('console', '$ make\nok\n$ make test\n3 passed'), 'make\nmake test');
  assert.equal(runnable('console', '% ls -la'), 'ls -la');
  assert.equal(runnable('console', '$ curl a \\\n>   -o b\nsaved'), 'curl a \\\n  -o b');
});

test('a console block that is not plain gives nothing', () => {
  for (const s of [
    'make\nok',
    'Last login: Tue\n$ make',
    '$ make\n# make install',
    '$ make\n% ls',
    '$ echo "a\n> b"',
    '$ cat <<EOF\n> a\n> EOF',
    '$ make \\',
    '$ make \\\nrm -rf x',
    '$ make # in C:\\\n> rm -rf x',
    ...[';', '&', '|', '(', ')', '`'].map((c) => `$ make${c}# C:\\\n> rm -rf x`),
  ])
    assert.equal(runnable('console', s), null, s);
});

test('a shell block written with its prompt is not run as shown', () => {
  assert.equal(runnable('sh', '$ make'), null);
  assert.equal(runnable('bash', '\n% make'), null);
  assert.equal(runnable('sh', '$HOME/bin/x'), '$HOME/bin/x');
});

test('a command with characters that do not show has no play', () => {
  for (const c of ['\u200b', '\u202e', '\u2066', '\ufeff', '\u0007', '\u001b', '\r', '\u00ad', '\u180e', '\u{e0041}'])
    assert.equal(runnable('sh', `ls ${c}x`), null, c.codePointAt(0).toString(16));
  assert.equal(runnable('sh', "echo 'héllo 🎉'\tx"), "echo 'héllo 🎉'\tx");
});

test('the project a message names is its one linked project', () => {
  const runs = [{ id: 'r-1', project: 'p-b' }];
  assert.equal(projectNamed('See [A](dispatch:task/p-a/t-1) and [B](dispatch:task/p-a/t-2)', runs), 'p-a');
  assert.equal(projectNamed('[run](dispatch:run/r-1)', runs), 'p-b');
  assert.equal(projectNamed('[A](dispatch:project/p-a) [run](dispatch:run/r-1)', runs), null);
  assert.equal(projectNamed('[run](dispatch:run/r-gone) nothing', runs), null);
});

test('a command runs in the first preferred project with a folder here, else home', () => {
  const projects = [{ id: 'p-a', path: '/a' }, { id: 'p-b', path: '/b' }, { id: 'p-c' }];
  assert.equal(folderFor(projects, [null, 'p-c', 'p-b', 'p-a'])?.path, '/b');
  assert.equal(folderFor(projects, ['p-c', undefined]), undefined);
});
