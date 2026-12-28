import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ahead, readBrief, reminders, unread } from '../lib/ahead.js';
import { DEFAULTS, cleanSettings } from '../lib/track.js';
import { localDay } from '../lib/usage.js';

const now = Date.now(), day = (n) => { const d = new Date(now); d.setDate(d.getDate() + n); return localDay(d); };
const world = {
  now, values: { followers: 9500, views: 10 },
  events: [{ id: 'a', title: 'Team call', start: now + 20 * 60_000 }, { id: 'b', title: 'Later', start: now + 5 * 3_600_000 }, { id: 'c', title: 'Holiday', allDay: true, start: day(0) }],
  deals: [{ id: 'd', brand: 'Soon', stage: 'talks', due: day(2), amount: 5 }, { id: 'e', brand: 'Late', stage: 'production', due: day(-4), amount: 5 }, { id: 'f', brand: 'Paid', stage: 'paid', due: day(0) }, { id: 'g', brand: 'Far', stage: 'talks', due: day(9) }],
  log: [{ id: 'l', who: 'Sam', follow: day(0), status: 'Sent' }, { id: 'm', who: 'Alex', follow: day(0), status: 'Declined' }, { id: 'n', who: 'Old', follow: day(-60), status: '' }],
  goals: [{ id: 'x', metric: 'followers', target: 10_000 }, { id: 'y', metric: 'views', target: 1000 }],
};
const mail = [{ key: 'k1', id: '1', url: 'https://mail.google.com/1', from: 'Sam', subject: 'Price?' }, { key: 'k2', id: '2', url: '', from: 'Shop', subject: 'Sale' }];
const ANSWER = 'Sure: {"brief":" A calm day. ","first":["Call",5],"mail":[{"id":"1","sort":"answer","why":"asks","draft":"Hi Sam"},{"id":"9","sort":"answer","draft":"made up"}]}';
const settings = (a) => cleanSettings({ ahead: a }, DEFAULTS);

test('reminders hold what is near and leave out the rest', () => {
  assert.deepEqual(reminders(world).map((r) => r.name || r.metric), ['Team call', 'Late', 'Soon', 'Sam', 'followers']);
  assert.deepEqual(reminders({ now }), []);
});
test('a brief takes known emails only, and shows the ones the AI forgot', () => {
  const b = readBrief(ANSWER, mail);
  assert.deepEqual([b.text, b.first, b.mail.map((m) => [m.key, m.sort, m.draft])], ['A calm day.', ['Call'], [['k1', 'answer', 'Hi Sam'], ['k2', 'read', '']]]);
  assert.throws(() => readBrief('sorry'), /could not read/);
});
test('emails are read in full, a finished one is skipped, and only Gmail may become a link', async () => {
  const calls = [], c = {
    servers: async () => [{ name: 'claude.ai Gmail' }],
    read: async (_, tool, args) => { calls.push(tool); return tool === 'search_threads' ? { threads: [{ id: '1', messages: [{ date: 'x' }] }, { id: '2', messages: [{ date: 'x' }] }] } : { viewUrl: 'javascript:alert(1)', messages: [1, 2, 3].map((i) => ({ sender: 'sam@example.com', subject: 'Hi', plaintextBody: `text ${i}` })) }; },
  };
  const [m, ...rest] = await unread(c, { 'mail:2:x': '2026-01-01' });
  assert.deepEqual([rest.length, m.url, m.messages.map((x) => x.text), calls], [0, '', ['text 2', 'text 3'], ['search_threads', 'get_thread']]);
  assert.deepEqual(await unread({ ...c, read: async () => ({}) }), []);
  await assert.rejects(unread({ servers: async () => [] }), /not connected/);
});
test('the AI is asked only when switched on, once a day by itself, and twice at most when it fails', async () => {
  const data = { settings: settings({}) }, prompts = [];
  let fail = true;
  const a = ahead({ data, save() {}, look: async () => world, ai: async () => ({ kind: 'codex' }), claude: () => assert.fail('no emails for Codex'), askAi: async (_, system, prompt) => { prompts.push(prompt); if (fail) throw new Error('no answer'); return ANSWER; } });
  const at = (h, m = 0) => { const d = new Date(now); d.setHours(h, m, 0, 0); return d; };
  assert.deepEqual(await a.routes['GET /api/ahead'](), { on: false });
  assert.throws(() => a.routes['POST /api/ahead/write'](), /Turn on/);
  data.settings = settings({ on: true, mail: true, at: '08:00' });
  assert.equal(a.tick(at(9)), null, 'not by itself unless asked');
  data.settings = settings({ on: true, mail: true, daily: true, at: '08:00' });
  assert.equal(a.tick(at(7)), null, 'too early');
  await a.tick(at(9));
  assert.equal(a.tick(at(9, 10)), null, 'not again at once');
  await a.tick(at(9, 40));
  assert.equal(a.tick(at(11)), null, 'two tries');
  assert.equal(prompts.length, 2);
  let v = await a.routes['GET /api/ahead']();
  assert.deepEqual([v.problem, v.brief, v.count, v.items.length], ['no answer', null, 2, 5]);
  fail = false;
  await Promise.all([a.routes['POST /api/ahead/write'](), a.routes['POST /api/ahead/write']()]);
  await new Promise((r) => { setTimeout(r, 20); });
  v = await a.routes['GET /api/ahead']();
  assert.equal(prompts.length, 3, 'two presses are one brief');
  assert.match(v.brief.note, /need Claude/);
  assert.equal((await a.routes['POST /api/ahead/done']({ key: v.items[0].key })).items.length, 4);
});
test('settings of an older version get the new switch, turned off', () => {
  const { ahead: _, ...old } = DEFAULTS;
  assert.deepEqual(cleanSettings({ ahead: { on: true, at: '99:00' } }, old).ahead, { on: true, daily: false, at: '08:00', mail: false });
});
