import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { spawn } from 'node:child_process';
import WebSocket from 'ws';
import { find } from '../lib/find.js';
import { claudeRecord, codexReader, cost, keepCosts, records, summarise } from '../lib/usage.js';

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
  // A log that this account may not read hides nothing else. (Root may read everything.)
  fs.mkdirSync(path.join(dir, 'locked'));
  fs.writeFileSync(path.join(dir, 'locked.jsonl'), '', { mode: 0 });
  fs.chmodSync(path.join(dir, 'locked'), 0);
  assert.equal(summarise(await records(home), prices, 7).totals.tokens, 114);
});
test('the cost of a day stays after its logs are deleted', () => {
  const now = new Date('2026-12-28T12:00').getTime(), at = (days, model = 'claude-opus-5-6') => ({ ...base, tool: 'Claude', cwd: '/c', model, output: 1e6, t: now - days * 86_400_000 });
  const kept = {}, sum = () => Object.values(kept).reduce((a, b) => a + b, 0);
  assert.deepEqual(keepCosts(kept, [at(0), at(200), at(1, 'mystery')], prices, now), { changed: true, unpriced: ['mystery'] });
  near(sum(), 40); // also what is older than 90 days
  assert.equal(keepCosts(kept, [at(0)], prices, now).changed, false);
  assert.equal(keepCosts(kept, [], prices, now).changed, false);
  near(sum(), 40);
  keepCosts(kept, [at(0), at(0)], prices, now);
  near(sum(), 60);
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
  fs.mkdirSync(path.join(dir, 'bin'));
  fs.writeFileSync(path.join(dir, 'bin/claude'), '#!/bin/sh\nexec cat\n', { mode: 0o755 });
  fs.writeFileSync(path.join(dir, 'data.json'), JSON.stringify({ workspaces: [folder], deals: [{ id: 'old', brand: 'Before', contact: '', channel: '', amount: 5, stage: 'talks' }] })); // as early copies saved it
  const app = spawn(process.execPath, ['server.js'], { cwd: new URL('..', import.meta.url), env: { ...process.env, PATH: `${path.join(dir, 'bin')}${path.delimiter}${process.env.PATH}`, PORT, PERSONAL_OS_DATA: dir, NO_OPEN: '1' } });
  t.after(() => app.kill());
  const ticket = `/?ticket=${String(await new Promise((r) => app.stdout.once('data', r))).match(/ticket=(\w+)/)[1]}`;
  const call = (method, url, body, headers = {}) => new Promise((ok, no) => {
    const q = http.request({ host: '127.0.0.1', port: PORT, method, path: url, headers: { host: H, cookie, ...headers } }, async (res) => {
      let text = '';
      for await (const c of res) text += c;
      ok({ code: res.statusCode, text, cookie: res.headers['set-cookie']?.[0] });
    });
    q.on('error', no).end(body && JSON.stringify(body));
  });
  let cookie = '';
  const mine = { origin: `http://${H}` };
  // Another account on this computer reaches the port as well, but gets only the files of the app itself.
  assert.equal((await call('GET', '/')).code, 200);
  for (const url of ['/api/state', '/result/x', '/backgrounds/x.jpg']) assert.equal((await call('GET', url)).code, 403);
  assert.equal((await call('POST', '/api/sessions', { kind: 'shell' }, mine)).code, 403);
  assert.equal((await call('POST', '/api/ticket', {}, mine)).code, 403);
  await assert.rejects(new Promise((ok, no) => new WebSocket(`ws://${H}/alerts`, mine).on('open', ok).on('error', no)));
  assert.equal((await call('GET', '/?ticket=wrong')).cookie, undefined);
  const first = await call('GET', ticket);
  assert.match(first.cookie, /HttpOnly; SameSite=Strict/);
  cookie = first.cookie.split(';')[0];
  assert.equal((await call('GET', ticket)).cookie, undefined); // a ticket works once
  if (process.platform !== 'win32') assert.equal(fs.statSync(path.join(dir, 'key')).mode & 0o077, 0);
  // A second copy finds the first one through the key in the folder.
  const second = spawn(process.execPath, ['server.js'], { cwd: new URL('..', import.meta.url), env: { ...process.env, PORT, PERSONAL_OS_DATA: dir, NO_OPEN: '1' } });
  let said = '';
  second.stdout.on('data', (d) => { said += d; });
  assert.equal(await new Promise((r) => second.on('exit', r)), 0);
  assert.match(said, /already running/);
  assert.match((await call('GET', said.match(/\/\?ticket=\w+/)[0])).cookie, /^aether-/);
  assert.equal((await call('GET', '/api/state')).code, 200);
  assert.equal((await call('GET', '/api/state', null, { host: 'evil.test' })).code, 403);
  assert.equal((await call('POST', '/api/sessions', { kind: 'shell' })).code, 403);
  assert.equal((await call('POST', '/api/sessions', { kind: 'shell' }, { origin: 'https://evil.test' })).code, 403);
  assert.equal((await call('GET', '/%2e%2e/server.js')).code, 404);
  // A chat has no terminal and no token, so nobody can report in its name.
  if (process.platform !== 'win32') {
    const chat = JSON.parse((await call('POST', '/api/sessions', { kind: 'claude', look: 'aether' }, mine)).text), report = JSON.stringify({ hook_event_name: 'Stop' });
    assert.ok(chat.id);
    cookie = '';
    assert.equal((await call('POST', '/hook/undefined', report)).code, 403);
    cookie = first.cookie.split(';')[0];
    await call('POST', '/api/end', { id: chat.id }, mine);
  }
  // An address that cannot be read must not stop the app. A web page can ask for one.
  await new Promise((r) => http.request({ host: '127.0.0.1', port: PORT, path: '//', headers: { host: H, cookie, ...mine, connection: 'Upgrade', upgrade: 'websocket' } }).on('error', r).end());
  assert.equal((await call('GET', '/api/state')).code, 200);
  assert.equal((await call('GET', '/%2e%2e%5cserver.js')).code, 404);
  assert.equal((await call('POST', '/api/sessions', { kind: 'ssh', host: '-oProxyCommand=x' }, mine)).code, 400);
  const deal = (item) => call('POST', '/api/item', { list: 'deals', item }, mine), saved = () => JSON.parse(fs.readFileSync(path.join(dir, 'data.json'))).deals;
  assert.equal((await deal({ id: '1', brand: 'A', amount: -5, stage: 'paid' })).code, 400);
  assert.equal((await deal({ id: '1', brand: 'A', amount: 500, stage: 'paid' })).code, 200);
  assert.deepEqual(saved().map((d) => d.amount), [5, 500]); // the deal of the earlier copy is still there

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
  await assert.rejects(new Promise((ok, no) => new WebSocket(`ws://${H}/ws?id=${id}`, { origin: 'https://evil.test', headers: { cookie } }).on('open', ok).on('error', no)));
  const ws = new WebSocket(`ws://${H}/ws?id=${id}`, { ...mine, headers: { cookie } });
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
