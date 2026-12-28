import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { READS, toolName, withClaude } from '../lib/connectors.js';
import { sources } from '../lib/sources.js';

// Stands in for Claude Code. Calls are written to a file, to see that nothing but the chosen read was asked for.
const FAKE = `import { appendFileSync } from 'node:fs'; import { createInterface } from 'node:readline';
const out = (x) => console.log(JSON.stringify(x)), say = (id, response) => out({ type: 'control_response', response: { subtype: 'success', request_id: id, response } });
let n = 0, call;
createInterface({ input: process.stdin }).on('line', (l) => {
  const j = JSON.parse(l), r = j.request;
  if (r?.subtype === 'mcp_status') return say(j.request_id, { mcpServers: [{ name: 'claude.ai Gmail', status: n++ ? 'connected' : 'pending', tools: [{ name: 'search_threads', annotations: { readOnly: true } }, { name: 'send_message', annotations: { destructive: true } }, { name: 'odd' }] }, { name: 'claude.ai Slack', status: 'needs-auth' }] });
  if (r) { call = j; out({ type: 'control_request', request_id: 'x1', request: { subtype: 'can_use_tool', tool_name: 'mcp__claude_ai_Gmail__send_message', input: {} } }); return out({ type: 'control_request', request_id: 'x2', request: { subtype: 'can_use_tool', tool_name: r.tool, input: r.arguments } }); }
  appendFileSync(process.argv[2], j.response.request_id + j.response.response.behavior + ' ');
  if (j.response.request_id === 'x2') say(call.request_id, { content: [{ type: 'text', text: JSON.stringify(call.request.arguments.query === 'nothing' ? {} : { threads: [{ id: '1', messageCount: 3, viewUrl: 'https://mail.google.com/1', messages: [{ subject: 'Offer <b>', sender: 'a@example.com', date: '2026-12-20T10:00:00Z', snippet: 'Hi', labelIds: ['UNREAD'] }] }] }) }] });
});`;

test('emails come from the connector as rows, and only reading is possible', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'connectors-')), log = path.join(dir, 'log'), data = {};
  t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }));
  fs.writeFileSync(path.join(dir, 'fake.mjs'), FAKE);
  const claude = { bin: [process.execPath, path.join(dir, 'fake.mjs'), log], cwd: dir }, b = sources({ data, dir: path.join(dir, 's'), port: 4747, save() {}, claude: async () => claude });
  const [gmail, slack] = await b.routes['GET /api/sources/claude']();
  assert.deepEqual([gmail.name, gmail.reads.map((r) => r.id), slack.state, slack.reads], ['Gmail', ['mail', 'search_threads'], 'needs-auth', []]);
  const s = await b.routes['POST /api/sources/save']({ kind: 'claude', from: gmail.from, read: 'mail', ask: 'is:unread' });
  assert.deepEqual(s.columns.map((c) => [c.name, c.type]), [['Subject', 'text'], ['From', 'text'], ['Date', 'date'], ['Preview', 'text'], ['Unread', 'text'], ['Messages', 'number'], ['Link', 'text']]);
  assert.deepEqual([s.name, s.rows[0].c1, s.rows[0].c3], ['Gmail: is:unread', 'Offer <b>', '2026-12-20']);
  assert.equal(fs.readFileSync(log, 'utf8'), 'x1deny x2allow ');
  assert.equal((await b.routes['POST /api/sources/save']({ id: s.id, ask: 'nothing' })).count, 0);
  await b.sync();
  assert.equal(fs.readFileSync(log, 'utf8').split(' ').length, 5 + 2, 'read again at once only the first time');
  await b.sync();
  assert.equal(fs.readFileSync(log, 'utf8').split(' ').length, 5 + 2, 'then every quarter of an hour');
  await assert.rejects(() => withClaude(claude, (c) => c.read(gmail.from, 'send_message', {})), /only reads/);
  await assert.rejects(() => withClaude(claude, (c) => c.read(gmail.from, 'odd', {})), /only reads/);
  await assert.rejects(() => b.routes['POST /api/sources/save']({ kind: 'claude', from: gmail.from, read: 'search_threads', ask: 'oops' }), /JSON/);
});
test('names and words are made safe for the connector', () => {
  assert.equal(toolName('claude.ai Foo (beta)', 'x'), 'mcp__claude_ai_Foo_beta__x');
  assert.equal(READS.files.args("it's").query, "title contains 'it\\'s'");
  assert.equal(READS.sheet.args('https://docs.google.com/spreadsheets/d/abcdefghijkl/edit#gid=0', "A'b").range, "'A''b'!A1:AZ5000");
  assert.throws(() => READS.sheet.args('https://example.com'), /Google Sheet/);
});
