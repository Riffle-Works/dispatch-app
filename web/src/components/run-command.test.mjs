// node --test web/src/components/run-command.test.mjs
// Play on a message's commands, in a DOM, over a core that only remembers
// what it was asked: what is sent, where, how it is told, and the panel.
import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { Window } from 'happy-dom';
import { createServer } from 'vite';

const window = new Window({ url: 'http://localhost/' });
let vite, react, createRoot, Render, RunContext, Dock, open, nav, connect;

// The app's host: events out, `call` in.
const handlers = new Map();
const listeners = new Map();
let calls = [];
let old = false;
let terminals = [];
let seq = 1;
const projects = [
  { id: 'p-a', name: 'App', path: '/src/app' },
  { id: 'p-b', name: 'Core', path: '/src/core' },
  { id: 'p-c', name: 'Elsewhere' },
];
const lists = () => ({ projects, terminals: [...terminals], tasks: [], runs: [], sessions: [] });
const emit = (event, payload) =>
  react.act(async () => {
    for (const id of listeners.get(event) ?? []) handlers.get(id)({ event, id, payload });
    await new Promise((r) => setTimeout(r, 40));
  });
const sendLists = () => emit('core://lists', { whole: true, epoch: 1, seq: ++seq, lists: lists() });
let n = 0;
const started = (params) => {
  const t = {
    id: `t${++n}`,
    name: null,
    argv: params.command ? ['/bin/sh', '-c', params.command] : ['/bin/zsh'],
    cwd: params.cwd ?? '/home/me',
    state: 'live',
    startedAtMs: 1000 + n,
    parent: null,
  };
  terminals.push(t);
  return t;
};
const host = {
  async invoke(cmd, args) {
    if (cmd === 'plugin:event|listen') {
      listeners.set(args.event, [...(listeners.get(args.event) ?? []), args.handler]);
      return args.handler;
    }
    if (cmd === 'snapshot')
      return { core: { state: 'connected' }, epoch: 1, seq, lists: lists(), overseer: { conversation: null, lines: [], items: [] } };
    if (cmd !== 'call') return null;
    const { method, params } = args;
    calls.push([method, params]);
    if (method === 'overseer.runCommand' && old) throw 'the core has no method `overseer.runCommand`';
    if (method === 'overseer.runCommand' || method === 'terminal.run') return started(params);
    return {};
  },
  transformCallback(f) {
    const id = handlers.size + 1;
    handlers.set(id, f);
    return id;
  },
};

before(async () => {
  for (const k of ['document', 'HTMLElement', 'Element', 'Node', 'MutationObserver', 'ResizeObserver', 'localStorage', 'getComputedStyle', 'requestAnimationFrame', 'cancelAnimationFrame'])
    Object.defineProperty(globalThis, k, {
      value: typeof window[k] === 'function' && !/^[A-Z]/.test(k) ? window[k].bind(window) : window[k],
      configurable: true,
      writable: true,
    });
  window.__TAURI_INTERNALS__ = host;
  window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener() {} };
  globalThis.window = window;
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  Object.defineProperty(globalThis, 'navigator', { value: window.navigator, configurable: true });
  vite = await createServer({
    root: fileURLToPath(new URL('../..', import.meta.url)),
    server: { middlewareMode: true, hmr: false, watch: null, ws: false },
    optimizeDeps: { noDiscovery: true },
    // Its own, so test files run side by side.
    cacheDir: 'node_modules/.vite/run-command-test',
    appType: 'custom',
    logLevel: 'error',
  });
  react = await import('react');
  ({ createRoot } = await import('react-dom/client'));
  const load = (p) => vite.ssrLoadModule(p);
  Render = (await load('/src/components/MarkdownRender.tsx')).default;
  ({ RunContext } = await load('/src/components/run-context.ts'));
  Dock = (await load('/src/panels/terminal/Dock.tsx')).default;
  open = await load('/src/panels/terminal/open.ts');
  nav = await load('/src/shell/nav.ts');
  ({ connect } = await load('/src/core/store.ts'));
  await connect();
});
after(async () => {
  await vite?.close();
  await window.happyDOM.close();
});
beforeEach(async () => {
  calls = [];
  old = false;
  // The core lists what it started, and later lets go of it.
  await sendLists();
  await emit('core://event', { seq, kind: 'terminal.started', params: {} });
  terminals = [];
  await sendLists();
  await react.act(async () => open.hideTerminals());
});

const h = (...a) => react.createElement(...a);
let message = 0;
async function show(content, from = {}) {
  const at = window.document.createElement('div');
  window.document.body.replaceChildren(at);
  const root = createRoot(at);
  const value = from && { message: `o-1/l-${++message}`, conversation: 'o-1', scope: null, text: content, ...from };
  await react.act(async () => root.render(h(RunContext, { value }, h(Render, { content }))));
  const button = (words) => [...at.querySelectorAll('button')].find((b) => (b.getAttribute('aria-label') ?? b.textContent) === words);
  return {
    at,
    button,
    run: () => button('Run command'),
    folder: () => [...at.querySelectorAll('button')].find((b) => b.getAttribute('aria-label')?.startsWith('Folder'))?.getAttribute('aria-label'),
    status: () => at.querySelector('[role=status]')?.textContent,
    press: (b) => react.act(async () => b.click()),
    done: () => react.act(async () => root.unmount()),
  };
}
const block = (code, lang = 'sh') => `\`\`\`${lang}\n${code}\n\`\`\``;
const COMMAND = `curl 'https://x/?a=1&b=<2>' \\\n  -o "a b"  && echo "$HOME"`;

test('only shell blocks in an Overseer message get play, and nothing runs by itself', async () => {
  const v = await show([block('ls'), block('{}', 'json'), block('ls', ''), block('> a', 'console'), block('$ ls\na', 'console')].join('\n\n'));
  assert.equal(v.at.querySelectorAll('[aria-label="Run command"]').length, 2);
  assert.equal(v.at.querySelectorAll('[aria-label="Copy code"]').length, 5);
  await v.done();
  const elsewhere = await show(block('ls'), null);
  assert.equal(elsewhere.run(), undefined);
  await elsewhere.done();
  assert.deepEqual(calls, []);
});

test('play sends exactly what the block shows, and opens the panel on it', async () => {
  const v = await show(block(COMMAND), { scope: 'p-b' });
  await v.press(v.run());
  assert.deepEqual(calls, [['overseer.runCommand', { conversation: 'o-1', command: COMMAND, cwd: '/src/core' }]]);
  const dock = window.document.createElement('div');
  window.document.body.append(dock);
  const root = createRoot(dock);
  await react.act(async () => root.render(h(Dock)));
  assert.equal(dock.querySelectorAll('[data-terminal-tab]').length, 1);
  assert.match(dock.textContent, /\/src\/core/);
  await react.act(async () => root.unmount());
  await v.done();
});

test('the folder: what the message is about, else the project in view, else home; yours wins', async () => {
  const cases = [
    [{ scope: 'p-b', text: '[a](dispatch:project/p-a)' }, 'Folder: Core'],
    [{ text: '[a](dispatch:project/p-a)' }, 'Folder: App'],
    [{ scope: 'p-c' }, 'Folder: Home'],
  ];
  for (const [from, want] of cases) {
    const v = await show(block('ls'), from);
    assert.equal(v.folder(), want);
    await v.done();
  }
  const v = await show(block('ls'));
  await react.act(async () => nav.setProjectInView('p-a'));
  assert.equal(v.folder(), 'Folder: App');
  const trigger = [...v.at.querySelectorAll('button')].find((b) => b.getAttribute('aria-label') === 'Folder: App');
  await react.act(async () => {
    for (const type of ['pointerdown', 'mousedown']) trigger.dispatchEvent(new window.MouseEvent(type, { bubbles: true, button: 0 }));
    trigger.click();
    await new Promise((r) => setTimeout(r, 50));
  });
  const core = [...window.document.querySelectorAll('[role=menuitem]')].find((i) => i.textContent === 'Core');
  await react.act(async () => core.click());
  assert.equal(v.folder(), 'Folder: Core');
  await v.press(v.run());
  assert.equal(calls[0][1].cwd, '/src/core');
  await v.done();
});

test('it shows running, and pressing goes to that terminal; then how it ended, and it runs again', async () => {
  const v = await show(block('make'), { scope: 'p-a' });
  await v.press(v.run());
  await sendLists();
  assert.match(v.status(), /^Running/);
  assert.equal(v.run(), undefined, 'nothing to start a second with');
  await v.press(v.button('Running'));
  assert.equal(calls.length, 1);

  terminals = [{ ...terminals[0], state: 'ended', reason: 'exited', exitCode: 2 }];
  await sendLists();
  assert.equal(v.status(), 'Failed, exit 2');
  await v.press(v.run());
  assert.equal(calls.length, 2);
  terminals = [terminals[0], { ...terminals[1], state: 'ended', reason: 'exited', exitCode: 0 }];
  await sendLists();
  assert.equal(v.status(), 'Done');
  await v.done();
});

test('the Overseer is said to watch only where the core tells it', async () => {
  const v = await show(block('make'), { scope: 'p-a' });
  await v.press(v.run());
  assert.match(v.status(), /Overseer watching/);
  await v.done();

  calls = [];
  old = true;
  const w = await show(block('make'), { scope: 'p-a' });
  await w.press(w.run());
  assert.deepEqual(calls.at(-1), ['terminal.run', { command: 'make', cwd: '/src/app' }]);
  assert.equal(w.status(), 'Running');
  await w.done();
});

test("the panel has the person's terminals, never an agent's", async () => {
  terminals = [
    { id: 'a1', name: 'fix-login', argv: ['claude'], cwd: '/src/app', state: 'live', startedAtMs: 1, parent: null },
    { id: 'a2', name: 's-1.shell.1', argv: ['/bin/zsh'], cwd: '/src/app', state: 'live', startedAtMs: 1, parent: null },
    { id: 'mine', name: null, argv: ['/bin/zsh'], cwd: '/src/app', state: 'live', startedAtMs: 1, parent: null },
  ];
  await sendLists();
  const at = window.document.createElement('div');
  window.document.body.replaceChildren(at);
  const root = createRoot(at);
  await react.act(async () => root.render(h(Dock)));
  assert.deepEqual([...at.querySelectorAll('[data-terminal-tab]')].map((t) => t.dataset.terminalTab), ['mine']);
  await react.act(async () => root.unmount());
});

test('the panel opens on a new shell in the project in view, and hiding it ends nothing', async () => {
  await react.act(async () => nav.setProjectInView('p-b'));
  await react.act(async () => open.toggleTerminals());
  assert.deepEqual(calls, [['terminal.run', { cwd: '/src/core' }]]);
  await react.act(async () => open.toggleTerminals());
  await react.act(async () => open.toggleTerminals());
  assert.equal(calls.length, 1, 'the same shell is still there');
});

test("an agent's terminal opens on its session's page; the old page opens the panel", async () => {
  terminals = [{ id: 'a1', name: 'x', argv: ['claude'], cwd: '/', state: 'live', startedAtMs: 1, parent: null }];
  await sendLists();
  const seen = [];
  const View = () => (seen.push([nav.useView(), nav.usePanelArgs('session')]), null);
  const at = window.document.createElement('div');
  const root = createRoot(at);
  await react.act(async () => root.render(h(View)));
  await react.act(async () => open.showPage('terminal', { terminal: 'a1' }));
  assert.deepEqual(seen.at(-1), ['session', { session: 'a1', pane: 'terminal' }]);
  await react.act(async () => open.showPage('terminal'));
  assert.equal(seen.at(-1)[0], 'session', 'the page on screen stays');
  assert.equal(calls.at(-1)[0], 'terminal.run');
  await react.act(async () => root.unmount());
});
