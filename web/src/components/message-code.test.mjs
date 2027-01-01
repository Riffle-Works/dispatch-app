// node --test web/src/components/message-code.test.mjs
// The real message renderer in a DOM: what a code block's copy button copies.
// Wrapping is CSS, so the DOM's text has to hold no breaks of its own either.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { Window } from 'happy-dom';
import { createServer } from 'vite';

const LONG = `\tcurl -H 'Accept: */*' "https://example.com/${'a1b2c3d4/'.repeat(120)}?q=1"   # <ok> & "done"  `;
const SOURCE = `if true; then\n${LONG}\n\n    indented\nfi`;
const fenced = (code, lang = '') => `Run this:\n\n\`\`\`${lang}\n${code}\n\`\`\`\n\nThen wait.`;

const window = new Window({ url: 'http://localhost/' });
let vite, react, createRoot, renderers;
let copied = [];
let refuse = false;

before(async () => {
  for (const k of ['document', 'HTMLElement', 'Element', 'Node', 'getComputedStyle', 'requestAnimationFrame', 'cancelAnimationFrame'])
    globalThis[k] = typeof window[k] === 'function' && !/^[A-Z]/.test(k) ? window[k].bind(window) : window[k];
  globalThis.window = window;
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  Object.defineProperty(globalThis, 'navigator', { value: window.navigator, configurable: true });
  Object.defineProperty(window.navigator, 'clipboard', {
    value: { writeText: async (t) => (refuse ? Promise.reject(new Error('denied')) : void copied.push(t)) },
    configurable: true,
  });
  vite = await createServer({
    root: fileURLToPath(new URL('../..', import.meta.url)),
    server: { middlewareMode: true, hmr: false, watch: null, ws: false },
    optimizeDeps: { noDiscovery: true },
    appType: 'custom',
    logLevel: 'error',
  });
  react = await import('react');
  ({ createRoot } = await import('react-dom/client'));
  renderers = {
    chat: (await vite.ssrLoadModule('/src/components/MarkdownRender.tsx')).default,
    comment: (await vite.ssrLoadModule('/src/views/issue/CommentMarkdown.tsx')).default,
  };
});

after(async () => {
  await vite?.close();
  await window.happyDOM.close();
});

async function show(content, which = 'chat') {
  copied = [];
  refuse = false;
  const host = window.document.createElement('div');
  window.document.body.replaceChildren(host);
  const root = createRoot(host);
  await react.act(async () => root.render(react.createElement(renderers[which], { content })));
  const buttons = () => [...host.querySelectorAll('button')];
  const click = (b) => react.act(async () => b.click());
  return { host, buttons, click, done: () => react.act(async () => root.unmount()) };
}

for (const which of ['chat', 'comment']) {
  test(`${which}: a block with a very long line copies its exact source`, async () => {
    const v = await show(fenced(SOURCE, 'sh'), which);
    const [copy] = v.buttons();
    assert.equal(copy?.getAttribute('aria-label'), 'Copy code');
    await v.click(copy);
    assert.deepEqual(copied, [SOURCE]);
    assert.equal(copy.getAttribute('aria-label'), 'Copied');
    assert.match(copy.textContent, /Copied/);
    await v.done();
  });
}

test('the block shows the source as written, with no breaks added', async () => {
  for (const lang of ['', 'sh', 'ts', 'json']) {
    const v = await show(fenced(SOURCE, lang));
    assert.equal(v.host.querySelector('pre').textContent, SOURCE, lang);
    await v.done();
  }
});

test('each block copies its own code; inline code has no button', async () => {
  const v = await show('Use `npm`.\n\n```\none\n```\n\n- item\n\n  ```js\n  two\n  ```\n\n      three\n');
  assert.equal(v.buttons().length, 3);
  for (const b of v.buttons()) await v.click(b);
  assert.deepEqual(copied, ['one', 'two', '    three'].map((s) => s.trim()));
  await v.done();
});

test('blank lines at the end of a block are part of it', async () => {
  const v = await show(fenced('a\n\n'));
  await v.click(v.buttons()[0]);
  assert.deepEqual(copied, ['a\n\n']);
  await v.done();
});

test('a copy the system refuses is not called copied', async () => {
  const v = await show(fenced('a'));
  refuse = true;
  await v.click(v.buttons()[0]);
  assert.equal(v.buttons()[0].getAttribute('aria-label'), 'Copy code');
  await v.done();
});
