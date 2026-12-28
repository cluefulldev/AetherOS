import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { spawn } from 'node:child_process';
import WebSocket from 'ws';
import { find } from '../lib/find.js';
import { claudeRecord, codexReader, cost, records, summarise } from '../lib/usage.js';

const prices = JSON.parse(fs.readFileSync(new URL('../prices.json', import.meta.url)));
const base = { input: 0, read: 0, write5m: 0, write1h: 0, output: 0, searches: 0 };
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} is not ${b}`);
const line = (id, usage, extra = {}) => ({ type: 'assistant', requestId: 'r', timestamp: new Date().toISOString(), cwd: '/w', message: { id, model: 'claude-opus-5-6', usage }, ...extra });

test('cost matches the worked example on the Claude pricing page', () => {
  near(cost({ ...base, model: 'claude-opus-5-6', input: 10_000, read: 40_000, output: 15_000 }, prices), 0.348);
});
test('cost handles long Haiku prompts, fast mode, US-only and searches', () => {
  near(cost({ ...base, model: 'claude-haiku-5-5', input: 100_000 }, prices), 0.01);
  near(cost({ ...base, model: 'claude-haiku-5-5', input: 100_001 }, prices), 0.0500005);
  near(cost({ ...base, model: 'claude-opus-5-6', output: 1e6, fast: true }, prices), 40);
  near(cost({ ...base, model: 'claude-opus-5-6', output: 1e6, us: true, searches: 3 }, prices), 22.03);
  assert.equal(cost({ ...base, model: 'mystery' }, prices), null);
});
test('cache writes split into 5 minute and 1 hour', () => {
  const r = claudeRecord(line('a', { input_tokens: 1, cache_creation_input_tokens: 10, cache_creation: { ephemeral_1h_input_tokens: 4 }, output_tokens: 2 }));
  assert.deepEqual([r.write5m, r.write1h], [6, 4]);
});
test('Codex running totals are not counted twice', () => {
  const read = codexReader('f');
  const count = (i, c, o) => read({ type: 'event_msg', timestamp: '2026-12-01T00:00:00Z', payload: { type: 'token_count', info: { total_token_usage: { input_tokens: i, cached_input_tokens: c, output_tokens: o } } } });
  read({ type: 'turn_context', payload: { model: 'm', cwd: '/c' } });
  const a = count(100, 40, 10);
  assert.deepEqual([a.model, a.cwd, a.input, a.read, a.output], ['m', '/c', 60, 40, 10]);
  assert.equal(count(100, 40, 10), null);
  const b = count(150, 60, 15);
  assert.deepEqual([b.input, b.read, b.output], [30, 20, 5]);
});
test('repeated replies count once, across files, and damaged lines are skipped', async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'pos-'));
  const dir = path.join(home, '.claude/projects/p');
  fs.mkdirSync(dir, { recursive: true });
  const one = JSON.stringify(line('x', { input_tokens: 5, output_tokens: 1 })), two = JSON.stringify(line('x', { input_tokens: 5, output_tokens: 9 }));
  fs.writeFileSync(path.join(dir, 'a.jsonl'), `${one}\n${two}\n{"broken`);
  fs.writeFileSync(path.join(dir, 'b.jsonl'), `${two}\n`);
  const s = summarise(await records(home), prices, 7);
  assert.equal(s.totals.tokens, 14);
  assert.equal(s.days.length, 7);
  assert.equal(s.days.at(-1).Claude.tokens, 14);
  // Finishing the half written line, then adding one, counts each exactly once, even when asked twice together.
  fs.writeFileSync(path.join(dir, 'c.jsonl'), JSON.stringify(line('y', { input_tokens: 100, output_tokens: 0 })).slice(0, 60));
  await records(home);
  fs.appendFileSync(path.join(dir, 'c.jsonl'), `${JSON.stringify(line('y', { input_tokens: 100, output_tokens: 0 })).slice(60)}\n`);
  const [again] = await Promise.all([records(home), records(home)]);
  assert.equal(summarise(again, prices, 7).totals.tokens, 114);
});

test('Windows: npm launchers resolve to the real program, never to cmd.exe', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pos-'));
  const add = (f, text = '') => { fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true }); fs.writeFileSync(path.join(dir, f), text, { mode: 0o755 }); };
  add('codex'); // npm also leaves a Unix script with no extension
  add('codex.cmd', '@ECHO off\r\n  SET "_prog=%dp0%\\node.exe"\r\nendLocal & "%_prog%"  "%dp0%\\node_modules\\@openai\\codex\\bin\\codex.js" %*\r\n');
  add('node_modules/@openai/codex/bin/codex.js');
  add('claude.cmd', '@ECHO off\r\n"%dp0%\\node_modules\\@anthropic-ai\\claude-code\\bin\\claude.exe"   %*\r\n');
  add('node_modules/@anthropic-ai/claude-code/bin/claude.exe');
  add('odd.cmd', 'echo hi %*');
  assert.deepEqual(find('codex', [dir], true), [process.execPath, path.join(dir, 'node_modules/@openai/codex/bin/codex.js')]);
  assert.deepEqual(find('claude', [dir], true), [path.join(dir, 'node_modules/@anthropic-ai/claude-code/bin/claude.exe')]);
  assert.equal(find('odd', [dir], true), null);
  assert.equal(find('missing', [dir], true), null);
});

test('server: terminals work and other websites are refused', async (t) => {
  const PORT = 4991, H = `127.0.0.1:${PORT}`, dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pos-')), folder = path.join(dir, 'my-site');
  fs.mkdirSync(folder);
  fs.writeFileSync(path.join(dir, 'data.json'), JSON.stringify({ workspaces: [folder] })); // as early copies saved it
  const app = spawn(process.execPath, ['server.js'], { cwd: new URL('..', import.meta.url), env: { ...process.env, PORT, PERSONAL_OS_DATA: dir, NO_OPEN: '1' } });
  t.after(() => app.kill());
  await new Promise((r) => app.stdout.once('data', r));
  const call = (method, url, body, headers = {}) => new Promise((ok, no) => {
    const q = http.request({ host: '127.0.0.1', port: PORT, method, path: url, headers: { host: H, ...headers } }, async (res) => {
      let text = '';
      for await (const c of res) text += c;
      ok({ code: res.statusCode, text });
    });
    q.on('error', no).end(body && JSON.stringify(body));
  });
  const mine = { origin: `http://${H}` };
  assert.equal((await call('GET', '/api/state')).code, 200);
  assert.equal((await call('GET', '/api/state', null, { host: 'evil.test' })).code, 403);
  assert.equal((await call('POST', '/api/sessions', { kind: 'shell' })).code, 403);
  assert.equal((await call('POST', '/api/sessions', { kind: 'shell' }, { origin: 'https://evil.test' })).code, 403);
  assert.equal((await call('GET', '/%2e%2e/server.js')).code, 404);
  assert.equal((await call('GET', '/%2e%2e%5cserver.js')).code, 404);
  assert.equal((await call('POST', '/api/sessions', { kind: 'ssh', host: '-oProxyCommand=x' }, mine)).code, 400);
  assert.equal((await call('POST', '/api/deals', [{ id: '1', brand: 'A', amount: -5, stage: 'paid' }], mine)).code, 400);
  assert.equal((await call('POST', '/api/deals', [{ id: '1', brand: 'A', amount: 500, stage: 'paid' }], mine)).code, 200);
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'data.json'))).deals[0].amount, 500);

  const state = async () => JSON.parse((await call('GET', '/api/state')).text), space = async (url, body) => { const r = await call('POST', `/api/workspaces${url}`, body, mine); return { code: r.code, ...JSON.parse(r.text) }; };
  const [old] = (await state()).workspaces;
  assert.deepEqual([old.name, old.folder, (await state()).workspaces.length], ['my-site', folder, 1]);
  assert.equal((await space('', { folder })).id, old.id);
  assert.equal((await space('', { name: ' ' })).code, 400);
  assert.equal((await space('', { name: 'X', folder: path.join(dir, 'nope') })).code, 400);
  const game = await space('', { name: 'Game' });
  const inGame = JSON.parse((await call('POST', '/api/sessions', { kind: 'shell', workspace: game.id }, mine)).text);
  assert.deepEqual([inGame.workspace, inGame.title, inGame.cwd], [game.id, 'Game', os.homedir()]);
  assert.equal((await space('/delete', { id: game.id })).code, 400);
  assert.equal((await space('/delete', { id: game.id, end: true })).code, 200);
  assert.deepEqual([(await state()).workspaces.map((w) => w.name), (await state()).sessions], [['my-site'], []]);
  assert.equal((await space('/delete', { id: old.id })).code, 200);
  assert.ok(fs.existsSync(folder));

  const { id } = JSON.parse((await call('POST', '/api/sessions', { kind: 'shell' }, mine)).text);
  await assert.rejects(new Promise((ok, no) => new WebSocket(`ws://${H}/ws?id=${id}`, { origin: 'https://evil.test' }).on('open', ok).on('error', no)));
  const ws = new WebSocket(`ws://${H}/ws?id=${id}`, mine);
  const out = await new Promise((ok, no) => {
    let text = '';
    setTimeout(() => no(new Error(`no answer: ${text}`)), 20000).unref();
    ws.on('open', () => ws.send(JSON.stringify({ input: process.platform === 'win32' ? 'echo "$(40+2)ok"\r' : 'echo $((40+2))ok\r' })));
    ws.on('message', (m) => { text += m; if (text.includes('42ok')) ok(text); });
  });
  assert.match(out, /42ok/);
  await call('POST', '/api/end', { id }, mine);
  assert.equal(JSON.parse((await call('GET', '/api/state')).text).sessions.length, 0);
});
