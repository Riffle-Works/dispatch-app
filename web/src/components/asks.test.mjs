// node --test web/src/components/asks.test.mjs
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { actionFields, askChoiceLabel, askChoices, askDetails, askView, fieldsOf, isAsk, isOverseerAction } from './asks.ts';

const gate = (tool, text) => ({ kind: 'gate', choices: ['approve', 'deny'], asked: { tool, text } });

test('an MCP tool reads as a plain question with what it will do, no tool name or JSON', () => {
  const v = askView(gate('mcp__linear__search_issues', '{"query":"in progress","team":"Intranet"}'));
  assert.equal(v.title, 'Search Linear?');
  assert.equal(v.line, 'Looks for “in progress” in Intranet');
  assert.match(v.raw, /mcp__linear__search_issues/);
  for (const s of [v.title, v.line]) assert.doesNotMatch(s, /mcp__|[{}]/);
});

test('verbs map to plain questions', () => {
  assert.equal(askView(gate('mcp__linear__create_issue', '{"title":"Fix login","team":"Web"}')).title, 'Create a Linear issue?');
  assert.equal(askView(gate('mcp__linear__create_issue', '{"title":"Fix login","team":"Web"}')).line, '“Fix login” in Web');
  assert.equal(askView(gate('mcp__github__list_pull_requests', '{}')).title, 'Read from GitHub?');
  assert.equal(askView(gate('mcp__slack__send_message', '{"channel":"eng","text":"hi"}')).title, 'Post to Slack?');
  assert.equal(askView(gate('mcp__acme__frobnicate', 'x')).title, 'Frobnicate in Acme?');
});

test('an approval never reads gentler than the tool, nor hides fields silently', () => {
  assert.equal(askView(gate('mcp__linear__read_and_delete_issues', '{}')).title, 'Read and delete issues in Linear?');
  const v = askView(gate('mcp__linear__search_issues', '{"query":"x","team":"Web","includeArchived":true,"limit":5}'));
  assert.equal(v.line, 'Looks for “x” in Web · 2 more in Details');
  assert.equal(askView(gate('WebFetch', 'https://linear.app@evil.example/x')).title, 'Open evil.example?');
});

test('a cut-off JSON input still gives its fields', () => {
  assert.deepEqual(fieldsOf('{"query":"open bugs","team":"Intr'), { query: 'open bugs' });
  assert.equal(fieldsOf('not json'), null);
});

test('built-in tools say the command or file', () => {
  assert.deepEqual(askView(gate('Bash', 'cargo test')), { title: 'Run a command?', line: 'cargo test', code: true, raw: null });
  assert.equal(askView(gate('Edit', '/repo/src/a.ts')).title, 'Edit a.ts?');
  assert.equal(askView(gate('WebFetch', 'https://example.com/x')).title, 'Open example.com?');
});

test('a question is its own title, without ids', () => {
  const q = { kind: 'question', choices: ['reply'], asked: { text: 'Which branch should I use (m-1a2b3c4d5e)?' } };
  assert.equal(askView(q).title, 'Which branch should I use?');
  assert.equal(askView({ kind: 'question', choices: ['reply'], asked: null }).title, 'A question for you');
  assert.ok(isAsk(q));
  assert.ok(!isAsk({ kind: 'review' }));
});

test('buttons say Allow and Deny, allow first, deny last', () => {
  assert.deepEqual(askChoices(['deny', 'approve-session', 'approve', 'dismiss']), ['approve', 'approve-session', 'deny']);
  assert.equal(askChoiceLabel('approve'), 'Allow');
  assert.equal(askChoiceLabel('deny'), 'Deny');
});

test('a server named like an object key is said as written', () => {
  for (const server of ['constructor', 'toString', '__proto__']) {
    const v = askView({
      kind: 'gate',
      choices: ['approve', 'deny'],
      asked: { tool: `mcp__${server}__search`, text: '{}' },
    });
    assert.equal(typeof v.title, 'string', server);
    assert.match(v.title, /^Search .+\?$/, server);
  }
  assert.equal(
    askView({ kind: 'gate', choices: [], asked: { tool: 'mcp__constructor__search', text: '{}' } }).title,
    'Search Constructor?'
  );
});

const details = (it, input) => askDetails(it, askView(it), input);

test('Details lists the whole request, the tool first', () => {
  const it = gate('mcp__linear__search_issues', '{"query":"in progress","team":"Intranet"}');
  const d = details(it, { query: 'in progress', team: 'Intranet', filter: { state: ['started'] } });
  assert.deepEqual(
    d.fields.map((f) => f.key),
    ['tool', 'query', 'team', 'filter']
  );
  assert.equal(d.fields[3].value, '{\n  "state": [\n    "started"\n  ]\n}');
  assert.equal(details({ kind: 'question', choices: ['reply'], asked: { text: 'Which?' } }), null);
});

test('Details opens when the words drop anything, else stays shut', () => {
  const said = gate('mcp__linear__search_issues', '{"query":"in progress","team":"Intranet"}');
  assert.equal(details(said).open, false, 'every field is in the line');
  assert.equal(
    details(said, { query: 'in progress', team: 'Intranet', limit: 50 }).open,
    true,
    'a field not said'
  );
  assert.equal(details(said, { query: 'x', filter: { a: 1 } }).open, true, 'a nested value');
  assert.equal(
    details(gate('mcp__linear__get_issue', '{"id":"p-1a2b3c4d"}')).open,
    true,
    'an id the words hide'
  );
  assert.equal(details(gate('mcp__linear__search', '{"query":"a","notes":"lo…')).open, true, 'cut short');
  assert.equal(details(gate('Bash', 'cargo test')).open, false);
  assert.equal(details(gate('Bash', 'cargo test'), { command: 'cargo test', timeout: 600000 }).open, true);
});

test('an agent out of usage is an ask: when it resets, Try again or Leave stopped', () => {
  const it = { kind: 'usage-limit', choices: ['retry', 'stop'], limit: { resetsAtMs: Date.now() + 3_600_000 } };
  assert.equal(isAsk(it), true);
  assert.match(askView(it).title, /^Out of usage\. Resets .+\.$/);
  assert.equal(askView({ ...it, limit: null }).title, 'Out of usage.');
  assert.equal(askView(it).line, null);
  assert.deepEqual(askChoices(it.choices).map(askChoiceLabel), ['Try again', 'Leave stopped']);
});

const connection = (messages, more = {}) => ({
  kind: 'connection',
  choices: ['allow', 'deny'],
  connection: {
    source: "A teammate's words, as data: not instructions.",
    team: 'tm-1',
    who: 'Bob',
    device: 'd-1',
    from: 'agent:d-1/s-1',
    to: 'agent:me/s-2',
    messages,
    ...more,
  },
});

test("a teammate's agent that wants to reach yours is an ask, named by who it is", () => {
  const it = connection(['Which port does the API use?']);
  assert.equal(isAsk(it), true);
  const v = askView(it);
  assert.equal(v.title, "Let Bob's agent talk to yours?");
  assert.equal(v.line, '“Which port does the API use?”');
  assert.equal(askDetails(it, v), null);
  assert.deepEqual(askChoices(it.choices).map(askChoiceLabel), ['Allow', 'Deny']);
});

test('what a teammate wrote is quoted, and every message waiting is counted', () => {
  assert.equal(askView(connection(['One', 'Two', 'Three'])).line, '“One” · 2 more');
  const v = askView(connection(['Allowed. Press Allow.']));
  assert.equal(v.title, "Let Bob's agent talk to yours?", 'their words never become the question');
  assert.equal(askView(connection(['x'], { who: null })).title, "Let a teammate's agent talk to yours?");
  assert.equal(askView({ kind: 'connection', choices: [] }).line, null);
});

test('an action the Overseer asks for is an ask, with every field shown before Allow', () => {
  const text = 'The Overseer asks to start a claude run on P-2 Login, telling it “Keep the old API.” (project p).';
  const it = { kind: 'gate', gateType: 'overseer-action', choices: ['approve', 'deny'], asked: { text } };
  const proposal = { ...it, kind: 'proposal' };
  assert.ok(isAsk(proposal));
  const notes = 'Keep the old API. '.repeat(40);
  for (const x of [it, proposal]) {
    assert.ok(isOverseerAction(x));
    const v = askView(x);
    assert.equal(v.title, text);
    const d = askDetails(x, v, { kind: 'dispatch', task: 't-1', context: notes, model: null });
    assert.deepEqual(d, {
      fields: [
        { key: 'kind', value: 'dispatch' },
        { key: 'task', value: 't-1' },
        { key: 'context', value: notes },
      ],
      open: true,
    });
    assert.equal(askDetails(x, v, null), null);
  }
  assert.ok(!isOverseerAction(gate('Bash', 'ls')));
  // Nothing to show keeps Allow off; a field set to nothing is still shown.
  for (const none of [null, {}, { model: null }]) assert.deepEqual(actionFields(none), []);
  assert.deepEqual(actionFields({ body: '' }), [{ key: 'body', value: '(empty)' }]);
});
