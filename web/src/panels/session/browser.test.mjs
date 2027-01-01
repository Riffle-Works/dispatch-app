// node --test web/src/panels/session/browser.test.mjs
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { agentWebviewId, normalizeUrl, originOf, sideOf, webviewId } from './browser.ts';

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

test("an agent's webview is never a person's", () => {
  assert.equal(agentWebviewId('a/b'), 'agent:a_b');
  assert.notEqual(agentWebviewId('a'), webviewId('agent:a'));
});

test("an agent's page does not take the place of yours", () => {
  assert.equal(sideOf(false, 'agent', false), 'you');
  assert.equal(sideOf(true, null, true), 'you');
  assert.equal(sideOf(true, null, false), 'agent');
  assert.equal(sideOf(true, 'agent', true), 'agent');
  assert.equal(sideOf(true, 'you', false), 'you');
});

test('a site is its scheme, host and port', () => {
  assert.equal(originOf('https://example.com/a?b'), 'https://example.com');
  assert.equal(originOf('http://localhost:3000/'), 'http://localhost:3000');
  assert.equal(originOf(null), null);
  assert.equal(originOf('nope'), null);
});
