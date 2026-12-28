import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { memory } from '../lib/memory.js';

function start(more = {}) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'memory-test-')), state = {}, obsidian = path.join(home, 'obsidian.json');
  const m = memory({ data: path.join(home, 'data'), home, obsidian, state, save() {}, installed: () => false, graphify: async () => {}, ...more });
  const post = (route, x) => m.routes[`POST /api/memory/${route}`](x), get = () => m.routes['GET /api/memory']();
  const add = (title, group, text) => post('save', { title, group, text }).id, vault = (name) => { const v = path.join(home, name); fs.mkdirSync(path.join(v, '.obsidian'), { recursive: true }); return v; };
  return { home, state, obsidian, m, post, get, add, vault, own: path.join(home, 'data/memory') };
}

test('notes are plain files that can be added, changed, renamed and deleted', () => {
  const { own, post, get, add } = start();
  const alex = add('Alex', 'People', 'Edits the videos.'), tone = add('../../Tone: "short"', '../Preferences', 'Friendly. Ask [[Alex]] or [[People/alex|them]], not [[Alexa]].');
  assert.deepEqual([alex, tone], ['People/Alex.md', 'Preferences/Tone short.md']);
  assert.equal(fs.readFileSync(path.join(own, alex), 'utf8'), 'Edits the videos.\n');
  assert.throws(() => add('Alex', 'People', 'Again'), /already a note/);
  assert.throws(() => add('...', 'People', 'x'), /title/);
  const now = get().notes.find((n) => n.id === alex);
  assert.throws(() => post('save', { ...now, seen: now.at - 1, text: 'x' }), /changed while/);
  assert.equal(post('save', { ...now, seen: now.at, title: 'Alex $& B', group: 'Team/Video' }).id, 'Team/Video/Alex $& B.md');
  assert.ok(!fs.existsSync(path.join(own, 'People')));
  assert.equal(get().notes.find((n) => n.id === tone).text, 'Friendly. Ask [[Alex $& B]] or [[Alex $& B|them]], not [[Alexa]].\n');
  assert.throws(() => post('remove', { id: '../data.json' }), /no longer exists/);
  post('remove', { id: tone });
  assert.deepEqual(get().notes.map((n) => n.id), ['Team/Video/Alex $& B.md']);
});

test('the AI hears about the notes only while memory is on, and never more than fits', () => {
  const { own, m, post, add } = start();
  add('Alex', 'People', '---\nkind: person\n---\nEdits   the\nvideos.');
  add('Tone', 'Preferences', 'Short.');
  assert.equal(m.brief(), null);
  post('set', { on: true });
  const { dir, text } = m.brief();
  assert.equal(dir, own);
  assert.match(text, /- Preferences\/Tone\.md: Short\.\n- People\/Alex\.md: Edits the videos\.$/);
  for (let i = 0; i < 60; i++) add(`Note ${i}`, 'Projects', 'x'.repeat(900));
  assert.ok(m.brief().text.length < 7500);
  assert.match(m.brief().text, /more notes in the folder/);
});

test('switching Obsidian on and off moves the notes and loses none', () => {
  const { home, own, obsidian, state, m, post, get, add, vault } = start(), v = vault('Notes');
  fs.writeFileSync(path.join(v, 'Diary.md'), 'private');
  fs.mkdirSync(path.join(v, 'Aether Memory/People'), { recursive: true });
  fs.writeFileSync(path.join(v, 'Aether Memory/People/Alex.md'), 'Older note\n');
  fs.writeFileSync(obsidian, JSON.stringify({ vaults: { a: { path: v }, b: { path: path.join(home, 'gone') } } }));
  add('Alex', 'People', 'Newer note');
  assert.deepEqual(get().vaults, [v]);
  assert.throws(() => post('set', { vault: home }), /no Obsidian vault/);
  post('set', { on: true, vault: '~/Notes' });
  assert.deepEqual(get().notes.map((n) => [n.id, n.text]).sort(), [['People/Alex 2.md', 'Newer note\n'], ['People/Alex.md', 'Older note\n']]);
  assert.ok(!fs.existsSync(path.join(own, 'People')) && m.known() && !m.brief().text.includes('private'));
  // A vault on a disk that is not connected is not replaced by an empty one.
  fs.renameSync(v, `${v}-away`);
  assert.ok(get().problem && m.brief() === null);
  assert.throws(() => add('New', 'People', 'x'), /not there/);
  assert.ok(!fs.existsSync(v));
  fs.renameSync(`${v}-away`, v);
  post('set', { vault: '' });
  assert.equal(get().notes.length, 2);
  assert.equal(fs.readFileSync(path.join(v, 'Diary.md'), 'utf8'), 'private');
  post('set', { make: true });
  assert.equal(state.vault, path.join(home, 'Aether Vault'));
  assert.equal(get().notes.length, 2);
  assert.ok(fs.existsSync(path.join(home, 'Aether Vault/.obsidian')));
});

test('the map comes from Graphify and forgets what is deleted', async () => {
  let out, fail = false;
  const s = start({ installed: () => true, graphify: async (args, { GRAPHIFY_OUT }) => {
    if (fail) throw Object.assign(new Error('x'), { stderr: 'first\nbroken\n' });
    out = GRAPHIFY_OUT;
    fs.mkdirSync(out, { recursive: true });
    fs.writeFileSync(path.join(out, 'graph.json'), JSON.stringify({ nodes: [{ id: 'a', source_file: 'People\\Alex.md' }, { id: 'h', source_file: 'People/Alex.md' }, { id: 'b', source_file: 'Projects/Video.md' }], links: [{ source: 'a', target: 'h' }, { source: 'b', target: 'a' }, { source: 'a', target: 'b' }, { source: 'a', target: 'nowhere' }] }));
  } }), settle = () => new Promise((r) => setTimeout(r, 20));
  const id = s.add('Alex', 'People', 'See [[Video]].');
  s.add('Video', 'Projects', 'Due in March.');
  assert.equal(out, undefined); // off
  s.post('set', { graph: true });
  await settle();
  assert.deepEqual(s.get().graph.links, [['People/Alex.md', 'Projects/Video.md']]);
  s.post('remove', { id });
  assert.ok(!fs.existsSync(out));
  fail = true;
  s.get();
  await settle();
  assert.match(s.get().graph.problem, /broken/);
  s.post('set', { graph: false });
  assert.deepEqual([s.get().graph.problem, s.get().graph.links], ['', []]);
});
