// node --test web/src/components/followups.test.mjs
// The real window in Chromium, on a core that only records what it is asked.
// Skipped without a browser: `pnpm exec playwright-core install chromium`, or
// CHROMIUM_BIN names one.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { chromium } from 'playwright-core';
import { createServer } from 'vite';

const LONG = 'Create the speech key, then check that every scratch voice works again on a real account before telling anyone';
const FOLLOWUPS = [
  { id: 'f-1', title: LONG, body: '1. Open the portal.\n2. Add `KEY` on **api**.', state: 'open', createdMs: 3, run: 'r-1' },
  { id: 'f-2', title: 'Record both results', state: 'open', createdMs: 2 },
  ...Array.from({ length: 60 }, (_, i) => ({ id: `g-${i}`, title: `Later ${i}`, state: 'open', createdMs: 1 })),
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
    root: fileURLToPath(new URL('../..', import.meta.url)),
    // Its own, so test files run side by side.
    cacheDir: 'node_modules/.vite/followups-test',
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
function host({ view, followups }) {
  const answers = {
    snapshot: {
      core: { state: 'connected', session: 'test', version: '1', socket: '' },
      epoch: 1,
      seq: 1,
      lists: { projects: [], terminals: [], sessions: [], tasks: [], runs: [], followups },
      overseer: { conversation: null, lines: [], items: [], willing: true, leads: [], machine: null },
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
      return {};
    },
  };
}

async function open(t, view) {
  const page = await browser.newPage();
  t.after(() => page.close());
  await page.addInitScript(host, { view, followups: FOLLOWUPS });
  await page.goto(origin);
  const item = (id) => page.locator(`[data-followup="${id}"]`).first();
  await item('f-1').waitFor();
  return { page, item, row: (id) => item(id).locator('[data-slot="list-row"]') };
}

/** Whether `a` ends before `b` starts. */
const above = async (a, b) => {
  const [x, y] = [await a.boundingBox(), await b.boundingBox()];
  return x.y + x.height <= y.y + 1;
};

for (const view of ['followups', 'goingout']) {
  test(`${view}: a tap opens a follow-up in place, and another closes it`, { skip }, async (t) => {
    const { page, item, row } = await open(t, view);
    assert.equal(await row('f-1').getAttribute('aria-expanded'), 'false');
    await row('f-1').click();
    assert.equal(await row('f-1').getAttribute('aria-expanded'), 'true');
    await item('f-1').getByText('Open the portal.').waitFor();
    const title = item('f-1').getByText(LONG);
    assert.equal(await title.evaluate((el) => el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight), true);
    await page.waitForTimeout(100);
    assert.equal(await above(item('f-1'), item('f-2')), true, 'the next row moves down');
    // Words in it can be selected, and a tap on them closes nothing.
    await item('f-1').getByText('Open the portal.').click();
    assert.equal(await row('f-1').getAttribute('aria-expanded'), 'true');
    await row('f-1').press('Enter');
    assert.equal(await row('f-1').getAttribute('aria-expanded'), 'false');
    assert.equal(await item('f-1').getByText('Open the portal.').count(), 0);
  });
}

test('one without details opens too, and can be finished from there', { skip }, async (t) => {
  const { page, item, row } = await open(t, 'followups');
  await row('f-2').click();
  await item('f-2').getByRole('button', { name: 'Done', exact: true }).last().click();
  await page.waitForFunction(() => window.calls.some((c) => c.method === 'followup.done'));
  assert.deepEqual(await page.evaluate(() => window.calls.find((c) => c.method === 'followup.done').params), { id: 'f-2' });
});

test('it stays open when scrolled away and back', { skip }, async (t) => {
  const { page, item, row } = await open(t, 'followups');
  await row('f-1').click();
  const list = page.locator('[data-bench-scroll]');
  await list.evaluate((el) => el.scrollTo(0, el.scrollHeight));
  await item('g-59').waitFor();
  // The list keeps the focused row's neighbours, so the focus goes too.
  await row('g-59').focus();
  await item('f-1').waitFor({ state: 'detached' });
  await list.evaluate((el) => el.scrollTo(0, 0));
  await item('f-1').getByText('Open the portal.').waitFor();
});
