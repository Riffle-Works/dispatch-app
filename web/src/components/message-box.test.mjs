// node --test web/src/components/message-box.test.mjs
// Drives the real page in WebKit (the app's engine; BROWSER=chromium for the
// other) with a stand-in for the core. Skipped where that browser is missing:
//   pnpm exec playwright-core install webkit
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import * as playwright from 'playwright-core';
import { createServer } from 'vite';

const engine = playwright[process.env.BROWSER ?? 'webkit'];
let missing = '';
const browser = await engine.launch().catch((e) => void (missing = String(e.message).split('\n')[0]));
const skip = browser ? false : `no ${engine.name()}: ${missing}`;

let server, url;
before(async () => {
  if (skip) return;
  server = await createServer({
    root: fileURLToPath(new URL('../..', import.meta.url)),
    logLevel: 'error',
    server: { port: 0, strictPort: false, hmr: false, watch: null },
  });
  await server.listen();
  url = `http://localhost:${server.httpServer.address().port}/`;
  // Vite bundles what it first meets, then reloads the page: done before any test.
  const page = await open({ view: 'overseer', patience: 30_000 });
  await page.close();
});
after(async () => {
  await browser?.close();
  await server?.close();
});

const gate = (id, over = {}) => ({
  item: id,
  kind: 'gate',
  choices: ['approve', 'deny'],
  atMs: Number(id.slice(1)),
  todo: 'Approve',
  asked: { tool: 'Bash', text: `echo ${id}` },
  ...over,
});
const question = (id, over = {}) =>
  gate(id, { kind: 'question', choices: ['reply', 'deny'], asked: { text: `Which ${id}?` }, ...over });
const run = {
  id: 'r-1',
  project: 'p-1',
  task: 't-1',
  agent: 'claude',
  mode: 'manual',
  state: 'waiting',
  worktree: { path: '/w', branch: 'b', base: 'main', baseSha: '0' },
  createdAtMs: 1,
  updatedAtMs: 1,
  round: 0,
  turns: 1,
  tokens: 1,
  costUsd: 0,
  writes: [],
};

/** The page on `view`, with `items` waiting. `window.core` is the stand-in. */
async function open({ view, items = [], lines = [], local = {}, conversation = {}, patience = 5000 }) {
  const page = await browser.newPage();
  page.setDefaultTimeout(patience);
  const wrong = [];
  page.on('pageerror', (e) => wrong.push(e.message));
  await page.addInitScript(
    ({ view, items, lines, local, conversation, run }) => {
      for (const [k, v] of Object.entries(local)) localStorage.setItem(k, v);
      const callbacks = new Map();
      const listeners = new Map();
      const overseer = {
        conversation: { id: 'c-1', state: 'idle', agent: 'claude', model: null, ...conversation },
        lines,
        items,
        willing: true,
        leads: [],
        machine: null,
      };
      const core = (window.core = {
        called: [],
        hold: null,
        fail: false,
        emit(event, payload) {
          for (const id of listeners.get(event) ?? []) callbacks.get(id)?.({ event, id, payload });
        },
        /** The core dropping an ask, as it does once anyone answers it. */
        resolve(item) {
          overseer.items = overseer.items.filter((i) => i.item !== item);
          core.emit('core://overseer', { ...overseer });
        },
        /** Keeps answers waiting until `release`. */
        holdAnswers() {
          core.hold = new Promise((r) => (core.release = r));
        },
      });
      const methods = {
        'overseer.answer': async ({ item }) => {
          await core.hold;
          if (core.fail) throw 'no such item';
          setTimeout(() => core.resolve(item), 20);
          return {};
        },
        'gate.get': async () => ({ gate: { data: { input: { command: 'echo' } } } }),
        'run.log': async () => ({ entries: [] }),
      };
      const commands = {
        snapshot: () => ({
          core: { state: 'connected', session: 's', version: '1', socket: '' },
          seq: 1,
          lists: {
            projects: [{ id: 'p-1', name: 'Web' }],
            tasks: [{ id: 't-1', project: 'p-1', key: 'WEB-1', fields: { title: 'Fix login' } }],
            runs: [run],
          },
          overseer,
        }),
        launch_options: () => ({ view, bench: null, theme: null, board: null, welcome: null }),
        onboarding_state: () => ({ done: true, progress: null }),
        settings_get: () => ({ settings: {}, error: null, file: '' }),
        update_state: () => ({ current: '1', latest: null, busy: null, error: null }),
        ready: () => null,
        run_unfollow: () => null,
        ask_badge: () => null,
        ask_notify: () => null,
        panel_files: () => ({ dir: '', files: [] }),
        run_log: () => [],
        call: ({ method, params }) => {
          core.called.push({ method, params });
          return methods[method]?.(params) ?? Promise.reject(`no ${method}`);
        },
        'plugin:event|unlisten': () => null,
        'plugin:event|listen': ({ event, handler }) => {
          listeners.set(event, [...(listeners.get(event) ?? []), handler]);
          return handler;
        },
      };
      let next = 1;
      window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener() {} };
      window.__TAURI_INTERNALS__ = {
        metadata: { currentWindow: { label: 'main' }, currentWebview: { label: 'main', windowLabel: 'main' } },
        transformCallback: (f) => (callbacks.set(next, f), next++),
        unregisterCallback: (id) => callbacks.delete(id),
        convertFileSrc: (p) => p,
        invoke: async (cmd, args) => {
          if (!commands[cmd]) throw `no ${cmd}`;
          return commands[cmd](args ?? {});
        },
      };
    },
    { view, items, lines, local, conversation, run }
  );
  await page.goto(url);
  const ready = { overseer: box(page), run: runBox(page), comingin: page.getByText('Coming in').last() }[view];
  await ready.waitFor().catch((e) => {
    throw new Error(`${e.message}\n${wrong.join('\n')}`);
  });
  return page;
}

const box = (page) => page.getByRole('textbox', { name: 'Message the Overseer' });
const runBox = (page) => page.getByRole('textbox', { name: "Message the run's agent" });
const card = (page, item) => page.getByRole('group').filter({ hasText: item });
const press = (page, item, name = 'Allow') => card(page, item).getByRole('button', { name, exact: true });
/** Until the request is read: Allow waits for it. */
const readable = (page, item) => press(page, item).click({ trial: true });
const focused = (locator) => locator.evaluate((el) => el === document.activeElement);
const answers = (page) =>
  page.evaluate(() => core.called.filter((c) => c.method === 'overseer.answer').map((c) => c.params));
const says = (page) => page.evaluate(() => core.called.filter((c) => c.method === 'overseer.say').length);
/** Types as a hand would: a moment after the last click or key, not within it
 *  (Chromium runs timers late after a click; WebKit, the app's, does not). */
const type = async (page, words) => {
  await page.waitForTimeout(150);
  await page.keyboard.type(words);
};
/** Until the card is gone and everything after an answer has run. */
const settled = async (page, item) => {
  await card(page, item).waitFor({ state: 'detached' });
  await page.waitForTimeout(100);
};

const on = (name, f) => test(name, { skip }, f);

on('approving in the Overseer chat puts typing back after the draft', async () => {
  const page = await open({ view: 'overseer', items: [gate('g1')] });
  await box(page).fill('Ship it');
  await press(page, 'g1').click();
  await settled(page, 'g1');
  await type(page, ' today');
  assert.equal(await box(page).inputValue(), 'Ship it today');
  assert.deepEqual(await answers(page), [{ item: 'g1', choice: 'approve' }]);
  await page.close();
});

on('the cursor stays where it was in the draft', async () => {
  const page = await open({ view: 'overseer', items: [gate('g1')] });
  await box(page).fill('Ship it');
  await box(page).evaluate((el) => el.setSelectionRange(4, 4));
  await press(page, 'g1', 'Deny').click();
  await settled(page, 'g1');
  await type(page, 'ped');
  assert.equal(await box(page).inputValue(), 'Shipped it');
  await page.close();
});

on('words typed while the answer is still on its way are kept', async () => {
  const page = await open({ view: 'overseer', items: [gate('g1')] });
  await page.evaluate(() => core.holdAnswers());
  await press(page, 'g1').click();
  await type(page, 'next');
  await page.evaluate(() => core.release());
  await settled(page, 'g1');
  await type(page, ' one');
  assert.equal(await box(page).inputValue(), 'next one');
  await page.close();
});

on('focus is not taken from a field the person moved to', async () => {
  const page = await open({ view: 'overseer', items: [gate('g1'), question('q2')] });
  const note = card(page, 'q2').getByRole('textbox');
  await readable(page, 'g1');
  // In one go, so the move comes before anything the answer starts.
  await press(page, 'g1').evaluate((button) => {
    button.click();
    document.querySelector('input[aria-label^="Answer"]').focus();
  });
  await settled(page, 'g1');
  await type(page, 'blue');
  assert.equal(await note.inputValue(), 'blue');
  assert.equal(await box(page).inputValue(), '');
  await page.close();
});

on('an ask answered on another device moves nothing', async () => {
  const page = await open({ view: 'overseer', items: [gate('g1'), question('q2')] });
  const note = card(page, 'q2').getByRole('textbox');
  await note.focus();
  await page.evaluate(() => core.resolve('g1'));
  await settled(page, 'g1');
  assert.equal(await focused(note), true);
  await page.evaluate(() => core.resolve('q2'));
  await settled(page, 'q2');
  assert.equal(await focused(box(page)), false);
  await page.close();
});

on('a typed answer returns focus once it is sent, not before', async () => {
  const page = await open({ view: 'overseer', items: [question('q1')] });
  const note = card(page, 'q1').getByRole('textbox');
  await note.click();
  await type(page, 'red');
  assert.equal(await focused(note), true);
  await page.keyboard.press('Enter');
  await settled(page, 'q1');
  assert.deepEqual(await answers(page), [{ item: 'q1', choice: 'reply', body: 'red' }]);
  assert.equal(await focused(box(page)), true);
  await page.close();
});

on('with the keyboard: back to the box, draft unsent, next ask in reach', async () => {
  const page = await open({ view: 'overseer', items: [gate('g1'), gate('g2')] });
  await box(page).fill('Ship it');
  await readable(page, 'g1');
  await readable(page, 'g2');
  await press(page, 'g1').focus();
  // Held: the repeats land in the box, and must not send the draft.
  await page.keyboard.down('Enter');
  await page.waitForTimeout(50);
  await page.keyboard.down('Enter');
  await page.keyboard.up('Enter');
  await settled(page, 'g1');
  assert.equal(await focused(box(page)), true);
  assert.equal(await box(page).inputValue(), 'Ship it');
  assert.equal(await says(page), 0);
  // WebKit tabs to buttons with Option held, as Safari does.
  const back = engine.name() === 'webkit' ? 'Alt+Shift+Tab' : 'Shift+Tab';
  for (let i = 0; i < 6 && !(await focused(press(page, 'g2'))); i++) await page.keyboard.press(back);
  assert.equal(await focused(press(page, 'g2')), true);
  await page.keyboard.press('Space');
  await settled(page, 'g2');
  assert.equal(await focused(box(page)), true);
  assert.equal((await answers(page)).length, 2);
  await page.close();
});

on("a run's page returns to the run's box", async () => {
  const items = [gate('g1', { run: run.id }), gate('g2', { run: run.id, kind: 'review', choices: ['land', 'dismiss'] })];
  const page = await open({ view: 'run', items, local: { 'run.last': '{"run":"r-1"}' } });
  await runBox(page).fill('Also');
  await press(page, 'g1').click();
  await settled(page, 'g1');
  await type(page, ' this');
  assert.equal(await runBox(page).inputValue(), 'Also this');
  await page.getByRole('button', { name: 'Land', exact: true }).click();
  await page.waitForTimeout(150);
  await type(page, ' too');
  assert.equal(await runBox(page).inputValue(), 'Also this too');
  await page.close();
});

on("an ask in Going out returns to the Overseer's box beside it", async () => {
  const other = [gate('g1'), gate('g2')]; // what the Overseer pins; the run's ask is third
  const page = await open({
    view: 'run',
    items: [...other, gate('g3', { run: run.id })],
    local: { 'frame.right.hidden': '0', 'run.last': '{"run":"r-1"}' },
  });
  // The run's page stays mounted, hidden, with a box of its own.
  await page.getByRole('button', { name: 'Overseer', exact: true }).first().click();
  await box(page).fill('Ship it');
  await press(page, 'g3').click();
  await settled(page, 'g3');
  await type(page, '!');
  assert.equal(await box(page).inputValue(), 'Ship it!');
  await page.close();
});

on("a message's Stop, denying what its turn waits on, returns to the box", async () => {
  const page = await open({
    view: 'overseer',
    items: [gate('g1')],
    lines: [{ n: 1, role: 'user', text: 'Go', atMs: 1 }],
    conversation: { state: 'waiting', waitingOn: 'g1' },
  });
  await page.getByRole('button', { name: 'Stop', exact: true }).click();
  await settled(page, 'g1');
  await type(page, 'instead');
  assert.equal(await box(page).inputValue(), 'instead');
  assert.deepEqual(await answers(page), [{ item: 'g1', choice: 'deny' }]);
  await page.close();
});

on("the chat's own cards return to the box too", async () => {
  const refs = { kind: 'review', item: 'g1' };
  const page = await open({
    view: 'overseer',
    items: [gate('g1', { kind: 'review', choices: ['land', 'dismiss'] })],
    lines: [{ n: 1, role: 'report', text: 'Ready', atMs: 1, refs }],
  });
  await page.locator('[data-slot="attention-card"]').getByRole('button').first().click();
  await page.locator('[data-slot="attention-card"]').waitFor({ state: 'detached' });
  await type(page, 'thanks');
  assert.equal(await box(page).inputValue(), 'thanks');
  await page.close();
});

on('Needs you has no box: answering there leaves the hidden chat alone', async () => {
  const page = await open({ view: 'overseer', items: [gate('g1')] });
  await box(page).fill('Ship it');
  await page.getByRole('button', { name: 'All', exact: true }).first().click();
  await box(page).waitFor({ state: 'hidden' });
  await press(page, 'g1').click();
  await page.waitForTimeout(200);
  await type(page, 'x');
  assert.equal(await page.locator('textarea[aria-label="Message the Overseer"]').inputValue(), 'Ship it');
  await page.close();
});
