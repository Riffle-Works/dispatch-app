// node --test web/src/shell/new-task.test.mjs
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { closeNewTask, isNewTaskKey, newTaskNow, openNewTask } from './new-task.ts';

const key = (k, more = {}) => ({
  key: k,
  metaKey: false,
  ctrlKey: false,
  altKey: false,
  shiftKey: false,
  repeat: false,
  defaultPrevented: false,
  isComposing: false,
  ...more,
});
/** An element inside one that matches `inside`. */
const within = (inside) => ({ closest: (sel) => (sel.split(',').includes(inside) ? {} : null) });
const page = { closest: () => null };

test('a bare c on the page asks for a new task, caps lock or not', () => {
  assert.equal(isNewTaskKey(key('c'), page), true);
  assert.equal(isNewTaskKey(key('C'), page), true);
  assert.equal(isNewTaskKey(key('c'), null), true);
  assert.equal(isNewTaskKey(key('x'), page), false);
});

test('⌘C and friends stay what they are', () => {
  for (const m of ['metaKey', 'ctrlKey', 'altKey', 'shiftKey']) assert.equal(isNewTaskKey(key('c', { [m]: true }), page), false);
  for (const m of ['repeat', 'defaultPrevented', 'isComposing']) assert.equal(isNewTaskKey(key('c', { [m]: true }), page), false);
});

test('a c typed into a field, menu or dialog is just a letter', () => {
  for (const el of ['input', 'textarea', '[contenteditable=true]', '[role=menu]', '[role=listbox]', '[role=dialog]'])
    assert.equal(isNewTaskKey(key('c'), within(el)), false, el);
});

test('opening remembers the project, and closing keeps it while the dialog leaves', () => {
  openNewTask('p-1');
  assert.deepEqual(newTaskNow(), { open: true, project: 'p-1' });
  closeNewTask();
  assert.deepEqual(newTaskNow(), { open: false, project: 'p-1' });
  openNewTask();
  assert.deepEqual(newTaskNow(), { open: true, project: null });
  closeNewTask();
});
