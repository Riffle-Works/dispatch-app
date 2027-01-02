// node --test web/src/components/github-connect.test.mjs
// Connect GitHub as the person meets it: the real cards in a DOM, over a core
// that answers as dispatch-core does.
import assert from 'node:assert/strict';
import { after, afterEach, before, beforeEach, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { Window } from 'happy-dom';
import { createServer } from 'vite';

const TOKEN = 'ghp_typedByThePerson';
const NO_GITHUB =
  'r-00000001 has no pull request: no GitHub connection, so no pull request: connect one (`dispatch-core integrate connect --provider github`), or set `landing.local: true` to merge into the base branch here';
const SIGNED_OUT =
  '`gh` is not signed in to GitHub. Run `dispatch-core integrate connect --project p-1 --provider github --repo acme/storefront --token <token>`.';

const window = new Window({ url: 'http://localhost/' });
let vite, react, createRoot, WaitingCard, Github;
/** The core: its connections, what each connect was sent, and how it answers. */
let core;
let nth = 0;
let root = null;

const answers = {
  'overseer.answer': () => {
    throw NO_GITHUB;
  },
  'integrate.status': ({ project }) => {
    if (core.statusFails) throw core.statusFails;
    const c = core.linked.get(project);
    return { connections: c ? [{ provider: 'github', settings: { repo: 'acme/storefront' }, ...c }] : [] };
  },
  'integrate.connect': (p) => {
    core.sent.push(p);
    const no = core.refuse(p);
    if (no) throw no;
    core.linked.set(p.project, {});
    return {};
  },
  'integrate.disconnect': ({ project }) => (core.linked.delete(project), { connections: [] }),
};

before(async () => {
  for (const k of ['document', 'HTMLElement', 'Element', 'Node', 'localStorage', 'getComputedStyle', 'requestAnimationFrame', 'cancelAnimationFrame'])
    globalThis[k] = typeof window[k] === 'function' && !/^[A-Z]/.test(k) ? window[k].bind(window) : window[k];
  globalThis.window = window;
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  Object.defineProperty(globalThis, 'navigator', { value: window.navigator, configurable: true });
  window.__TAURI_INTERNALS__ = {
    transformCallback: () => 1,
    invoke: async (cmd, a) => (cmd === 'call' ? answers[a.method](a.params) : null),
  };
  vite = await createServer({
    root: fileURLToPath(new URL('../..', import.meta.url)),
    // Its own, so test files run side by side.
    cacheDir: 'node_modules/.vite/github-connect-test',
    server: { middlewareMode: true, hmr: false, watch: null, ws: false },
    optimizeDeps: { noDiscovery: true },
    appType: 'custom',
    logLevel: 'error',
  });
  react = await import('react');
  ({ createRoot } = await import('react-dom/client'));
  ({ WaitingCard } = await vite.ssrLoadModule('/src/components/WaitingCard.tsx'));
  ({ Github } = await vite.ssrLoadModule('/src/panels/settings/Github.tsx'));
});

after(async () => {
  await vite?.close();
  await window.happyDOM.close();
});

beforeEach(() => {
  core = { linked: new Map(), sent: [], refuse: () => null, statusFails: null };
});

// A failed test's page too: Settings reads on a timer, which would keep node running.
afterEach(async () => {
  await react.act(async () => root?.unmount());
  root = null;
});

const settle = () => react.act(async () => void (await new Promise((r) => setTimeout(r, 5))));

// Asserts compare booleans, never elements: a failed one would carry the whole DOM.
async function draw(element) {
  const host = window.document.createElement('div');
  window.document.body.replaceChildren(host);
  root = createRoot(host);
  await react.act(async () => root.render(element));
  await settle();
  const button = (name) => [...host.querySelectorAll('button')].find((b) => b.textContent === name);
  return {
    host,
    button,
    text: () => host.textContent,
    field: (label) => host.querySelector(`input[aria-label="${label}"]`),
    press: async (name) => {
      assert.ok(button(name), `a ${name} button, in: ${host.textContent}`);
      await react.act(async () => button(name).click());
      await settle();
    },
    type: (input, value) =>
      react.act(async () => {
        Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set.call(input, value);
        input.dispatchEvent(new window.Event('input', { bubbles: true }));
      }),
    submit: async () => {
      await react.act(async () =>
        host.querySelector('form').dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }))
      );
      await settle();
    },
  };
}

/** A run that waits on the person, its merge refused. Each in a project of its own. */
async function refusedMerge() {
  const project = `p-${++nth}`;
  const it = { item: `r-${nth}`, kind: 'review', project, todo: 'Ready to merge', choices: ['merge', 'dismiss'], atMs: nth };
  const v = await draw(react.createElement(WaitingCard, { it }));
  const merge = v.host.querySelector('button').textContent;
  await v.press(merge);
  assert.match(v.text(), /isn’t connected to GitHub/);
  return { ...v, project, merge: () => v.press(merge) };
}

test('the message has a button and who can read what is synced, and no command', async () => {
  const v = await refusedMerge();
  assert.ok(v.button('Connect GitHub'));
  assert.match(v.text(), /Everyone who can see the repository can read synced tasks/);
  assert.doesNotMatch(v.text(), /dispatch-core|terminal/);
  assert.ok(!v.host.querySelector('form'), 'nothing is asked before the core asks');
});

test('one click connects, and the message goes away', async () => {
  const v = await refusedMerge();
  await v.press('Connect GitHub');
  assert.deepEqual(core.sent, [{ project: v.project, provider: 'github' }]);
  assert.doesNotMatch(v.text(), /GitHub/);
});

test('refused, it says why and asks for the repository and a masked token', async () => {
  core.refuse = (p) => (p.token ? null : SIGNED_OUT);
  const v = await refusedMerge();
  await v.press('Connect GitHub');
  assert.match(v.text(), /gh is not signed in to GitHub\./);
  assert.doesNotMatch(v.text(), /dispatch-core/);
  assert.equal(v.field('Repository').value, 'acme/storefront');
  const token = v.field('GitHub token');
  assert.equal(token.type, 'password');
  assert.ok(window.document.activeElement === token, 'the field left to fill has the keyboard');

  await v.type(token, TOKEN);
  await v.submit();
  assert.deepEqual(core.sent.at(-1), { project: v.project, provider: 'github', repo: 'acme/storefront', token: TOKEN });
  assert.doesNotMatch(v.text(), /GitHub/);
});

test('the form, sent with no token, asks the core again: gh may be signed in by now', async () => {
  core.refuse = () => SIGNED_OUT;
  const v = await refusedMerge();
  await v.press('Connect GitHub');
  core.refuse = () => null;
  await v.submit();
  assert.equal('token' in core.sent.at(-1), false);
  assert.doesNotMatch(v.text(), /GitHub/);
});

test('Cancel closes the form and forgets the token', async () => {
  core.refuse = () => SIGNED_OUT;
  const v = await refusedMerge();
  await v.press('Connect GitHub');
  await v.type(v.field('GitHub token'), TOKEN);
  await v.press('Cancel');
  assert.ok(!v.host.querySelector('form'));
  await v.press('Connect GitHub');
  assert.equal(v.field('GitHub token').value, '');
});

test('connected elsewhere, the message goes when the window is back in front', async () => {
  const v = await refusedMerge();
  core.linked.set(v.project, {});
  await react.act(async () => void window.dispatchEvent(new window.Event('focus')));
  await settle();
  assert.doesNotMatch(v.text(), /GitHub/);
  assert.deepEqual(core.sent, []);
});

test('a merge refused again after a connection says so again', async () => {
  const v = await refusedMerge();
  await v.press('Connect GitHub');
  await v.merge();
  assert.match(v.text(), /isn’t connected to GitHub/);
});

const settings = async () => {
  const project = `p-${++nth}`;
  return { ...(await draw(react.createElement(Github, { projects: [{ id: project, name: 'storefront' }], live: true }))), project };
};

test('Settings: connects, and a token typed before does not come back after Disconnect', async () => {
  core.refuse = (p) => (p.token ? null : SIGNED_OUT);
  const v = await settings();
  assert.match(v.text(), /Everyone who can see the repository/);
  await v.press('Connect GitHub');
  await v.type(v.field('GitHub token'), TOKEN);
  await v.submit();
  assert.match(v.text(), /acme\/storefront/);
  assert.ok(!v.button('Connect GitHub'));
  await v.press('Disconnect');
  await v.press('Connect GitHub');
  assert.equal(v.field('GitHub token').value, '');
});

test('Settings: no second Connect while a connection is read back, and a failed read is said', async () => {
  const v = await settings();
  core.refuse = () => void (core.statusFails = 'the core is busy');
  await v.press('Connect GitHub');
  assert.ok(!v.button('Connect GitHub'));
  assert.match(v.text(), /the core is busy/);
});

test('Settings: a connection whose last pass failed says why', async () => {
  core.linked.set(`p-${nth + 1}`, { last: { errors: ['GitHub refused the token'] } });
  const v = await settings();
  assert.match(v.text(), /GitHub refused the token/);
});
