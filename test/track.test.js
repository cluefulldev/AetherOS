import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULTS, asks, claudeEvent, cleanItem, cleanSettings, codexEvents, daysOf, fortniteSums, moneyBetween, pull, overview, reachedGoals, record, robloxPlace, today, youtubeFilter } from '../lib/track.js';

const empty = () => ({ deals: [], channels: [], games: [], money: [], projects: [], ideas: [], goals: [] });

test('monthly money repeats, also in short months, and stops when told', () => {
  const e = { day: '2026-01-31', monthly: true };
  assert.deepEqual(daysOf(e, '2026-01-01', '2026-04-15'), ['2026-01-31', '2026-02-28', '2026-03-31']);
  assert.deepEqual(daysOf(e, '2026-02-01', '2026-02-28'), ['2026-02-28']);
  assert.deepEqual(daysOf({ ...e, until: '2026-03-01' }, '2026-01-01', '2026-12-31'), ['2026-01-31', '2026-02-28']);
  assert.deepEqual(daysOf({ day: '2026-05-05', monthly: true }, '2026-01-01', '2026-02-01'), []);
});
test('money adds up in cents, with paid deals', () => {
  const d = { ...empty(), money: [{ kind: 'in', amount: .1, day: '2026-01-02', source: 'g' }, { kind: 'in', amount: .2, day: '2026-01-03', source: 'g' }, { kind: 'out', amount: 20, day: '2026-01-01', monthly: true, source: '' }],
    deals: [{ stage: 'paid', amount: 500, paidOn: '2026-01-09' }, { stage: 'paid', amount: 7 }, { stage: 'talks', amount: 9 }] };
  const m = moneyBetween(d, '2026-01-01', '2026-01-31');
  assert.deepEqual([m.in, m.out, m.profit, m.sources.g], [500.3, 20, 480.3, .3]);
  assert.equal(moneyBetween(d, '0000', '2026-02-28').in, 507.3);
});
test('a deal can change one thing at a time, and keeps the day it was paid', () => {
  const deal = (x, old) => cleanItem('deals', { id: '1', ...x }, old), a = deal({ brand: 'A', amount: '500', stage: 'talks', due: '2027-01-31' });
  assert.deepEqual(a, { id: '1', brand: 'A', contact: '', channel: '', amount: 500, stage: 'talks', due: '2027-01-31' });
  const paid = deal({ stage: 'paid' }, a);
  assert.deepEqual([paid.brand, paid.due, paid.paidOn], ['A', '2027-01-31', today()]);
  const before = { ...paid, paidOn: '2026-01-09' };
  assert.deepEqual([deal({ due: '', paidOn: '2020-01-01' }, before).paidOn, deal({ due: '' }, before).due, deal({ stage: 'talks' }, before).paidOn], ['2026-01-09', undefined, undefined]);
  for (const bad of [{ brand: ' ' }, { amount: -5 }, { amount: 'x' }, { stage: 'x' }]) assert.throws(() => deal(bad, a));
});
test('goals are reached once, and monthly ones again next month', () => {
  const d = { ...empty(), channels: [{ id: 'c', history: [{ day: today(), followers: 100, views: 5 }] }], goals: [{ id: 'a', metric: 'followers', target: 100 }, { id: 'b', metric: 'income', target: 1, reached: '2020-01-01' }] };
  assert.deepEqual(reachedGoals(d, overview(d).values).map((g) => g.id), ['a']);
  assert.deepEqual(reachedGoals(d, overview(d).values), []);
  assert.equal(d.goals[1].reached, undefined);
});
test('history keeps one row a day and changes keep it', () => {
  const a = cleanItem('channels', { id: '1', platform: 'tiktok', handle: '@me', views: 10 });
  const b = cleanItem('channels', { ...a, views: '25', followers: '' }, a);
  assert.deepEqual(b.history, [{ day: today(), views: 25, followers: 0 }]);
  assert.equal(record({ history: [{ day: '2020-01-01', views: 1 }] }, { views: 2 }).history.length, 2);
});
test('links and handles', () => {
  for (const x of ['920587237', 'https://www.roblox.com/games/920587237/Adopt-Me', 'roblox.com/de/games/920587237']) assert.equal(robloxPlace(x), '920587237');
  assert.throws(() => robloxPlace('hello'));
  assert.deepEqual(youtubeFilter('https://www.youtube.com/@mkbhd/videos'), ['forHandle', '@mkbhd']);
  assert.deepEqual(youtubeFilter('UCBJycsmduvYEL83R_U4JriQ'), ['id', 'UCBJycsmduvYEL83R_U4JriQ']);
  assert.throws(() => cleanItem('projects', { id: '1', name: 'x', url: 'http://' }));
  assert.equal(cleanItem('projects', { id: '1', name: 'x', url: 'mysite.com' }).url, 'https://mysite.com');
  assert.throws(() => cleanItem('projects', { id: '1', name: 'x', url: 'javascript:alert(1)' }));
});
test('games: links, typed numbers and live numbers stay apart', () => {
  const at = (platform, place) => cleanItem('games', { id: '1', platform, place }).place;
  assert.equal(at('fortnite', 'https://www.fortnite.com/@me/1234-5678-9012?lang=en'), '1234-5678-9012');
  assert.equal(at('vrchat', 'https://vrchat.com/home/world/wrld_4432ea9b-729c-46e3-8eaf-846aa0a37fdd/info'), 'wrld_4432ea9b-729c-46e3-8eaf-846aa0a37fdd');
  assert.equal(at('gmod', 'https://steamcommunity.com/sharedfiles/filedetails/?l=german&id=104691717'), '104691717');
  for (const p of ['fortnite', 'vrchat', 'gmod', 'sandbox', 'constructor']) assert.throws(() => at(p, 'hello'));
  const world = { ...cleanItem('games', { id: '1', platform: 'vrchat', place: 'wrld_4432ea9b-729c-46e3-8eaf-846aa0a37fdd' }), history: [{ day: today(), playing: 0, visits: 90 }] };
  assert.deepEqual(cleanItem('games', { ...world, playing: '7', visits: '1' }, world).history, [{ day: today(), playing: 7, visits: 90 }]);
  assert.deepEqual(cleanItem('games', { id: '2', platform: 'hytale', name: 'Mine' }).history, [{ day: today(), playing: 0, visits: 0 }]);
});
test('live game numbers from each source', async (t) => {
  const now = Date.now(), ago = (m) => new Date(now - m * 60_000).toISOString();
  assert.deepEqual(fortniteSums({ plays: { '2026-01-01': 5, '2026-01-02': 1 } }, [{ value: 40, timestamp: ago(20) }, { value: null, timestamp: ago(10) }, { value: 9, timestamp: ago(200) }], [{ value: 3, timestamp: '2026-01-02T00:00:00.000Z' }, { value: null, timestamp: '2026-01-03T00:00:00.000Z' }], now),
    { plays: { '2026-01-01': 5, '2026-01-02': 3 }, playing: 40, visits: 8 });
  const answers = { 'peak-ccu': { intervals: [{ value: 12, timestamp: ago(5) }] }, plays: { intervals: [{ value: 30, timestamp: ago(5) }] }, '1234-5678-9012': { title: 'My island' }, 'wrld_4432ea9b-729c-46e3-8eaf-846aa0a37fdd': { name: 'My world', occupants: 0, visits: 70 }, v1: { response: { publishedfiledetails: [{ result: 1, title: 'My map', subscriptions: 8 }] } } };
  let calls = 0;
  t.mock.method(globalThis, 'fetch', async (url) => { calls++; return Response.json(answers[url.split('/').filter(Boolean).at(-1)]); });
  const game = (id, platform, place) => cleanItem('games', { id, platform, place }), problems = new Map();
  const d = { ...empty(), games: [game('f', 'fortnite', '1234-5678-9012'), game('v', 'vrchat', 'wrld_4432ea9b-729c-46e3-8eaf-846aa0a37fdd'), game('g', 'gmod', '5')] };
  d.games[1].history = [{ day: '2026-01-01', playing: 6, visits: 60 }];
  await pull(d, '', problems);
  assert.deepEqual([...problems], []);
  assert.deepEqual(d.games.map((g) => [g.name, g.history.at(-1).playing, g.history.at(-1).visits]), [['My island', 12, 30], ['My world', 6, 70], ['My map', 0, 8]]);
  calls = 0;
  await pull(d, '', problems);
  assert.equal(calls, 4); // VRChat waits about an hour
  answers.v1 = {};
  await pull(d, '', problems);
  assert.match(problems.get('g'), /Steam does not show/);
});
test('settings keep only sensible values', () => {
  assert.deepEqual(cleanSettings({}, DEFAULTS), DEFAULTS);
  assert.equal(cleanSettings({ background: 'poussin' }, DEFAULTS).background, 'dusk');
  const s = cleanSettings({ blur: 999, background: '../../etc', hidden: ['games', 'nope'], voice: { rate: 1.5, input: { text: ' ' }, from: '99:00' }, evil: 1 }, DEFAULTS);
  assert.deepEqual([s.blur, s.background, s.hidden, s.voice.rate, s.voice.input.text, s.voice.from, s.evil], [60, 'dusk', ['games'], 1.5, DEFAULTS.voice.input.text, '22:00', undefined]);
});
test('projects: old ones keep working, and a save changes only what it sends', () => {
  const old = { id: '1', name: 'Site', folder: '/w', url: '', status: 'building', todos: [{ text: 'a', done: true }] };
  const noted = cleanItem('projects', { id: '1', notes: 'Hi\n' }, old);
  assert.deepEqual([noted.name, noted.folder, noted.todos, noted.notes, noted.start], ['Site', '/w', old.todos, 'Hi\n', '']);
  const day = cleanItem('projects', { id: '2', name: 'New' }).start;
  assert.match(day, /^\d{4}-\d\d-\d\d$/);
  const live = cleanItem('projects', { id: '1', status: 'live' }, noted);
  assert.equal(live.launched, day);
  assert.equal(cleanItem('projects', { id: '1', status: 'live' }, { ...live, launched: '2026-01-02' }).launched, '2026-01-02');
  assert.equal(cleanItem('projects', { id: '1', status: 'building' }, live).launched, '');
  const odd = cleanItem('projects', { id: '1', color: 'red;}', cover: '../x.jpg', links: [{ name: 'A', url: 'a.test' }, { name: 'none' }], linked: ['g', 'g'] }, old);
  assert.deepEqual([odd.color, odd.cover, odd.links, odd.linked], ['', '', [{ name: 'A', url: 'https://a.test' }], ['g']]);
  assert.throws(() => cleanItem('projects', { id: '1', links: [{ url: 'javascript:alert(1)' }] }, old));
  assert.throws(() => cleanItem('projects', { id: '1', due: '2026-02-31' }, old), /date/);
});
test('a tab can be renamed and gets its normal name back', () => {
  const s = cleanSettings({ names: { games: '  My games ', nope: 'x', money: 5 } }, DEFAULTS);
  assert.deepEqual(s.names, { games: 'My games' });
  assert.deepEqual(cleanSettings({ names: { games: ' ' } }, s).names, {});
});
test('Claude and Codex: finished or needs you', () => {
  assert.equal(asks('Done.\n\nShould I also **deploy it?**'), true);
  assert.equal(asks('Is it? Yes. Done.'), false);
  const stop = { hook_event_name: 'Stop', last_assistant_message: 'All done.' };
  assert.deepEqual([stop, { ...stop, last_assistant_message: 'Which one?' }, { ...stop, background_tasks: [{}] }, { hook_event_name: 'Notification', notification_type: 'permission_prompt' }, { hook_event_name: 'Notification', notification_type: 'idle_prompt' }].map(claudeEvent), ['finished', 'input', null, 'input', null]);
  const text = 'x\x1b]9;4;1;50\x07y\x1b]9;Approval requested: rm\x07z\x1b]9;All good.\x1b\\';
  for (let cut = 0; cut <= text.length; cut++) {
    const a = codexEvents('', text.slice(0, cut)), b = codexEvents(a.rest, text.slice(cut));
    assert.deepEqual([...a.events, ...b.events], ['input', 'finished'], `cut at ${cut}`);
  }
});
