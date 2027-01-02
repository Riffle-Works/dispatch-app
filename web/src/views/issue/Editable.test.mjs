// node --test web/src/views/issue/Editable.test.mjs
// The title and description fields as a person meets them, in a DOM, while
// the task changes under them.
import assert from 'node:assert/strict';
import { after, afterEach, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { Window } from 'happy-dom';
import { createServer } from 'vite';

const window = new Window({ url: 'http://localhost/' });
let vite, react, createRoot, fields;
let root = null;

before(async () => {
  for (const k of ['document', 'HTMLElement', 'Element', 'Node', 'localStorage', 'getComputedStyle', 'requestAnimationFrame', 'cancelAnimationFrame'])
    globalThis[k] = typeof window[k] === 'function' && !/^[A-Z]/.test(k) ? window[k].bind(window) : window[k];
  globalThis.window = window;
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  Object.defineProperty(globalThis, 'navigator', { value: window.navigator, configurable: true });
  vite = await createServer({
    root: fileURLToPath(new URL('../../..', import.meta.url)),
    // Its own, so test files run side by side.
    cacheDir: 'node_modules/.vite/editable-test',
    server: { middlewareMode: true, hmr: false, watch: null, ws: false },
    optimizeDeps: { noDiscovery: true },
    appType: 'custom',
    logLevel: 'error',
  });
  react = await import('react');
  ({ createRoot } = await import('react-dom/client'));
  fields = await vite.ssrLoadModule('/src/views/issue/Editable.tsx');
});
after(async () => {
  await vite?.close();
  await window.happyDOM.close();
});
afterEach(async () => {
  await react.act(async () => root?.unmount());
  root = null;
});

/** A field on a task at revision 3; `saves` answers each save. */
async function field(name, saves = () => true) {
  const host = window.document.createElement('div');
  window.document.body.replaceChildren(host);
  root = createRoot(host);
  const sent = [];
  const onSave = async (v, base) => (sent.push([v, base]), saves(v, base));
  const show = (value, rev) => react.act(async () => root.render(react.createElement(fields[name], { value, rev, onSave })));
  const area = () => host.querySelector('textarea');
  await show('old text', 3);
  return {
    host,
    sent,
    show,
    area,
    open: () => react.act(async () => (name === 'BodyField' ? host.querySelector('[role="button"]').click() : area().focus())),
    type: (value) =>
      react.act(async () => {
        Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value').set.call(area(), value);
        area().dispatchEvent(new window.Event('input', { bubbles: true }));
      }),
    leave: () => react.act(async () => area().blur()),
  };
}

for (const name of ['BodyField', 'TitleField']) {
  test(`${name}: opened, changed by someone else, and left: nothing is saved`, async () => {
    const f = await field(name);
    await f.open();
    await f.show('their text', 4);
    await f.leave();
    assert.deepEqual(f.sent, []);
    assert.equal((f.area()?.value ?? f.host.textContent).trim(), 'their text');
  });

  test(`${name}: an edit goes out over the revision it began from`, async () => {
    const f = await field(name);
    await f.open();
    await f.type('my text');
    await f.show('their text', 4);
    await f.leave();
    assert.deepEqual(f.sent, [['my text', 3]]);
  });
}

test('a description that was not saved stays open with what was typed', async () => {
  const f = await field('BodyField', () => false);
  await f.open();
  await f.type('my long text');
  await f.show('their text', 4);
  await f.leave();
  assert.equal(f.area()?.value, 'my long text');
});
