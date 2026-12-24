import assert from 'node:assert/strict';
import { test } from 'node:test';

import { claudeId, resumeCommand, resumeName, sideCommand, sideName } from './sidechat.ts';

test('a transcript names the Claude Code session it forks', () => {
  assert.equal(claudeId('/h/.claude/projects/-x/0b1c-22.jsonl'), '0b1c-22');
  assert.equal(claudeId('/h/.claude/projects/-x/a b.jsonl'), null);
  assert.equal(claudeId(null), null);
});

test('the side chat resumes a read-only fork and refuses odd ids', () => {
  assert.match(sideCommand('abc-1'), /claude --resume abc-1 --fork-session --permission-mode plan/);
  assert.throws(() => sideCommand("x'; rm -rf ~"));
  assert.equal(sideName('claude-code-1a2b3c'), 'claude-code-1a2b3c.side');
});

test('a past chat names its terminal in words the core takes', () => {
  assert.equal(resumeName('Remember the code word zebra-41. Reply with only: noted'), 'Remember-the-code-word-zebra-41.-Reply-w');
  assert.equal(resumeName('  Café: "fix" it…  '), 'Cafe-fix-it');
  assert.equal(resumeName('修复它'), 'past-chat');
  assert.equal(resumeName(''), 'past-chat');
  for (const t of ['a/b\nc', '--help', '..', '🙂 hi', 'x'.repeat(200)]) assert.match(resumeName(t), /^[A-Za-z0-9_][A-Za-z0-9_.-]{0,63}$/);
});

test('a past chat is continued itself, not a fork, and odd ids are refused', () => {
  assert.match(resumeCommand('abc-1'), /claude --resume abc-1'$/);
  assert.throws(() => resumeCommand('$(x)'));
  assert.throws(() => resumeCommand('--help'), 'an option is not an id');
});
