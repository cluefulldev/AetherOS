import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { deflateRawSync } from 'node:zlib';
import { readSkill, skills, skillsIn, slug, writeSkill } from '../lib/skills.js';
import { readZip } from '../lib/zip.js';

// A small ZIP writer, only for these tests.
function zip(files, note = '') {
  const parts = [], list = [];
  let at = 0;
  for (const [name, text, mode = 0o644, method = 8] of files) {
    const n = Buffer.from(name), raw = Buffer.from(text), d = method ? deflateRawSync(raw) : raw, local = Buffer.alloc(30), c = Buffer.alloc(46);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(method, 8); local.writeUInt32LE(d.length, 18); local.writeUInt32LE(raw.length, 22); local.writeUInt16LE(n.length, 26);
    c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(method, 10); c.writeUInt32LE(d.length, 20); c.writeUInt32LE(raw.length, 24); c.writeUInt16LE(n.length, 28); c.writeUInt32LE((0o100000 | mode) * 65536, 38); c.writeUInt32LE(at, 42);
    parts.push(local, n, d); list.push(c, n); at += 30 + n.length + d.length;
  }
  const dir = Buffer.concat(list), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 10); end.writeUInt32LE(dir.length, 12); end.writeUInt32LE(at, 16); end.writeUInt16LE(note.length, 20);
  return Buffer.concat([...parts, dir, end, Buffer.from(note)]);
}
const md = (name, more = '') => `---\nname: ${name}\ndescription: Does ${name}\n---\nDo it.${more}\n`;
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'skills-test-'));
const put = (file, text) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, text); };
function start(home = tmp(), get) {
  const state = {}, k = skills({ data: path.join(home, 'data'), root: path.join(import.meta.dirname, '..'), home, claude: path.join(home, '.claude'), codex: path.join(home, '.codex'), state, save() {}, get });
  return { home, state, k, post: (route, x) => k.routes[`POST /api/${route}`](x), get: (route, x) => k.routes[`GET /api/${route}`](null, new URLSearchParams(x)) };
}

test('the head of a skill is read in every usual form, and unknown lines survive a change', () => {
  const s = readSkill('---\r\nname: my-pdf\r\nlicense: MIT\r\ndescription: >-\r\n  Reads PDFs.\r\n  Use: often\r\nallowed-tools: Read\r\n---\r\nBody\r\n---\r\nmore');
  assert.deepEqual([s.name, s.title, s.description, s.body], ['my-pdf', 'My pdf', 'Reads PDFs. Use: often', 'Body\r\n---\r\nmore']);
  assert.equal(readSkill("---\nname: 'a'\ndescription: 'it''s'\n---\n").description, "it's");
  const again = writeSkill({ head: s.head, title: 'My PDF: "best"', description: 'New: "x"\nline', body: 'B' }), r = readSkill(again);
  assert.deepEqual([r.name, r.description, r.body], ['my-pdf', 'New: "x"\nline', 'B']);
  assert.match(again, /license: MIT[\s\S]*allowed-tools: Read[\s\S]*metadata:\n {2}title: /);
  assert.equal(readSkill('no head'), null);
  assert.equal(slug('  Où est—SEO?! '), 'ou-est-seo');
});
test('zip files: normal ones open, dangerous and broken ones do not', () => {
  const z = readZip(zip([['a/SKILL.md', md('a')], ['a/run.sh', 'echo', 0o755], ['b/x.txt', 'hi', 0o644, 0], ['c', 'x', 0o120777 & 0o777]], 'note'));
  assert.equal(z.note, 'note');
  assert.deepEqual(z.files.map((f) => [f.path, f.run]), [['a/SKILL.md', false], ['a/run.sh', true], ['b/x.txt', false], ['c', true]]);
  assert.equal(z.files[2].data().toString(), 'hi');
  assert.equal(z.files[0].data().toString(), md('a'));
  for (const bad of ['../x', '/x', 'a/../../x', 'a\\b', 'C:x']) assert.throws(() => readZip(zip([[bad, 'x']])), /not allowed/);
  assert.throws(() => readZip(Buffer.from('nope')), /not a ZIP/);
  const cut = zip([['a', 'x'.repeat(500)]]);
  cut.writeUInt32LE(5, cut.length - 22 - 47 + 24); // says it is smaller than it is
  assert.throws(() => readZip(cut).files[0].data(), /damaged/);
  assert.equal(skillsIn(z.files)[0].files.length, 2);
});
test('old agents become skills, and the old files stay', () => {
  const home = tmp();
  put(path.join(home, 'data/agents/Tech/My Helper.md'), '---\nname: My Helper\ndescription: helps\n---\nHelp me.');
  const { k } = start(home), [s] = k.all();
  assert.deepEqual([s.title, s.group, s.body, s.name], ['My Helper', 'Tech', 'Help me.', 'my-helper']);
  assert.ok(fs.existsSync(path.join(home, 'data/agents/Tech/My Helper.md')));
  assert.ok(start().k.all().length > 10); // a new person gets the ready-made ones
});
test('make, change, share, and delete a skill', () => {
  const { home, k, post, get } = start(), claude = path.join(home, '.claude/skills'), codex = path.join(home, '.agents/skills');
  const { id } = post('skill/save', { title: 'PDF Reader', description: 'Reads', body: 'Read it.', group: '../Docs' });
  assert.equal(id.split(path.sep).join('/'), 'aether:Docs/pdf-reader');
  post('skill/share', { id, to: 'claude', on: true });
  post('skill/share', { id, to: 'codex', on: true });
  assert.equal(readSkill(fs.readFileSync(path.join(claude, 'pdf-reader/SKILL.md'), 'utf8')).title, 'PDF Reader');
  assert.deepEqual(k.one(id).in, { claude: 'link', codex: 'link' });
  assert.equal(k.all().filter((s) => s.title === 'PDF Reader').length, 1);
  const next = post('skill/save', { id, title: 'PDF Reader', description: 'Reads more', body: 'Read all.', group: 'Office' }).id; // moved, and still shared
  assert.match(fs.readFileSync(path.join(claude, 'pdf-reader/SKILL.md'), 'utf8'), /Read all/);
  post('skill/share', { id: next, to: 'claude', on: false });
  assert.ok(!fs.existsSync(path.join(claude, 'pdf-reader')));
  assert.equal(get('skill', { id: next }).links, 1);
  const { moved } = post('skill/remove', { id: next });
  assert.ok(fs.existsSync(path.join(moved, 'SKILL.md')));
  assert.equal(fs.lstatSync(path.join(codex, 'pdf-reader'), { throwIfNoEntry: false }), undefined);
  assert.throws(() => k.one(next), /no longer/);
  assert.throws(() => post('skill/save', { title: 'x', description: '', body: 'y' }), /When to use it/);
});
test('the skills of Claude, Codex and other folders', () => {
  const home = tmp(), out = tmp();
  put(path.join(home, '.claude/skills/mine/SKILL.md'), md('mine'));
  put(path.join(home, '.claude/agents/team/rev.md'), md('rev'));
  put(path.join(home, '.codex/skills/.system/hidden/SKILL.md'), md('hidden'));
  put(path.join(home, '.codex/skills/cod/SKILL.md'), md('cod'));
  put(path.join(out, 'far/SKILL.md'), md('far'));
  put(path.join(home, 'work/a/deep/SKILL.md'), md('deep'));
  fs.symlinkSync(path.join(out, 'far'), path.join(home, '.claude/skills/far'), 'junction');
  fs.symlinkSync(path.join(home, 'work'), path.join(home, 'work/loop'), 'junction');
  const { k, post, get, state } = start(home), names = () => k.all().filter((s) => s.place !== 'aether').map((s) => s.name).sort();
  assert.deepEqual(names(), ['cod', 'far', 'mine', 'rev']);
  post('skill/place', { folder: '~/work' });
  assert.deepEqual(names(), ['cod', 'deep', 'far', 'mine', 'rev']);
  assert.throws(() => post('skill/place', { folder: home }), /smaller/);
  const find = (n) => k.all().find((s) => s.name === n);
  assert.throws(() => post('skill/share', { id: find('mine').id, to: 'claude', on: false }), /original/);
  assert.throws(() => post('skill/share', { id: find('rev').id, to: 'codex', on: true }), /Claude only/);
  assert.equal(post('skill/remove', { id: find('far').id }).kept, true); // only the link goes
  assert.ok(fs.existsSync(path.join(out, 'far/SKILL.md')));
  put(path.join(home, '.agents/skills/deep/SKILL.md'), md('other'));
  assert.throws(() => post('skill/share', { id: find('deep').id, to: 'codex', on: true }), /already has another/);
  post('skill/place', { id: 'claude', on: false });
  assert.ok(!names().includes('mine'));
  assert.deepEqual(state.off, ['claude']);
  assert.equal(get('skill/places').places.find((p) => p.id === 'claude').count, 1);
});
test('marketplaces show what is inside, then install exactly that', async () => {
  const sha = 'a'.repeat(40), asked = [];
  let file = zip([['skills-HEAD/skills/pdf/SKILL.md', md('pdf')], ['skills-HEAD/skills/pdf/scripts/go.py', 'print(1)'], ['skills-HEAD/README.md', 'x']], sha);
  const { home, state, post, get } = start(tmp(), async (url) => { asked.push(url); return url.includes('gone') ? new Response('', { status: 404 }) : new Response(file); });
  const list = await get('market', { repo: 'https://github.com/some-one/skills/tree/main/skills' });
  assert.deepEqual(list.skills.map((s) => [s.dir, s.files, s.scripts]), [['skills/pdf', 2, 1]]);
  assert.deepEqual(asked, ['https://codeload.github.com/some-one/skills/zip/HEAD']);
  const seen = await get('market/skill', { repo: list.repo, dir: 'skills/pdf' });
  assert.deepEqual(seen.files.map((f) => f.path), ['SKILL.md', 'scripts/go.py']);
  await assert.rejects(post('market/add', { repo: list.repo, dir: 'skills/pdf', sha: 'b' }), /changed/);
  await post('market/add', { repo: list.repo, dir: 'skills/pdf', sha });
  assert.equal(fs.readFileSync(path.join(home, 'data/skills/Marketplace/pdf/scripts/go.py'), 'utf8'), 'print(1)');
  assert.deepEqual(await post('market', { add: 'https://skills.sh/some-one/more/pdf' }), [...state.markets]);
  assert.ok(state.markets.includes('some-one/more'));
  await assert.rejects(get('market', { repo: 'gone/gone' }), /no public repository/);
  for (const bad of ['skills.sh', 'https://evil.com/a/b', '../..', 'a']) await assert.rejects(async () => get('market', { repo: bad }), /GitHub address/, bad);
});
test('uploads: a zip from claude.ai and a single file', () => {
  const { home, k } = start();
  assert.equal(k.upload('brand.zip', zip([['brand/skill.md', md('brand')], ['brand/a/logo.txt', 'x'], ['__MACOSX/brand/._skill.md', 'x']]), 'Mine').added.length, 1);
  assert.ok(fs.existsSync(path.join(home, 'data/skills/Mine/brand/a/logo.txt')) && fs.existsSync(path.join(home, 'data/skills/Mine/brand/SKILL.md')));
  k.upload('one.md', Buffer.from(md('one')), '');
  assert.throws(() => k.upload('one.md', Buffer.from('just text'), ''), /no name and description/);
  assert.throws(() => k.upload('x.zip', zip([['a.txt', 'x']]), ''), /no skill/);
  assert.ok(!fs.readdirSync(path.join(home, 'data/skills/General')).some((f) => f.endsWith('.new')));
});
