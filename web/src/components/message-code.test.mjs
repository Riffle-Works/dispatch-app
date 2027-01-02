// node --test web/src/components/message-code.test.mjs
// The real message renderer in a DOM: what a code block's copy button copies.
// Wrapping is CSS, so the DOM's text has to hold no breaks of its own either.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { mockIPC } from '@tauri-apps/api/mocks';
import { Window } from 'happy-dom';
import { createServer } from 'vite';

const LONG = `\tcurl -H 'Accept: */*' "https://example.com/${'a1b2c3d4/'.repeat(120)}?q=1"   # <ok> & "done"  `;
const SOURCE = `if true; then\n${LONG}\n\n    indented\nfi`;
const fenced = (code, lang = '') => `Run this:\n\n\`\`\`${lang}\n${code}\n\`\`\`\n\nThen wait.`;

const SNAPSHOT = {
  core: { state: 'connected' },
  seq: 1,
  lists: {
    tasks: [{ id: 't-30046c1c', project: 'p-939854', key: 'APP-3', fields: { title: 'Attach images' } }],
    runs: [],
    projects: [{ id: 'p-939854', name: 'web' }],
    sessions: [],
  },
  overseer: { items: [] },
};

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
  globalThis.location = window.location;
  Object.defineProperty(globalThis, 'localStorage', { value: window.localStorage, configurable: true });
  // The core's lists, as the app gets them, so the chat knows the ids below.
  mockIPC((cmd) => (cmd === 'snapshot' ? SNAPSHOT : null), { shouldMockEvents: true });
  vite = await createServer({
    root: fileURLToPath(new URL('../..', import.meta.url)),
    // Its own, so test files run side by side.
    cacheDir: 'node_modules/.vite/message-code-test',
    server: { middlewareMode: true, hmr: false, watch: null, ws: false },
    optimizeDeps: { noDiscovery: true },
    appType: 'custom',
    logLevel: 'error',
  });
  react = await import('react');
  ({ createRoot } = await import('react-dom/client'));
  await (await vite.ssrLoadModule('/src/core/store.ts')).connect();
  // The chat's own component; its renderer loads lazily, so load it first.
  await vite.ssrLoadModule('/src/components/MarkdownRender.tsx');
  renderers = {
    chat: (await vite.ssrLoadModule('/src/components/IdText.tsx')).IdMarkdown,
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
  for (let i = 0; i < 100 && !host.querySelector('pre'); i++) await react.act(() => new Promise((r) => setTimeout(r, 10)));
  const buttons = () => [...host.querySelectorAll('button')].filter((b) => /cop/i.test(b.getAttribute('aria-label') ?? ''));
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

// Every way Markdown writes a code block, holding words the callers turn into links outside code.
const WORDS = '@Injectable() t-30046c1c p-939854';
const FORMS = {
  'a backtick fence': `\`\`\`\n${WORDS}\n\`\`\``,
  'a tilde fence': `~~~\n${WORDS}\n~~~`,
  'an unclosed fence': `~~~\n${WORDS}`,
  'an indented block': `    ${WORDS}`,
  'a fence holding a fence': `\`\`\`\`\n\`\`\`\n${WORDS}\n\`\`\`\n\`\`\`\``,
  'a fence in a list': `1. one\n   - two\n\n     ~~~\n     ${WORDS}\n     ~~~`,
  'a fence in a quote': `> ~~~\n> ${WORDS}\n> ~~~`,
};
for (const which of ['chat', 'comment']) {
  for (const [form, md] of Object.entries(FORMS)) {
    test(`${which}: ids and handles in ${form} copy as written`, async () => {
      const v = await show(`For @ada, t-30046c1c:\n\n${md}`, which);
      const want = form === 'a fence holding a fence' ? `\`\`\`\n${WORDS}\n\`\`\`` : WORDS;
      assert.equal(v.buttons().length, 1);
      await v.click(v.buttons()[0]);
      assert.deepEqual(copied, [want]);
      assert.equal(v.host.querySelector('pre').textContent, want);
      // Outside code they are still links.
      const prose = v.host.querySelector('p');
      if (which === 'chat') assert.equal(prose.querySelector('button')?.textContent, 'APP-3 · Attach images');
      else assert.equal(prose.querySelector('span')?.textContent, '@ada');
      await v.done();
    });
  }
}

test('long lines wrap and nothing scrolls sideways', async () => {
  const v = await show(fenced(SOURCE));
  const code = v.host.querySelector('pre > code');
  assert.ok(code.classList.contains('whitespace-pre-wrap'), 'keeps indentation, wraps at spaces');
  assert.ok(code.classList.contains('[overflow-wrap:anywhere]'), 'breaks an unbroken string');
  assert.doesNotMatch(v.host.innerHTML, /overflow-(x-)?(auto|scroll)/);
  await v.done();
});

test('hidden characters are written out, and copied as they are', async () => {
  const code = 'echo a\u202eb\u0007\u200b';
  for (const lang of ['', 'ts']) {
    const v = await show(fenced(code, lang));
    assert.equal(v.host.querySelector('pre').textContent, 'echo aU+202EbU+0007 U+200B');
    assert.match(v.host.textContent, /Hidden characters/);
    await v.click(v.buttons()[0]);
    assert.deepEqual(copied, [code]);
    await v.done();
  }
  const plain = await show(fenced('a\tb 👩‍👩‍👧'));
  assert.doesNotMatch(plain.host.textContent, /Hidden characters|U\+/);
  await plain.done();
});

test('a bare carriage return shows as the new line it pastes as', async () => {
  const v = await show(fenced('# note\rsome-command'));
  assert.equal(v.host.querySelector('pre').textContent, '# note\nsome-command');
  await v.click(v.buttons()[0]);
  assert.deepEqual(copied, ['# note\rsome-command']);
  await v.done();
});

test('a line too long to colour shows plain, and only that line', async () => {
  const long = '/*'.repeat(1_500);
  const v = await show(fenced(`const a = 1;\n${long}`, 'ts'));
  const [short, plain] = v.host.querySelector('pre code').children;
  assert.ok(short.children.length > 0);
  assert.equal(plain.children.length, 0);
  assert.equal(plain.textContent, long);
  await v.done();
});

test('a block too long to colour shows plain', async () => {
  const code = 'const a = 1;\n'.repeat(5_000).trimEnd();
  const v = await show(fenced(code, 'ts'));
  assert.equal(v.host.querySelectorAll('pre code span span').length, 0);
  assert.equal(v.host.querySelector('pre').textContent, code);
  await v.done();
});

test('a long fence language gives way to the button', async () => {
  const v = await show(fenced('a', 'x'.repeat(200)));
  const label = [...v.host.querySelectorAll('span')].find((s) => s.textContent === 'x'.repeat(200) && !s.children.length);
  assert.ok(label.classList.contains('truncate') && label.classList.contains('min-w-0'));
  await v.done();
});

test('a copy the system refuses says so', async () => {
  const v = await show(fenced('a'));
  refuse = true;
  await v.click(v.buttons()[0]);
  assert.equal(v.buttons()[0].getAttribute('aria-label'), "Couldn't copy");
  assert.equal(v.host.querySelector('[role=status]').textContent, "Couldn't copy");
  await v.done();
});
