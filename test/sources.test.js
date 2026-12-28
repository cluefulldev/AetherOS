import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { FIELDS, dayOf, fromJson, fromText, guess, guessStage, money, plain, sheetUrl, sources } from '../lib/sources.js';

test('amounts in words', () => {
  for (const [x, n] of [['5k', 5000], ['$1.5K', 1500], ['2 million', 2e6], ['1.1k USD', 1100], ['$1,200.50', 1200.5], ['300 monthly', 300], [70, 70], ['500-800', 0], ['', 0]]) assert.equal(money(x), n, x);
});

const rich = (s) => [{ plain_text: s }], KEY = 'ntn_sample_key_for_tests_only';
const columns = { Company: { id: 'title', name: 'Company', type: 'title', title: {} }, Fee: { id: 'f', name: 'Fee', type: 'number', number: {} }, Status: { id: 's', name: 'Status', type: 'status', status: { options: [{ name: 'Pitching' }, { name: 'Not paid yet' }, { name: 'Paid' }] } }, 'Due date': { id: 'd', name: 'Due date', type: 'date', date: {} }, Email: { id: 'e', name: 'Email', type: 'email', email: {} } };
const page = (n, stage, more = {}) => ({ object: 'page', id: `p${n}`, url: `https://www.notion.so/p${n}`, properties: { Company: { id: 'title', type: 'title', title: rich(`Brand ${n}`) }, Fee: { id: 'f', type: 'number', number: n }, Status: { id: 's', type: 'status', status: { name: stage } }, 'Due date': { id: 'd', type: 'date', date: { start: '2027-01-05T09:00:00.000Z' } }, Email: { id: 'e', type: 'email', email: null } }, ...more });

test('columns of every kind become text or numbers, and stages are guessed', () => {
  assert.equal(plain({ type: 'formula', formula: { type: 'number', number: 16 } }), 16);
  assert.equal(plain({ type: 'rollup', rollup: { type: 'array', array: [{ type: 'title', title: rich('A') }, { type: 'number', number: 2 }] } }), 'A, 2');
  assert.equal(plain({ type: 'select', select: null }), '');
  assert.equal(plain({ type: 'relation', relation: [{ id: 'x' }] }), '');
  assert.deepEqual(['Not paid yet', 'Paid', 'Declined', 'In progress', 'New', 'No reply'].map(guessStage), ['production', 'paid', 'declined', 'production', 'talks', 'talks']);
  assert.deepEqual(guess('deals', Object.values(columns).map((c) => ({ ...c, key: c.id }))), { amount: 'f', due: 'd', stage: 's', brand: 'title', contact: 'e' });
  assert.ok(FIELDS.log.who.must);
});

const make = (t, data = {}, more = {}) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sources-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const b = sources({ data, dir, port: 4747, save() {}, ...more });
  return { ...b, store: b.data, data, dir, post: (way, x) => b.routes[`POST /api/sources/${way}`](x), get: (way, q) => b.routes[`GET /api/sources/${way}`](null, new URLSearchParams(q)) };
};

test('Notion is only read, more pages are followed, a problem keeps the last rows, and 2.5 moves over', async (t) => {
  const sent = [];
  let broken = false, busy = 1;
  t.mock.method(globalThis, 'fetch', async (url, o) => {
    const way = new URL(url).pathname.slice(4), body = o.body && JSON.parse(o.body);
    sent.push([new URL(url).origin, o.method, way]);
    if (o.headers.authorization !== `Bearer ${KEY}`) return new Response('{}', { status: 401 });
    if (broken) return new Response('{}', { status: 404 });
    if (way === 'users/me') return Response.json({ bot: { workspace_name: 'Sample space' } });
    if (way === 'search') return Response.json({ results: [{ object: 'data_source', id: 'src', title: rich('Outreach') }], has_more: false });
    if (way === 'data_sources/src') return Response.json({ title: rich('Outreach'), properties: columns });
    if (busy) { busy--; return new Response('{}', { status: 429, headers: { 'retry-after': '1' } }); }
    return Response.json(body.start_cursor ? { results: [page(3, 'Paid', { url: 'javascript:alert(1)' })], has_more: false, next_cursor: null } : { results: [page(1, 'Pitching'), page(2, 'Not paid yet')], has_more: true, next_cursor: 'c' });
  });
  const b = make(t), deals = (v) => v.deals.map((d) => [d.brand, d.amount, d.stage, d.due, d.url]);
  await assert.rejects(() => b.post('notion', { key: 'ntn_wrong_key_that_is_long_enough' }), /does not accept/);
  assert.equal((await b.post('notion', { key: ` ${KEY}\n` })).notion.name, 'Sample space');
  const [base] = await b.get('notion'), s = await b.post('save', { kind: 'notion', from: base.id }), m = b.get('match', { id: s.id, to: 'deals' });
  assert.throws(() => b.post('use', { source: s.id, to: 'deals', match: {} }), /Brand/);
  const rows = [['Brand 1', 1, 'declined', '2027-01-05', 'https://www.notion.so/p1'], ['Brand 2', 2, 'production', '2027-01-05', 'https://www.notion.so/p2'], ['Brand 3', 3, 'paid', '2027-01-05', '']];
  const seen = await b.post('use', { source: s.id, to: 'deals', match: m.match, stages: { ...m.stages, Pitching: 'declined' } });
  assert.deepEqual(deals(seen), rows);
  assert.ok(!JSON.stringify([seen, s]).includes(KEY));
  broken = true;
  const after = await b.post('sync');
  assert.equal(after.deals.length, 3);
  assert.match(after.list[0].problem, /does not show/);
  assert.ok(sent.every(([at, how, way]) => at === 'https://api.notion.com' && (how === 'GET' || way === 'search' || way.endsWith('/query'))), 'only questions, never a change');
  await b.post('unnotion');
  assert.deepEqual([b.data.sources.notion.key, b.view().deals, fs.readdirSync(b.dir)], ['', [], []]);
  broken = false;
  const old = make(t, { notion: { key: KEY, name: 'Sample space', tables: [{ id: 'u', source: 'src', name: 'Outreach', to: 'deals', match: { brand: 'title', amount: 'f', stage: 's', due: 'd' }, stages: { Pitching: 'declined' }, rows: [] }] } });
  assert.deepEqual([old.data.notion, old.view().uses[0].problem], [undefined, '']);
  await old.sync();
  assert.deepEqual(deals(old.view()), rows);
});

test('days, sheet addresses, CSV and JSON are read', () => {
  assert.deepEqual(['2027-01-31T10:00Z', '1/31/2027', '31.1.2027', 'Jan 31, 2027', '31 January 2027', 'soon', '40/40/2027'].map((x) => dayOf(x)), [...Array(5).fill('2027-01-31'), '', '']);
  assert.equal(dayOf('2/1/2027', true), '2027-01-02');
  const id = '1AbCdEfGhIjKlMnOpQrStUv';
  assert.equal(sheetUrl(`https://docs.google.com/spreadsheets/d/${id}/edit?usp=sharing#gid=12`), `https://docs.google.com/spreadsheets/d/${id}/export?format=csv&gid=12`);
  assert.equal(sheetUrl(`https://docs.google.com/spreadsheets/d/e/2PACX-${id}/pubhtml?gid=3&single=true`), `https://docs.google.com/spreadsheets/d/e/2PACX-${id}/pub?output=csv&gid=3&single=true`);
  assert.equal(sheetUrl('https://script.google.com/macros/s/AKfy-x_1/exec'), 'https://script.google.com/macros/s/AKfy-x_1/exec');
  for (const bad of ['', `https://docs.google.com.example.com/spreadsheets/d/${id}`, 'https://docs.google.com/document/d/1AbCdEfGhIjKlMnOp', 'http://script.google.com/macros/s/x/exec']) assert.throws(() => sheetUrl(bad), /Google Sheet/);
  const csv = fromText('Brand,Fee,When,,Fee\nNorthwind,"$1,200",13/01/2027,,5\nContoso,300,02/01/2027,,6\n');
  assert.deepEqual(csv.columns.map((c) => [c.id, c.type]), [['Brand', 'text'], ['Fee', 'money'], ['When', 'date'], ['Fee (2)', 'money']]);
  assert.deepEqual(csv.rows.map((r) => r.cells), [['Northwind', 1200, '2027-01-13', 5], ['Contoso', 300, '2027-01-02', 6]]);
  assert.throws(() => fromText('<!doctype html>'), /web page/);
  const json = { ok: true, data: { orders: [{ id: 1, who: { name: 'Ann' }, tags: ['a', 'b'] }, { id: 2, paid: true }] }, few: [{ x: 1 }] }, x = fromJson(json);
  assert.deepEqual([x.list, x.columns.map((c) => c.name), x.rows[1].cells], ['data.orders', ['id', 'who › name', 'tags', 'paid'], [2, '', '', 'Yes']]);
  assert.equal(fromJson(json, 'few').rows.length, 1);
  assert.deepEqual(fromJson({ balance: 12 }).rows[0].cells, [12]);
  assert.deepEqual(fromJson([['Day', 'Views'], ['2027-01-01', 4]]).columns.map((c) => c.type), ['date', 'number']);
  assert.throws(() => fromJson({ error: 'wrong key' }), /wrong key/);
});

test('a source keeps its columns, its key stays where it belongs, and widgets get its rows', async (t) => {
  let csv = 'Name,Views\nA,1\nB,2', got;
  t.mock.method(globalThis, 'fetch', async (url, o) => { got = [String(url), o.headers]; return new Response(csv, { headers: { 'content-type': 'text/csv' } }); });
  const b = make(t), s = await b.post('save', { kind: 'link', from: 'https://api.example.com/v1/list?page=1&page=2', auth: { type: 'header', name: 'x-api-key' }, key: 'secret-1' });
  assert.deepEqual([got[0], got[1]['x-api-key'], s.columns.map((c) => c.key), s.name], ['https://api.example.com/v1/list?page=1&page=2', 'secret-1', ['c1', 'c2'], 'api.example.com']);
  assert.ok(!JSON.stringify([s, b.view(), b.own()]).includes('secret-1'));
  csv = 'Day,Name,Views\n2027-01-01,A,1'; // a new column in front
  await b.post('sync');
  assert.deepEqual(b.data.sources.list[0].columns.map((c) => c.key), ['c3', 'c1', 'c2']);
  csv = 'Day,Channel,Views\n2027-01-01,A,1'; // and one with another name
  await b.post('sync');
  assert.deepEqual([b.data.sources.list[0].columns[1].key, b.own()[s.id].fields.c1], ['c1', 'Channel']);
  assert.equal(b.own()[s.id].types.c3, 'date');
  await assert.rejects(() => b.post('save', { id: s.id, from: 'https://other.example.com/x' }), /Paste the key/);
  for (const bad of ['http://example.com/x', 'http://localhost:4747/api/state', 'https://me:pw@example.com/x', 'file:///etc/passwd']) await assert.rejects(() => b.post('save', { kind: 'link', from: bad }), bad);
  assert.equal(b.view().list.length, 1);
  const f = await b.post('save', { kind: 'file', from: 'deals.csv', text: 'Brand,Amount,Status\nTailspin,50,Paid\n,3,Paid' }), m = b.get('match', { id: f.id, to: 'deals' });
  assert.deepEqual([f.name, m.stages, m.match], ['deals', { Paid: 'paid', Tailspin: 'talks' }, { amount: 'c2', stage: 'c3', brand: 'c1' }]);
  assert.deepEqual((await b.post('use', { source: f.id, to: 'deals', match: m.match })).deals.map((d) => [d.brand, d.amount, d.stage, d.from]), [['Tailspin', 50, 'paid', 'deals']]);
  await b.post('save', { id: f.id, from: 'new.csv', text: 'Company name,Total,Status,More\nFabrikam,9,New,1' });
  assert.match(b.view().uses[0].problem, /Brand/);
  assert.deepEqual(b.store(f.id), [{ _id: '0', c4: 'Fabrikam', c5: 9, c3: 'New', c6: 1 }]);
  await b.post('remove', { id: f.id });
  assert.deepEqual([b.view().uses, b.rows('deals'), b.store(f.id)], [[], [], []]);
});
