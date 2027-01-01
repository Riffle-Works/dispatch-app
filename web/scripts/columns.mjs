// Dev only: do the columns of every list start at the same place on every row?
// Shows each screen in Chromium at a narrow and a wide width, over made-up data
// (`columns-fixture.mjs`; no core), and measures its cells.
//   cd web && pnpm exec vite --port 5179 &
//   node scripts/columns.mjs [--out <dir>] [screen ...]
// A cell names its column in `data-col`; `ListRow`'s own slots are columns too.
// Playwright is your own, as for shots.cjs (NODE_PATH works; CHROMIUM names its
// browser when the cache has another build). Exits 1 on any miss.
import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { parseArgs } from 'node:util';

import { answers, snapshot } from './columns-fixture.mjs';

const { chromium } = createRequire(import.meta.url)('playwright');
const { values, positionals } = parseArgs({ options: { out: { type: 'string' } }, allowPositionals: true });
const url = `http://127.0.0.1:${process.env.WEB_PORT ?? 5179}/`;

/** Each screen: the panel, and what to do once it shows. `needs`: columns it must have. */
const SCREENS = {
  comingin: { needs: ['action', 'project', 'time', 'dismiss'] },
  issues: { needs: ['mark', 'labels', 'estimate', 'dueDate'] },
  board: { needs: ['labels'] },
  week: { needs: ['due', 'estimate'] },
  projects: {},
  allocation: { needs: ['assignee'] },
  sessions: { needs: ['project'] },
  'sessions-search': { view: 'sessions', act: (p) => p.getByLabel('Search sessions and past chats').fill('read') },
  docs: { needs: ['note'] },
  threads: { needs: ['unread'] },
  followups: {},
  goingout: { view: 'overseer', needs: ['state'], act: (p, size) => size === 'narrow' && p.locator('[data-bench=toggle-right]').click() },
  scripts: { needs: ['member'] },
  team: { needs: ['time'] },
  'team-settings': { view: 'settings', args: { section: 'team' }, needs: ['status'] },
  skills: { view: 'settings', args: { section: 'skills' }, needs: ['runs', 'overseer'] },
  brief: { view: 'overseer', needs: ['project', 'say'] },
  diff: { view: 'run', args: { run: 'r4' }, needs: ['added', 'removed'] },
  hub: { needs: ['remove'] },
  'customize-files': { needs: ['state'] },
  task: { view: 'task', args: { project: 'p1', id: 't-p1-0' }, needs: ['turns'] },
};
const SIZES = { narrow: [760, 800], wide: [1440, 900] };

/** Runs in the page before its own code: a host that answers from the fixture. */
function host({ snapshot, answers, view }) {
  let n = 0;
  window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener() {} };
  window.__TAURI_INTERNALS__ = {
    metadata: { currentWindow: { label: 'main' }, currentWebview: { windowLabel: 'main', label: 'main' } },
    transformCallback: () => ++n,
    unregisterCallback() {},
    convertFileSrc: (p) => p,
    async invoke(cmd, args) {
      if (cmd.startsWith('plugin:')) return ++n;
      if (cmd === 'snapshot') return structuredClone(snapshot);
      if (cmd === 'launch_options') return { view, theme: 'dark', bench: null, board: null, welcome: null };
      if (cmd === 'call' || cmd === 'call_here') {
        if (args.method === 'task.get') {
          const t = snapshot.lists.tasks.find((x) => x.id === args.params.id);
          if (t) return t;
        }
        if (args.method in answers.methods) return structuredClone(answers.methods[args.method]);
        throw { code: 'unknown_method', message: `no ${args.method} here` };
      }
      if (cmd in answers.commands) return structuredClone(answers.commands[cmd]);
      return null;
    },
  };
}

/** Runs in the page: every column of every list on screen, and where its cells start. */
function measure() {
  const SLOTS = { 'list-row-id': 'id', 'list-row-status': 'status', 'list-row-title': 'title', 'list-row-date': 'date' };
  const columns = new Map();
  const lists = new Map();
  for (const el of document.querySelectorAll(`[data-col],${Object.keys(SLOTS).map((s) => `[data-slot=${s}]`).join()}`)) {
    const row = el.closest('[data-columns-row],[data-slot=list-row]');
    const box = el.getBoundingClientRect();
    // Out of sight on purpose: the other panel's, or a column a narrow list leaves out.
    if (!row || !el.checkVisibility()) continue;
    const list = row.closest('[data-columns],[role=list],[role=table],section') ?? document.body;
    if (!lists.has(list)) lists.set(list, list.getAttribute('aria-label') ?? `list ${lists.size + 1}`);
    const name = el.dataset.col ?? SLOTS[el.dataset.slot];
    // A row set in under its parent starts further in, as do the cells left of its title.
    const level = ['id', 'status', 'title'].includes(name) ? Math.round(row.getBoundingClientRect().left + parseFloat(getComputedStyle(row).paddingLeft)) : '';
    const key = `${lists.get(list)} / ${row.dataset.columnsRow || 'row'} / ${name}${level && ` @${level}`}`;
    const c = columns.get(key) ?? { name, starts: [], rows: new Set() };
    c.starts.push(Math.round(box.left * 2) / 2);
    c.rows.add(row);
    columns.set(key, c);
  }
  // A flex cell draws no ellipsis: what does not fit is cut mid-word. (An icon's cell hides its word on purpose.)
  const cut = [...document.querySelectorAll('[data-col]')]
    .filter((c) => c.checkVisibility() && /flex/.test(getComputedStyle(c).display) && c.clientWidth > 16 && c.scrollWidth > c.clientWidth + 1)
    .map((c) => `${c.dataset.col} cut: ${c.textContent}`);
  const clipped = [...document.querySelectorAll('[data-columns-row],[data-slot=list-row]')].filter((r) => r.checkVisibility() && r.scrollWidth > r.clientWidth + 1).length;
  return { clipped, cut: [...new Set(cut)], columns: [...columns].map(([key, c]) => ({ key, name: c.name, starts: [...new Set(c.starts)], cells: c.starts.length })) };
}

const wanted = positionals.length ? positionals : Object.keys(SCREENS);
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM });
if (values.out) mkdirSync(values.out, { recursive: true });

async function check(name, size) {
  const s = SCREENS[name];
  const [width, height] = SIZES[size];
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 2 });
  const misses = [];
  page.on('pageerror', (e) => misses.push(`error: ${(e.stack ?? e.message).split("\n").slice(0, 3).join(" ")}`));
  await page.addInitScript(host, { snapshot, answers, view: s.view ?? name });
  await page.goto(url);
  await page.waitForSelector('[data-slot=sidebar] *, #root *', { timeout: 10_000 }).catch(() => misses.push('the window did not show'));
  if (s.args) await page.evaluate(async ([v, a]) => (await import('/src/shell/nav.ts')).show(v, a), [s.view, s.args]);
  await page.waitForTimeout(1200);
  await s.act?.(page, size);
  if (s.act) await page.waitForTimeout(800);
  const { columns, clipped, cut } = await page.evaluate(measure);
  if (!columns.length) misses.push('no list on screen');
  for (const c of columns) if (c.starts.length > 1) misses.push(`${c.key}: ${c.cells} cells start at ${c.starts.join(', ')}`);
  for (const n of s.needs ?? []) if (size === 'wide' && !columns.some((c) => c.name === n && c.cells > 1)) misses.push(`no ${n} column`);
  misses.push(...cut);
  if (clipped) misses.push(`${clipped} rows are wider than their list`);
  if (values.out) await page.screenshot({ path: join(values.out, `${name}-${size}.png`) });
  await page.close();
  return { name, size, columns: columns.length, misses };
}

const jobs = wanted.flatMap((n) => Object.keys(SIZES).map((size) => [n, size]));
const results = [];
await Promise.all([0, 1, 2].map(async () => {
  for (let j = jobs.shift(); j; j = jobs.shift()) results.push(await check(...j));
}));
await browser.close();
results.sort((a, b) => wanted.indexOf(a.name) - wanted.indexOf(b.name) || a.size.localeCompare(b.size));
for (const r of results) {
  console.log(`${r.misses.length ? 'MISS' : 'ok  '} ${r.name} ${r.size}: ${r.columns} columns`);
  for (const m of r.misses) console.log(`       ${m}`);
}
const bad = results.filter((r) => r.misses.length).length;
console.log(bad ? `${bad} of ${results.length} have a column that does not line up` : `all ${results.length} line up`);
process.exit(bad ? 1 : 0);
