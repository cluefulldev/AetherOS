import test from 'node:test';
import assert from 'node:assert/strict';
import { OWN, byDay, ownData } from '../lib/own.js';
import { cleanTab } from '../lib/tabs.js';
import { overview } from '../lib/track.js';

test('days add up, and a day without news keeps the last number', () => {
  const items = [{ history: [{ day: '2026-01-01', views: 5 }, { day: '2026-01-03', views: 9 }] }, { history: [{ day: '2026-01-02', views: 1 }] }, {}];
  assert.deepEqual(byDay(items, ['views']), [{ day: '2026-01-01', views: 5 }, { day: '2026-01-02', views: 6 }, { day: '2026-01-03', views: 10 }]);
});
test('every source gives exactly the fields it promises', async () => {
  const history = [{ day: '2026-01-01', views: 5, followers: 2, playing: 3, visits: 4 }];
  const data = { deals: [{ id: 'd', brand: 'B', stage: 'talks', amount: 5, contact: '' }], money: [], channels: [{ id: 'c', handle: '@a', platform: 'x', history }], games: [{ id: 'g', name: 'G', platform: 'other', history }], projects: [{ id: 'p', name: 'P', status: 'live', todos: [{ text: 'x', done: false }] }], ideas: [{ text: 'i', day: '2026-01-01' }], goals: [{ metric: 'views', target: 10 }] };
  const t = { ...data, ...overview(data) }, usage = async () => ({ days: [{ day: '2026-01-01', Claude: { cost: 1, tokens: 2 }, Codex: { cost: 0, tokens: 0 } }] });
  for (const [name, { rows, fields }] of Object.entries(OWN)) {
    const x = await ownData(name, { t, deals: data.deals, log: [{ who: 'A', status: '', day: '', follow: '', channel: '' }], sessions: [{ title: 's', kind: 'shell', status: 'Idle' }], usage, events: async () => [{ title: 'Call', when: 'Today', place: '' }] });
    assert.equal(Array.isArray(x), !!rows, name);
    for (const k of Object.keys(fields)) assert.notEqual((rows ? x[0] : x)[k], undefined, `${name}.${k}`);
  }
});
test('widgets: places are checked, and own numbers never leave', () => {
  const tab = (more) => cleanTab({ name: 'T', actions: { mine: { own: 'totals' } }, blocks: [{ type: 'number', show: 'mine.views', label: 'V', at: { x: 0, y: 0, w: 3, h: 2, z: 1 } }], ...more }, 4747);
  assert.deepEqual(tab().blocks[0].at, { x: 0, y: 0, w: 3, h: 2 });
  assert.equal(tab({ blocks: [] }).blocks.length, 0);
  for (const at of [{ x: 10, y: 0, w: 3, h: 2 }, { x: 0, y: -1, w: 3, h: 2 }, { x: 0, y: 0, w: 3 }]) assert.throws(() => tab({ blocks: [{ type: 'clock', at }] }), /whole cells/);
  assert.throws(() => tab({ blocks: [{ type: 'link', label: 'x', url: 'javascript:alert(1)' }] }), /https/);
  assert.throws(() => tab({ actions: { mine: { own: 'keys' } } }), /must be one of/);
  const apis = { a: { name: 'A', base: 'https://a.test' } };
  assert.throws(() => tab({ apis, actions: { mine: { own: 'totals' }, out: { api: 'a', path: '/x', query: { v: '{{mine.profit}}' } } } }), /stay on this computer/);
  assert.throws(() => tab({ apis, actions: { mine: { own: 'totals' }, two: { ask: '{{one}}' }, one: { ask: '{{mine}}' }, out: { api: 'a', method: 'POST', path: '/x', body: { v: '{{two}}' } } } }), /stay on this computer/);
  // The address of a picture can carry them as well. An AI step that never saw them may show one.
  const actions = { mine: { own: 'totals' }, two: { ask: '{{mine}}' }, free: { ask: 'a cat' } }, show = (b) => tab({ actions, blocks: [{ type: 'panel', blocks: [b] }] });
  for (const b of [{ type: 'image', show: 'two' }, { type: 'video', show: 'two.url' }, { type: 'audio', show: 'two' }, { type: 'list', show: 'two', title: 't', image: 'i' }]) assert.throws(() => show(b), /stay on this computer/);
  for (const b of [{ type: 'image', show: 'free' }, { type: 'list', show: 'two', title: 't' }, { type: 'list', show: 'mine', title: 't', image: 'i' }]) assert.ok(show(b));
});
