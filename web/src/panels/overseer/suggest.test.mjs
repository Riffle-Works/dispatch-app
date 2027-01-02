// node --test web/src/panels/overseer/suggest.test.mjs
// The real window in Chromium, on a core that only records what it is asked.
// Skipped without a browser: `pnpm exec playwright-core install chromium`, or
// CHROMIUM_BIN names one.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { chromium } from 'playwright-core';
import { createServer } from 'vite';

const BOX = 'Message the Overseer';
const ASKED = [
  { n: 1, role: 'user', text: 'What next?', atMs: 1 },
  { n: 2, role: 'assistant', text: 'Which ones?', replies: ['Start both', 'Only LOG-1'], atMs: 2 },
];

const browser = await chromium
  .launch({ executablePath: process.env.CHROMIUM_BIN || undefined })
  .catch(() => null);
const skip = browser === null && 'no Chromium';
let vite;
let origin;

before(async () => {
  if (skip) return;
  vite = await createServer({
    root: fileURLToPath(new URL('../../..', import.meta.url)),
    // Its own, so test files run side by side.
    cacheDir: 'node_modules/.vite/suggest-test',
    logLevel: 'error',
    server: { port: 0, strictPort: false, host: '127.0.0.1' },
  });
  await vite.listen();
  origin = `http://127.0.0.1:${vite.httpServer.address().port}`;
});
after(async () => {
  await browser?.close();
  await vite?.close();
});

/** Stands in for Tauri, before the page's own scripts. */
function host({ lines, stored, view, chat }) {
  for (const [k, v] of Object.entries(stored)) localStorage.setItem(k, v);
  const conversation = { id: 'o-1', state: chat ?? 'idle', agent: 'claude', model: null };
  const answers = {
    snapshot: {
      core: { state: 'connected', session: 'test', version: '1', socket: '' },
      epoch: 1,
      seq: 1,
      lists: { projects: [], terminals: [], sessions: [], tasks: [], runs: [] },
      overseer: {
        conversation: chat ? conversation : null,
        lines,
        items: [],
        willing: true,
        leads: [],
        machine: null,
      },
    },
    settings_get: { settings: {}, error: null, file: '' },
    launch_options: { view },
    onboarding_state: { done: true },
    panel_files: { dir: '', files: [] },
  };
  window.calls = [];
  window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener() {} };
  window.__TAURI_INTERNALS__ = {
    metadata: { currentWindow: { label: 'main' }, currentWebview: { label: 'main' } },
    transformCallback: () => 1,
    async invoke(cmd, args) {
      if (cmd !== 'call') return answers[cmd] ?? null;
      window.calls.push(args);
      return args.method === 'overseer.open' ? conversation : {};
    },
  };
}

/** The window on `view`, and what was said to an agent from it so far. */
async function open(t, { lines = [], chat = lines.length > 0 ? 'idle' : null, stored = {}, view = 'overseer' } = {}) {
  const page = await browser.newPage();
  t.after(() => page.close());
  await page.addInitScript(host, { lines, stored, view, chat });
  await page.goto(origin);
  const said = () =>
    page.evaluate(() =>
      window.calls
        .filter((c) => ['overseer.say', 'overseer.open', 'terminal.run', 'terminal.send'].includes(c.method))
        .map((c) => c.params.text ?? c.method)
    );
  return { page, said };
}

/** The box's words, whether it has the focus, and where its caret is. */
const state = (box) =>
  box.evaluate((el) => ({
    words: el.value,
    focused: document.activeElement === el,
    atEnd: el.selectionStart === el.value.length && el.selectionEnd === el.value.length,
  }));
const filled = (words) => ({ words, focused: true, atEnd: true });

test('a suggested reply fills and focuses the box, and sends nothing', { skip }, async (t) => {
  const { page, said } = await open(t, { lines: ASKED });
  await page.getByRole('button', { name: 'Start both' }).click();
  assert.deepEqual(await state(page.getByLabel(BOX)), filled('Start both'));
  assert.deepEqual(await said(), []);
});

test('a draft is kept, and the replies stay to pick another', { skip }, async (t) => {
  const { page, said } = await open(t, { lines: ASKED });
  const box = page.getByLabel(BOX);
  await box.fill('First this');
  await box.press('Home');
  await page.getByRole('button', { name: 'Start both' }).click();
  assert.deepEqual(await state(box), filled('First this\nStart both'));
  await page.getByRole('button', { name: 'Only LOG-1' }).click();
  assert.deepEqual(await state(box), filled('First this\nStart both\nOnly LOG-1'));
  assert.deepEqual(await said(), []);
});

test('Enter sends what was picked, as edited', { skip }, async (t) => {
  const { page, said } = await open(t, { lines: ASKED });
  await page.getByRole('button', { name: 'Start both' }).click();
  await page.keyboard.type(' now');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => window.calls.some((c) => c.method === 'overseer.say'));
  assert.deepEqual(await said(), ['Start both now']);
  assert.equal(await page.getByLabel(BOX).inputValue(), '');
});

test('a starter in an empty chat fills the box too', { skip }, async (t) => {
  const { page, said } = await open(t);
  await page.getByRole('button', { name: 'Plan a milestone' }).click();
  assert.deepEqual(await state(page.getByLabel(BOX)), filled('Plan a milestone'));
  assert.equal(await page.getByRole('button', { name: 'What needs me?' }).isVisible(), true);
  assert.deepEqual(await said(), []);
});

test('an ended chat nobody spoke in has a box for its starters', { skip }, async (t) => {
  const { page, said } = await open(t, { chat: 'ended' });
  await page.getByRole('button', { name: 'Plan a milestone' }).click();
  assert.deepEqual(await state(page.getByLabel(BOX)), filled('Plan a milestone'));
  assert.deepEqual(await said(), []);
});

test('the setup prompt stays offered until it is sent', { skip }, async (t) => {
  const offer = JSON.stringify({ text: 'Look around.', asked: true });
  const { page, said } = await open(t, { stored: { 'overseer.setupOffer': offer } });
  const kept = () => page.evaluate(() => localStorage.getItem('overseer.setupOffer'));
  await page.getByRole('button', { name: 'Suggest a setup' }).click();
  assert.deepEqual(await state(page.getByLabel(BOX)), filled('Look around.'));
  assert.deepEqual(await said(), []);
  assert.equal(await kept(), offer);
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => window.calls.some((c) => c.method === 'overseer.say'));
  assert.equal(await kept(), null);
});

test('an example in Customize joins the draft', { skip }, async (t) => {
  const { page, said } = await open(t, { view: 'customize' });
  const box = page.getByLabel('What should change');
  await box.fill('First this');
  await page.getByRole('button', { name: 'Make the Overseer’s text bigger' }).click();
  assert.deepEqual(await state(box), filled('First this\nMake the Overseer’s text bigger'));
  assert.deepEqual(await said(), []);
});
