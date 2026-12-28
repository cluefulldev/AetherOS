import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { askOnce, claudeItems, codexItems } from '../lib/chat.js';
import { myTabs } from '../lib/mytabs.js';
import { cleanTab, fill, missing, readTab } from '../lib/tabs.js';

const starter = () => JSON.parse(fs.readFileSync(new URL('../tabs/elevenlabs.json', import.meta.url)));
const small = (more = {}) => ({ name: 'T', apis: { a: { name: 'A', base: 'https://a.test' } }, actions: { get: { api: 'a', path: '/x' } }, blocks: [{ type: 'code', show: 'get' }], ...more });

test('a tab is checked before it is used', () => {
  assert.deepEqual(Object.keys(cleanTab(starter(), 4747).actions), ['voices', 'write', 'speak']);
  const no = (x, why) => assert.throws(() => cleanTab(x, 4747), why);
  no(small({ apis: { a: { name: 'A', base: 'http://a.test' } } }), /https/);
  no(small({ apis: { a: { name: 'A', base: 'http://localhost:4747' } } }), /itself/);
  no(small({ apis: { a: { name: 'A', base: 'http://127.0.0.1:4747/api' } } }), /itself/);
  no(small({ actions: { get: { api: 'a', path: '/x', headers: { Host: 'b' } } } }), /not allowed/);
  no(small({ actions: { get: { api: 'a', path: '/x', method: 'POST', auto: true } } }), /only GET/);
  no(small({ actions: { get: { api: 'constructor', path: '/x' } } }), /must name/);
  no(small({ blocks: [{ type: 'script', text: 'x' }] }), /must be one of/);
  no(small({ blocks: [{ type: 'text', text: '{{nothing}}' }] }), /not the id/);
  assert.equal(readTab(`Here you go:\n\`\`\`json\n${JSON.stringify(small())}\n\`\`\``, 4747).name, 'T');
  assert.throws(() => readTab('{"cannot":"No such service."}', 4747), /No such/);
});
test('values keep their type, and cannot break out of an address', () => {
  assert.deepEqual(fill({ n: '{{n}}', t: 'a {{n}}', gone: '{{e}}' }, { n: 3, e: '' }), { n: 3, t: 'a 3' });
  assert.equal(fill('/v/{{x}}', { x: '../../k?a=b' }, encodeURIComponent), '/v/..%2F..%2Fk%3Fa%3Db');
  const tab = cleanTab(starter(), 4747);
  assert.deepEqual(missing(tab, tab.actions.speak, { model: 'm', script: 'hi' }), ['Voice']);
});
test('a key goes only to its own service, only after Connect, and never to the page', async (t) => {
  const seen = [], serve = (fn) => new Promise((ok) => { const s = http.createServer(fn).listen(0, '127.0.0.1', () => { t.after(() => s.close()); ok(s.address().port); }); });
  const port = await serve((q, r) => { seen.push([q.url, q.headers['x-key']]); r.setHeader('content-type', q.url === '/sound' ? 'audio/mpeg' : 'application/json'); r.end(q.url === '/sound' ? 'mp3' : '{"ok":[1]}'); });
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'pos-')), root = path.join(import.meta.dirname, '..');
  const spec = cleanTab(small({ apis: { a: { name: 'A', base: `http://127.0.0.1:${port}`, auth: { type: 'header', name: 'x-key' } } }, actions: { get: { api: 'a', path: '/x', then: 'sound' }, sound: { api: 'a', path: '/sound' } }, blocks: [{ type: 'audio', show: 'sound' }] }), 4747);
  fs.mkdirSync(path.join(data, 'tabs'));
  fs.writeFileSync(path.join(data, 'tabs/one.json'), JSON.stringify({ id: 'one', made: 1, spec, before: null, allowed: [] }));
  const { routes, file } = myTabs({ data, root, port: 4747 });
  const run = () => routes['POST /api/tab/run']({ id: 'one', action: 'get', inputs: {} });
  await assert.rejects(run(), /Connect A first/);
  assert.equal(seen.length, 0);
  const page = routes['POST /api/tab/connect']({ id: 'one', api: 'a', key: ' secret-1 ' });
  assert.ok(page.services[0].on && !JSON.stringify(page).includes('secret-1'));
  const out = await run();
  assert.deepEqual(seen, [['/x', 'secret-1'], ['/sound', 'secret-1']]);
  assert.deepEqual([out.get, out.sound.type, String(file(out.sound.file.slice(8)).data)], [{ ok: [1] }, 'audio/mpeg', 'mp3']);
  if (process.platform !== 'win32') assert.equal(fs.statSync(path.join(data, 'keys.json')).mode & 0o77, 0);
  routes['POST /api/forget']({ origin: `http://127.0.0.1:${port}` });
  await assert.rejects(run(), /Connect A first/);
});
test('what is typed in a section is kept on the disk, one block at a time', () => {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'pos-')), root = path.join(import.meta.dirname, '..'), start = () => myTabs({ data, root, port: 4747 }).routes;
  let r = start();
  const { id } = r['POST /api/tab/new'](), type = (typed) => r['POST /api/tab/typed']({ id, typed }), typed = () => r['GET /api/tab'](null, new URLSearchParams({ id })).typed;
  assert.deepEqual(typed(), {});
  type({ note1: 'Hello', size: 3 });
  type({ list1: [{ text: 'Milk', done: true }] });
  r['POST /api/tab/save']({ id, spec: { name: 'Mine', blocks: [{ type: 'note', id: 'note1' }] } });
  r = start(); // the app was closed and opened
  assert.deepEqual(typed(), { note1: 'Hello', size: 3, list1: [{ text: 'Milk', done: true }] });
  for (const bad of [null, { 'a b': 1 }, { a: { b: 1 } }, { a: [1] }, { a: 'x'.repeat(5e6) }]) assert.throws(() => type(bad), /Bad request|too much/);
  assert.equal(typed().note1, 'Hello');
});
test('a question ends when its answer is there, also with a helper that stays open', { skip: process.platform === 'win32' }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pos-')), file = path.join(dir, 'ai');
  const ask = (script, more) => { fs.writeFileSync(file, `#!/bin/sh\nsleep 5 &\n${script}\n`, { mode: 0o755 }); return askOnce({ kind: 'claude', bin: [file], env: process.env, cwd: dir, system: '', prompt: '', ...more }); };
  const start = Date.now();
  assert.equal(await ask(`echo '{"type":"result","result":"42"}'`), '42');
  await assert.rejects(ask('wait', { seconds: .2 }), /too long/);
  assert.ok(Date.now() - start < 3000);
});
test('a redirect never carries the key along', async () => {
  const { send } = await import('../lib/tabs.js'), real = globalThis.fetch, seen = [];
  globalThis.fetch = async (url, o) => { seen.push([String(url), o.headers.authorization]); return seen.length === 1 ? new Response(null, { status: 302, headers: { location: 'https://files.test/a' } }) : Response.json({ fine: true }); };
  try { assert.deepEqual(await send({ name: 'A', base: 'https://a.test', auth: { type: 'bearer' } }, { method: 'GET', path: '/x' }, {}, 'k'), { fine: true }); } finally { globalThis.fetch = real; }
  assert.deepEqual(seen, [['https://a.test/x', 'Bearer k'], ['https://files.test/a', undefined]]);
});
test('what Claude and Codex report becomes a conversation', () => {
  const read = (make, events) => { const items = new Map(), turns = []; const on = make((i) => items.set(i.id, { ...items.get(i.id), ...i }), (s) => turns.push(s)); events.forEach(on); return [[...items.values()], turns]; };
  const say = (event) => ({ type: 'stream_event', event });
  const [items, turns] = read(claudeItems, [
    say({ type: 'content_block_start', content_block: { type: 'text' } }), say({ type: 'content_block_delta', delta: { type: 'text_delta', text: 'Hel' } }),
    { type: 'assistant', message: { content: [{ type: 'text', text: 'Hello' }] } }, { type: 'assistant', message: { content: [{ type: 'tool_use', id: 'u', name: 'Bash', input: { command: 'ls' } }] } },
    { type: 'control_request', request_id: 'q', request: { subtype: 'can_use_tool', tool_name: 'Bash', input: { command: 'ls' } } },
    { type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 'u' }] } }, { type: 'result', result: 'Which one?' },
  ]);
  assert.deepEqual(items.map((i) => [i.role, i.text, i.state]), [['ai', 'Hello', undefined], ['tool', 'ls', 'done'], ['ask', 'ls', undefined]]);
  assert.deepEqual(turns, ['input', 'input']);
  const [codex, ends] = read(codexItems, [{ type: 'item.completed', item: { id: 'item_1', type: 'agent_message', text: 'Done.' } }, { type: 'turn.completed' }, { type: 'item.completed', item: { id: 'item_1', type: 'agent_message', text: 'Again.' } }]);
  assert.deepEqual([codex.map((i) => i.text), ends], [['Done.', 'Again.'], ['finished']]);
});
