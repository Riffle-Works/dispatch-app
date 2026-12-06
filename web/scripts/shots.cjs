// Dev only: screenshots of the web UI served by scripts/cloud-dev.sh, with
// Playwright's Chromium. Prints console errors per shot; exits 1 if any.
//   node web/scripts/shots.cjs <out dir> [view[:theme[:project:mode]] ...]
// Default: overseer and board (list and columns), dark and light.
const { chromium } = require('playwright');
const out = process.argv[2] ?? '.';
const specs = process.argv.slice(3);
const shots = (specs.length ? specs : [
  'overseer:dark', 'overseer:light', 'board:dark', 'board:light',
  'board:dark:storefront:columns', 'board:light:storefront:columns',
]).map((s) => s.split(':'));
(async () => {
  const browser = await chromium.launch();
  let failed = false;
  for (const [view, theme = 'dark', project, mode] of shots) {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
    const errs = [];
    page.on('console', (m) => m.type() === 'error' && errs.push(m.text()));
    page.on('pageerror', (e) => errs.push(e.message));
    const q = new URLSearchParams({ view, theme, ...(project ? { board: `${project}:${mode ?? 'list'}` } : {}) });
    await page.goto(`http://127.0.0.1:5179/?${q}`);
    await page.waitForTimeout(2000);
    const name = [view.replace(':', '-'), theme, project, mode].filter(Boolean).join('-') + '.png';
    await page.screenshot({ path: `${out}/${name}` });
    console.log(name, errs.length ? errs : 'no console errors');
    failed ||= errs.length > 0;
    await page.close();
  }
  await browser.close();
  process.exit(failed ? 1 : 0);
})();
