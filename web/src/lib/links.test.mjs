// node --test web/src/lib/links.test.mjs  (Node 22.6+ strips the types)
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { knownAt, linkIds, lookupOf, nameIds } from './ids.ts';
import { find, fold, insert, itemsOf, linkCopied, linksIn, linkTo, parts, plainLinks, put, retyped, searchAt, unfold } from './links.ts';

const task = (id, project, key, title, more = {}) => ({ id, project, key, fields: { title, status: 'todo', updated: '2026-12-01', ...more } });
const projects = [
  { id: 'p-1', name: 'web' },
  { id: 'p-2', name: 'api' },
];
const tasks = [
  task('e-10', 'p-1', 'WEB-1', 'Go to market', { kind: 'initiative' }),
  task('e-11', 'p-1', 'WEB-2', 'Billing', { kind: 'project', parent: 'e-10' }),
  task('e-12', 'p-1', 'WEB-3', 'Beta', { kind: 'milestone', parent: 'e-11' }),
  task('e-21', 'p-2', 'API-1', 'Billing', { kind: 'project' }),
  task('e-22', 'p-2', 'API-2', 'Beta', { kind: 'milestone', parent: 'e-21' }),
  task('t-31', 'p-1', 'WEB-4', 'Fix login', { updated: '2026-12-20' }),
  task('t-32', 'p-2', 'API-3', 'Billing emails', { status: 'done' }),
  task('t-33', 'p-1', 'WEB-5', 'Old thing', { archivedAt: '2026-01-01' }),
];
const items = itemsOf(tasks, projects);
const hrefs = (q, here) => find(items, q, here).map((i) => i.href.replace('dispatch:', ''));

test('a link says its words and where it goes, whatever is in the words', () => {
  const words = 'WEB-9 · Use [x] *now* \\ `ok`';
  const text = `see ${linkTo(words, 'dispatch:task/p-1/t-1')}, then [docs](https://x.y/a) ok`;
  assert.deepEqual(linksIn(text).map((l) => [l.words, l.href]), [[words, 'dispatch:task/p-1/t-1']]);
  assert.equal(parts(text).length, 3);
  assert.equal(plainLinks(text), `see ${words}, then [docs](https://x.y/a) ok`);
  assert.deepEqual(parts('no links [here'), ['no links [here']);
});

test('only an address of Dispatch makes a link', () => {
  for (const bad of ['[a](javascript:alert(1))', '[a](file:///etc/passwd)', '[a](dispatch: x)', '[a]\n(dispatch:run/r-1)'])
    assert.deepEqual(linksIn(bad), []);
});

test('a message box shows names and gives back the same message', () => {
  const sent = `Move ${linkTo('Fix [a]', 'dispatch:task/p-1/t-1')} to ${linkTo('Beta', 'dispatch:task/p-1/e-1')}.`;
  const box = unfold(sent);
  assert.equal(box.text, 'Move Fix [a] to Beta.');
  assert.deepEqual(box.marks.map((m) => box.text.slice(m.start, m.end)), ['Fix [a]', 'Beta']);
  assert.equal(fold(box), sent);
});

test('typing around a link keeps it, typing inside it lets it go', () => {
  const box = unfold(`a ${linkTo('Beta', 'dispatch:task/p-1/e-1')} b ${linkTo('Beta', 'dispatch:task/p-2/e-2')}`);
  const names = (b) => b.marks.map((m) => [b.text.slice(m.start, m.end), m.href.slice(-3)]);
  const both = [['Beta', 'e-1'], ['Beta', 'e-2']];
  assert.deepEqual(names(retyped(box, 'so a Beta b Beta', 3)), both);
  assert.deepEqual(names(retyped(box, 'a Beta b Beta!', 14)), both);
  assert.deepEqual(names(retyped(box, 'a Beta and b Beta', 10)), both);
  assert.deepEqual(names(retyped(box, 'a Beeta b Beta', 5)), [both[1]]);
  assert.deepEqual(names(retyped(box, 'a  b Beta', 2)), [both[1]]);
  // The same letter again, right before the link: typed at the caret, so before it.
  const b2 = unfold(`B${linkTo('Beta', 'dispatch:task/p-1/e-1')}`);
  assert.deepEqual(retyped(b2, 'BBBeta', 2).marks, [{ start: 2, end: 6, href: 'dispatch:task/p-1/e-1' }]);
});

test('no edit ever leaves a link on other words', () => {
  let seed = 7;
  const roll = (n) => (seed = (seed * 1103515245 + 12345) % 2147483648) % n;
  const letters = 'aB [](\\)@·\n';
  for (let round = 0; round < 300; round++) {
    let box = unfold(`ab ${linkTo('B[a]B', 'dispatch:task/p/t-1')}a${linkTo('aa', 'dispatch:task/p/t-2')}`);
    for (let i = 0; i < 12; i++) {
      const from = roll(box.text.length + 1);
      const to = Math.min(box.text.length, from + roll(3));
      const typed = Array.from({ length: roll(3) }, () => letters[roll(letters.length)]).join('');
      box = retyped(box, box.text.slice(0, from) + typed + box.text.slice(to), from + typed.length);
      for (const m of box.marks) assert.equal(box.text.slice(m.start, m.end), m.href.endsWith('1') ? 'B[a]B' : 'aa');
      assert.deepEqual(unfold(fold(box)), { text: box.text, marks: box.marks });
    }
  }
});

test('an @ searches with the words after it, spaces and all', () => {
  const at = (text, marks = []) => searchAt({ text, marks }, text.length);
  assert.deepEqual(at('see @'), { start: 4, query: '' });
  assert.deepEqual(at('see @fix lo'), { start: 4, query: 'fix lo' });
  assert.equal(at('mail a@b'), null);
  assert.equal(at('see @ then'), null);
  assert.equal(at('one @two\nthree'), null);
  assert.equal(at('@Beta', [{ start: 0, end: 5, href: 'dispatch:task/p/e' }]), null);
});

test('a pick takes the place of what was typed', () => {
  const next = put({ text: 'see @bet now', marks: [] }, 4, 8, 'Beta', 'dispatch:task/p-1/e-12');
  assert.equal(next.text, 'see Beta now');
  assert.equal(next.caret, 8);
  assert.equal(fold(next), 'see [Beta](dispatch:task/p-1/e-12) now');
});

test('the address Copy link gives pastes as a link', () => {
  const paste = (text) => linkCopied(text, (i) => i.title, () => items);
  assert.equal(paste('see dispatch://task/p-1/WEB-4.'), 'see [Fix login](dispatch:task/p-1/t-31).');
  assert.equal(paste('dispatch://task/p-1/e-12'), '[Beta](dispatch:task/p-1/e-12)');
  assert.equal(paste('dispatch://task/p-9/WEB-4'), 'dispatch://task/p-9/WEB-4');
  const box = insert(unfold(`a ${linkTo('Beta', 'dispatch:task/p-1/e-12')}`), 1, 2, paste(' dispatch://task/p-1/WEB-4 '));
  assert.equal(fold(box), 'a [Fix login](dispatch:task/p-1/t-31) [Beta](dispatch:task/p-1/e-12)');
  assert.equal(box.caret, 12);
});

test('a search finds all four kinds, and each says which one it is', () => {
  assert.deepEqual(hrefs('go to'), ['task/p-1/e-10']);
  assert.deepEqual(hrefs('web-4'), ['task/p-1/t-31']);
  assert.deepEqual(hrefs('billing'), ['task/p-1/e-11', 'task/p-2/e-21', 'task/p-2/t-32', 'task/p-1/e-12', 'task/p-2/e-22']);
  assert.deepEqual(hrefs('beta', 'p-2'), ['task/p-2/e-22', 'task/p-1/e-12'], "the board in view's own first");
  assert.deepEqual(hrefs('milestone api'), ['task/p-2/e-22'], 'a kind and a place are words too');
  const [a, b] = find(items, 'beta');
  assert.deepEqual([a.where, b.where].sort(), ['Billing › api', 'Billing › web']);
  assert.equal(hrefs('web')[0], 'project/p-1');
  assert.deepEqual(hrefs('old thing'), [], 'archived');
  assert.deepEqual(hrefs('zzz'), []);
});

test('with nothing typed, the open things last changed', () => {
  assert.equal(hrefs('')[0], 'task/p-1/t-31');
  assert.ok(!hrefs('').includes('task/p-2/t-32'), 'done ones wait to be asked for');
});

const lookup = lookupOf({ tasks, runs: [], projects, sessions: [] });

test("a link goes by the name a thing has now, and a teammate's by its id", () => {
  const sent = linkTo('Old name', 'dispatch:task/p-1/t-31');
  assert.equal(nameIds(`Fix ${sent}`, lookup), 'Fix WEB-4 · Fix login');
  assert.equal(knownAt('dispatch:task/p-theirs/e-12', lookup).label, 'Beta');
  assert.equal(knownAt('dispatch:task/p-1/WEB-3', lookup).label, 'WEB-3', 'a key in the place of the id');
  assert.equal(knownAt('dispatch:task/p-1/t-gone', lookup), undefined);
  assert.equal(knownAt('dispatch:run/t-31', lookup), undefined, 'never another kind of thing');
  assert.equal(nameIds(linkTo('Gone', 'dispatch:task/p-1/t-gone'), lookup), 'Gone');
});

test('a key links and keeps the words around it', () => {
  assert.equal(linkIds('WEB-4 Fix login is next', lookup), '[WEB-4](dispatch:task/p-1/t-31 "WEB-4") Fix login is next');
  assert.equal(linkIds('UTF-8, `WEB-4` and [WEB-4](https://x)', lookup), 'UTF-8, `WEB-4` and [WEB-4](https://x)');
  assert.equal(linkIds(linkTo('t-31', 'dispatch:task/p-1/t-31'), lookup), '[t-31](dispatch:task/p-1/t-31)');
});

test('a key two projects share links only when its title says which', () => {
  const two = lookupOf({
    tasks: [task('t-1', 'p-1', 'DIS-7', 'Fix login'), task('t-2', 'p-2', 'DIS-7', 'Add search')],
    runs: [],
    projects,
    sessions: [],
  });
  assert.equal(linkIds('DIS-7 is done', two), 'DIS-7 is done');
  assert.equal(linkIds('DIS-7 "Add search" is done', two), '[DIS-7](dispatch:task/p-2/t-2 "DIS-7") "Add search" is done');
  assert.equal(linkIds('**DIS-7** · Fix login', two), '**[DIS-7](dispatch:task/p-1/t-1 "DIS-7")** · Fix login');
  assert.equal(knownAt('dispatch:task/p-2/DIS-7', two).href, 'dispatch:task/p-2/t-2');
});

test('the same id on two boards: a link opens the one it names', () => {
  const two = lookupOf({ tasks: [task('t-1', 'p-1', 'WEB-1', 'One'), task('t-1', 'p-2', 'API-1', 'Two')], runs: [], projects, sessions: [] });
  assert.equal(knownAt('dispatch:task/p-1/t-1', two).title, 'One');
  assert.equal(knownAt('dispatch:task/p-2/t-1', two).title, 'Two');
});

test('the old key of a task that moved still names it', () => {
  const moved = lookupOf({ tasks: [task('t-9', 'p-2', 'API-9', 'Moved', { movedFrom: ['WEB-8'] })], runs: [], projects, sessions: [] });
  assert.equal(linkIds('WEB-8', moved), '[WEB-8](dispatch:task/p-2/t-9 "WEB-8")');
});
