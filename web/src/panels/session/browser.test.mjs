// node --test web/src/panels/session/browser.test.mjs
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { normalizeUrl, webviewId } from './browser.ts';

test('a typed address becomes a whole http(s) URL', () => {
  assert.equal(normalizeUrl('example.com'), 'https://example.com/');
  assert.equal(normalizeUrl(' example.com:8080/a?b=1 '), 'https://example.com:8080/a?b=1');
  assert.equal(normalizeUrl('localhost:3000'), 'http://localhost:3000/');
  assert.equal(normalizeUrl('127.0.0.1/x'), 'http://127.0.0.1/x');
  assert.equal(normalizeUrl('http://example.com'), 'http://example.com/');
});

test('anything but an http(s) page is refused', () => {
  for (const bad of ['', '  ', 'javascript:alert(1)', 'file:///etc/passwd', 'data:text/html,hi', 'ftp://x.org', 'two words']) {
    assert.equal(normalizeUrl(bad), null, bad);
  }
});

test('webview ids keep only safe characters', () => {
  assert.equal(webviewId('claude-code-33de0f'), 'claude-code-33de0f');
  assert.equal(webviewId('a/b:c d'), 'a_b_c_d');
});
