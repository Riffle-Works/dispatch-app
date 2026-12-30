// node --test web/src/shell/overseer-choice.test.mjs  (Node 22.6+ strips the types)
import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  CHOICES,
  choiceForConversation,
  choiceOf,
  modelName,
  offeredWith,
  openParams,
} from './overseer-choice.ts';

test('the menu is one word a model, and none names a version that would go old', () => {
  assert.deepEqual(
    CHOICES.map((c) => c.label),
    ['Claude', 'Fable', 'Opus', 'Sonnet', 'Haiku', 'Codex']
  );
  for (const c of CHOICES) assert.doesNotMatch(`${c.label} ${c.model ?? ''}`, /\d/);
});

test('a pick opens on the alias Claude Code keeps current; the defaults name no model', () => {
  assert.deepEqual(openParams(choiceOf('opus')), { agent: 'claude', model: 'opus' });
  assert.deepEqual(openParams(choiceOf('claude:default')), { agent: 'claude' });
  assert.deepEqual(openParams(choiceOf('codex:default')), { agent: 'codex' });
  for (const none of [null, undefined, '', 'default']) assert.equal(choiceOf(none).id, 'claude:default');
});

test('a version picked before stays picked, offered and running', () => {
  for (const [id, label] of [
    ['claude-opus-5-5', 'Opus 5.5'],
    ['claude-sonnet-5-5', 'Sonnet 5.5'],
    ['claude-haiku-5-5', 'Haiku 5.5'],
  ]) {
    assert.equal(choiceOf(id).label, label);
    assert.deepEqual(openParams(choiceOf(id)), { agent: 'claude', model: id });
    assert.equal(offeredWith(id).at(-1).id, id);
    // Its open conversation is the same choice, so nothing restarts.
    assert.equal(choiceForConversation('claude', id).id, choiceOf(id).id);
  }
  assert.equal(offeredWith('opus'), CHOICES);
  assert.equal(offeredWith('default'), CHOICES);
});

test('a conversation reads as the choice that opens one like it', () => {
  for (const c of CHOICES) assert.equal(choiceForConversation(c.agent, c.model).id, c.id);
});

test('a model id reads as its name, and an unknown one as itself', () => {
  assert.equal(modelName('claude-opus-5'), 'Opus 5');
  assert.equal(modelName('claude-haiku-4-5-20251001'), 'Haiku 4.5');
  assert.equal(modelName('claude-fable-5-2'), 'Fable 5.2');
  assert.equal(modelName('us.anthropic.claude-opus-5-5'), 'us.anthropic.claude-opus-5-5');
});
