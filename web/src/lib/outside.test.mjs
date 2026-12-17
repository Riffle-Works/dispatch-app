// node --test web/src/lib/outside.test.mjs  (Node 22.6+ strips the types)
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { outsideHref, routeLinks, signInWith } from './outside.ts';

const HERE = 'tauri://localhost/index.html';
const AUTHORIZE = 'https://linear.app/oauth/authorize?client_id=dispatch&state=s1';

test('a sign-in hands its authorize URL to the opener', async () => {
  const opened = [];
  const r = await signInWith(
    async () => ({ signedIn: false, waiting: true, authorizeUrl: AUTHORIZE }),
    async (url) => void opened.push(url)
  );
  assert.deepEqual(opened, [AUTHORIZE]);
  assert.equal(r.opened, true);
  assert.equal(r.who.authorizeUrl, AUTHORIZE);
});

test('an opener that fails leaves the sign-in waiting, marked not opened', async () => {
  const r = await signInWith(
    async () => ({ signedIn: false, waiting: true, authorizeUrl: AUTHORIZE }),
    async () => {
      throw new Error('no browser');
    }
  );
  assert.equal(r.opened, false);
  assert.equal(r.who.waiting, true);
});

test('a sign-in with no authorize URL opens nothing', async () => {
  const opened = [];
  const r = await signInWith(
    async () => ({ signedIn: true }),
    async (url) => void opened.push(url)
  );
  assert.deepEqual(opened, []);
  assert.equal(r.opened, false);
});

test('only http and https links to another site leave the app', () => {
  assert.equal(outsideHref('https://github.com/a/b/pull/1', HERE), 'https://github.com/a/b/pull/1');
  assert.equal(outsideHref('http://example.com', HERE), 'http://example.com/');
  assert.equal(outsideHref('#top', HERE), null);
  assert.equal(outsideHref('/settings', HERE), null);
  assert.equal(outsideHref('dispatch:task/APP-1', HERE), null);
  assert.equal(outsideHref('file:///etc/passwd', HERE), null);
  assert.equal(outsideHref('javascript:alert(1)', HERE), null);
  // In dev the page itself is on http: its own links stay, other schemes too.
  const DEV = 'http://localhost:5179/';
  assert.equal(outsideHref('http://localhost:5179/x', DEV), null);
  assert.equal(outsideHref('file:///etc/passwd', DEV), null);
  assert.equal(outsideHref('javascript:alert(1)', DEV), null);
  assert.equal(outsideHref('https://linear.app/', DEV), 'https://linear.app/');
});

/** A document with one link: `click(href)` clicks it, returns whether the
 *  webview's own handling was stopped. */
function page() {
  const on = new Map();
  const doc = {
    location: { href: HERE },
    addEventListener: (k, f) => on.set(k, f),
    removeEventListener: (k) => on.delete(k),
  };
  const click = (href, init = {}) => {
    const link = { getAttribute: () => href };
    const e = {
      button: 0,
      defaultPrevented: false,
      target: { closest: () => link },
      preventDefault() {
        this.defaultPrevented = true;
      },
      ...init,
    };
    on.get('click')?.(e);
    return e.defaultPrevented;
  };
  return { doc, click, on };
}

test('a click on a link to another site goes to the opener instead', () => {
  const opened = [];
  const { doc, click, on } = page();
  const stop = routeLinks(doc, async (url) => void opened.push(url));
  assert.equal(click(AUTHORIZE), true);
  assert.equal(click('#here'), false);
  assert.equal(click('https://example.com', { defaultPrevented: true }), true);
  assert.deepEqual(opened, [AUTHORIZE]);
  stop();
  assert.equal(on.size, 0);
});
