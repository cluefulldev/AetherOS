// Skills: folders with a SKILL.md that tell Claude and Codex how to do one job. Aether keeps its own in one folder,
// shows the ones of Claude, Codex and any other folder, and can share one skill with both by linking to it.
import fs from 'node:fs';
import path from 'node:path';
import { Bad, need } from './track.js';
import { readZip } from './zip.js';

const FILES = 500, BYTES = 3e7;
const LIMIT = 'A skill can have up to 500 files and 30 MB.';
const HEAD = /^\ufeff?---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n([\s\S]*))?$/;
const SKIP = new Set(['.git', 'node_modules', '.system']);
export const MARKETS = ['anthropics/skills', 'openai/skills', 'vercel-labs/agent-skills'];

// ---------- the text of a skill ----------
// The few lines of a SKILL.md that Aether needs. Everything else in its head stays as it is.
function lines(head, key) {
  const all = head.split(/\r?\n/), i = all.findIndex((l) => l.startsWith(`${key}:`));
  if (i < 0) return { all, i: all.length, n: 0 };
  let n = 1;
  while (i + n < all.length && (/^\s+\S/.test(all[i + n]) || (!all[i + n].trim() && /^\s+\S/.test(all[i + n + 1] ?? '')))) n++;
  return { all, i, n };
}
function field(head, key) {
  const { all, i, n } = lines(head, key);
  if (!n) return '';
  const first = all[i].slice(key.length + 1).trim(), more = all.slice(i + 1, i + n).map((l) => l.trim());
  if (/^[|>][-+\d]*$/.test(first)) return more.join(first[0] === '|' ? '\n' : ' ').trim();
  const text = [first, ...more].join(' ').trim();
  if (/^".*"$/.test(text)) try { return JSON.parse(text); } catch { return text.slice(1, -1); }
  return /^'.*'$/.test(text) ? text.slice(1, -1).replaceAll("''", "'") : text;
}
const setField = (head, key, text) => { const { all, i, n } = lines(head, key); all.splice(i, n, `${key}: ${JSON.stringify(text)}`); return all.join('\n'); };
function setTitle(head, title) {
  const line = `  title: ${JSON.stringify(title)}`, { all, i, n } = lines(head, 'metadata');
  if (!n) return `${head}\nmetadata:\n${line}`;
  const at = all.findIndex((l, k) => k > i && k < i + n && /^\s+title:/.test(l));
  if (at < 0) all.splice(i + 1, 0, line); else all[at] = line;
  return all.join('\n');
}
export function readSkill(text, fallback = '') {
  const [, head, body = ''] = text.match(HEAD) ?? [];
  if (head === undefined) return null;
  const name = field(head, 'name') || fallback, own = head.match(/^metadata:[\s\S]*?\n\s+title:\s*(.+)$/m)?.[1].trim().replace(/^["']|["']$/g, '');
  const plain = /^[a-z0-9-]+$/.test(name) ? name.replaceAll('-', ' ').replace(/^./, (c) => c.toUpperCase()) : name;
  return { name, title: own || plain, description: field(head, 'description'), body: body.trim(), head };
}
export function writeSkill({ head = '', name, title, description, body }) {
  if (name) head = head ? setField(head, 'name', name) : `name: ${name}`;
  head = setField(head, 'description', description);
  if (title) head = setTitle(head, title);
  return `---\n${head}\n---\n${body.trim()}\n`;
}
export const slug = (name) => name.normalize('NFKD').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60).replace(/-+$/, '') || 'skill';
// Finds the skills in a list of files. Each one gets every file below its own folder.
export function skillsIn(files) {
  const found = files.filter((f) => /(^|\/)skill\.md$/i.test(f.path)).map((f) => ({ dir: f.path.slice(0, -8), main: f }));
  return found.map(({ dir, main }) => ({
    dir: dir.replace(/\/$/, ''), main,
    files: files.filter((f) => f.path.startsWith(dir) && !found.some((o) => o.dir.length > dir.length && f.path.startsWith(o.dir))).map((f) => ({ ...f, path: f === main ? 'SKILL.md' : f.path.slice(dir.length) })),
  }));
}

// ---------- the skills on this computer ----------
// home: the person's folder. claude and codex: the folders of those two. state: { off, folders, markets } from the saved data. get: fetch.
export function skills({ data, root, home, claude, codex, state, save, get = fetch }) {
  const OWN = path.join(data, 'skills'), GONE = path.join(data, 'deleted-skills');
  const real = (p) => { try { return fs.realpathSync(p); } catch { return null; } };
  const isDir = (p) => { try { return fs.statSync(p).isDirectory(); } catch { return false; } };
  state.off ??= []; state.folders ??= []; state.markets ??= [...MARKETS];

  // In early copies these were called agents, one file each. They become skills once; the old folder stays as it was.
  if (!fs.existsSync(OWN)) {
    const old = path.join(data, 'agents'), next = `${OWN}.new`;
    fs.rmSync(next, { recursive: true, force: true });
    fs.mkdirSync(next, { recursive: true });
    if (!isDir(old)) fs.cpSync(path.join(root, 'skills'), next, { recursive: true });
    else for (const f of fs.readdirSync(old, { recursive: true }).filter((f) => f.endsWith('.md'))) {
      const s = readSkill(fs.readFileSync(path.join(old, f), 'utf8'), path.basename(f, '.md')), group = path.dirname(f) === '.' ? 'General' : f.split(path.sep)[0];
      if (!s) continue;
      const dir = free(path.join(next, group), slug(s.name));
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, 'SKILL.md'), writeSkill({ head: s.head, name: path.basename(dir), title: s.title, description: s.description || s.title, body: s.body }));
    }
    fs.renameSync(next, OWN);
  }
  function free(dir, name) { let to = path.join(dir, name); for (let i = 2; fs.existsSync(to); i++) to = path.join(dir, `${name}-${i}`); return to; }

  const SHARE = { claude: path.join(claude, 'skills'), codex: path.join(home, '.agents', 'skills') };
  const places = () => [
    { id: 'aether', name: 'Aether OS', dirs: [OWN], fixed: true },
    ...state.folders.map((dir) => ({ id: `folder:${dir}`, name: path.basename(dir) || dir, dirs: [dir], added: true })),
    { id: 'claude', name: 'Claude', dirs: [SHARE.claude] },
    { id: 'claude-agents', name: 'Claude agents', dirs: [path.join(claude, 'agents')], loose: true },
    { id: 'codex', name: 'Codex', dirs: [SHARE.codex, path.join(codex, 'skills')] },
  ];
  // Looks a few folders deep. A link is followed once, so a loop of links cannot trap it.
  function walk(dir, loose) {
    const found = [];
    let left = 4000;
    const look = (at, deep) => {
      let list = [];
      try { list = fs.readdirSync(at, { withFileTypes: true }); } catch { return; }
      const main = !loose && list.find((x) => /^skill\.md$/i.test(x.name));
      if (main) { found.push({ at, file: path.join(at, main.name) }); return; }
      for (const x of list.sort((a, b) => a.name.localeCompare(b.name))) {
        const p = path.join(at, x.name);
        if (--left < 0 || found.length >= 1000) return;
        if (loose && x.isFile() && x.name.endsWith('.md')) found.push({ at: p, file: p });
        else if (x.isDirectory() && deep < 5 && !SKIP.has(x.name)) look(p, deep + 1);
        else if (x.isSymbolicLink() && !loose && isDir(p)) { const f = fs.readdirSync(p).find((n) => /^skill\.md$/i.test(n)); if (f) found.push({ at: p, file: path.join(p, f), link: true }); }
      }
    };
    look(dir, 0);
    return found;
  }
  let cache = null;
  function all() {
    if (cache && Date.now() < cache.until) return cache.list;
    const byFile = new Map(), list = [];
    for (const place of places()) for (const dir of place.dirs) for (const f of walk(dir, place.loose)) {
      const at = real(f.file), known = byFile.get(at), share = Object.keys(SHARE).find((k) => place.id === k);
      if (known) { if (share) known.in[share] = known.in[share] === 'home' ? 'home' : 'link'; continue; }
      if (!at || (state.off.includes(place.id) && !f.link)) continue;
      let s;
      try { s = readSkill(fs.readFileSync(f.file, 'utf8').slice(0, 1e6), path.basename(f.at, '.md')); } catch { continue; }
      if (!s) continue;
      const rel = path.relative(dir, f.at), top = rel.split(path.sep);
      const x = { id: `${place.id}:${rel}`, place: place.id, name: s.name, title: s.title.slice(0, 80), description: s.description, body: s.body, group: place.id === 'aether' ? top.length > 1 ? top[0] : 'General' : place.name, at: f.at, file: f.file, link: !!f.link, loose: !!place.loose, in: share ? { [share]: f.link ? 'link' : 'home' } : {} };
      byFile.set(at, x);
      if (!state.off.includes(place.id)) list.push(x);
    }
    // shortcut: files changed outside the app show up after five seconds, watch the folders if that feels slow
    cache = { until: Date.now() + 5000, list };
    return list;
  }
  const changed = () => { cache = null; return {}; };
  const one = (id) => { const s = all().find((x) => x.id === id); need(s, 'That skill no longer exists.'); return s; };
  const inside = (s) => s.loose ? [{ path: path.basename(s.file), size: fs.statSync(s.file).size }] : fs.readdirSync(s.at, { recursive: true, withFileTypes: true }).filter((x) => x.isFile()).slice(0, FILES).map((x) => { const p = path.join(x.parentPath ?? x.path, x.name); return { path: path.relative(s.at, p).split(path.sep).join('/'), size: fs.statSync(p).size }; }).sort((a, b) => a.path.localeCompare(b.path));
  const text = (v, max, what) => { need(typeof v === 'string' && v.trim(), `${what} is missing.`); need(v.length <= max, `${what} is too long.`); return v.trim(); };
  const groupName = (v) => { const g = String(v ?? '').trim().replace(/[\\/:*?"<>|\0-\x1f]/g, ' ').replace(/^\.+|\.+$/g, '').trim().slice(0, 40); return g || 'General'; };
  const unlink = (p) => { if (fs.lstatSync(p, { throwIfNoEntry: false })?.isSymbolicLink()) fs.unlinkSync(p); };
  const links = (s) => Object.entries(SHARE).flatMap(([k, dir]) => { try { return fs.readdirSync(dir).map((n) => path.join(dir, n)).filter((p) => fs.lstatSync(p).isSymbolicLink() && real(p) === real(s.at)).map((p) => [k, p]); } catch { return []; } });
  function share(at, to) {
    const p = path.join(SHARE[to], path.basename(at)), there = fs.lstatSync(p, { throwIfNoEntry: false });
    if (there && real(p) === real(at)) return;
    if (there?.isSymbolicLink() && !real(p)) fs.unlinkSync(p); // a link to something that is gone
    else need(!there, `${to === 'claude' ? 'Claude' : 'Codex'} already has another skill called “${path.basename(at)}”.`);
    fs.mkdirSync(SHARE[to], { recursive: true });
    fs.symlinkSync(real(at), p, 'junction'); // "junction" needs no special rights on Windows and means nothing on a Mac
  }
  // Writes the files next to their final place first, so a full disk never leaves half a skill.
  function add(files, group, fallback) {
    const main = files.find((f) => f.path === 'SKILL.md'), s = readSkill(main.data().toString('utf8'), fallback);
    need(s && (s.name || s.description), 'Its SKILL.md has no name and description at the top, so Claude and Codex could not use it.');
    need(files.length <= FILES && files.reduce((n, f) => n + f.size, 0) <= BYTES, LIMIT);
    const to = free(path.join(OWN, groupName(group)), slug(s.name || fallback)), next = `${to}.new`;
    fs.rmSync(next, { recursive: true, force: true });
    try {
      for (const f of files) {
        const p = path.join(next, ...f.path.split('/'));
        fs.mkdirSync(path.dirname(p), { recursive: true });
        fs.writeFileSync(p, f.data(), { mode: f.run ? 0o755 : 0o644 });
      }
      fs.renameSync(next, to);
    } catch (e) { fs.rmSync(next, { recursive: true, force: true }); throw e; }
    changed();
    return `aether:${path.relative(OWN, to)}`;
  }

  // ---------- marketplaces ----------
  // Any public GitHub repository with skills in it. One download gives all of its files, and nothing runs.
  const shops = new Map();
  const repoOf = (x) => { const m = String(x ?? '').trim().match(/^(?:https?:\/\/)?(?:www\.)?(?:github\.com\/|skills\.sh\/)?([\w.-]{1,100})\/([\w.-]{1,100}?)(?:\.git)?(?:\/.*)?$/); need(m && !/^\.+$/.test(m[1]) && !/^\.+$/.test(m[2]) && !/^(www\.)?\w+\.(com|sh|org|io|net)$/.test(m[1]), 'Paste a GitHub address, such as https://github.com/anthropics/skills.'); return `${m[1]}/${m[2]}`; };
  async function shop(repo) {
    const have = shops.get(repo);
    if (have && Date.now() - have.at < 600_000) return have;
    let r;
    try { r = await get(`https://codeload.github.com/${repo}/zip/HEAD`, { signal: AbortSignal.timeout(60_000), headers: { 'user-agent': 'AetherOS' } }); } catch { throw new Bad('GitHub did not answer. Check your connection and try again.'); }
    need(r.status !== 404, `There is no public repository called ${repo} on GitHub.`);
    need(r.ok, `GitHub said no (${r.status}). Try again in a minute.`);
    const parts = [];
    let size = 0;
    for await (const p of r.body) { parts.push(p); size += p.length; need(size < 8e7, `${repo} is too large to read as a marketplace.`); }
    const zip = readZip(Buffer.concat(parts)), files = zip.files.map((f) => ({ ...f, path: f.path.slice(f.path.indexOf('/') + 1) }));
    const list = skillsIn(files).flatMap((x) => { try { const s = readSkill(x.main.data().toString('utf8'), path.posix.basename(x.dir) || repo.split('/')[1]); return s?.description ? [{ ...x, s }] : []; } catch { return []; } });
    need(list.length, `${repo} has no skills in it. A skill is a folder with a SKILL.md file.`);
    const made = { at: Date.now(), repo, sha: /^[0-9a-f]{40}$/.test(zip.note) ? zip.note : '', list };
    shops.set(repo, made);
    for (const k of [...shops.keys()].slice(0, -6)) shops.delete(k);
    return made;
  }
  const goods = async (repo, dir) => { const m = await shop(repoOf(repo)), x = m.list.find((x) => x.dir === dir); need(x, 'That skill is not there any more.'); return { m, x }; };
  const SCRIPT = /\.(py|js|mjs|cjs|ts|sh|bash|zsh|ps1|bat|cmd|rb|pl|php|exe|jar|command)$/i;
  const scripts = (files) => files.filter((f) => f.run || SCRIPT.test(f.path)).length;

  return {
    all,
    brief: () => all().map(({ body, at, file, ...s }) => ({ ...s, description: s.description.slice(0, 300) })),
    one,
    upload: (name, bytes, group) => {
      const base = name.replace(/\.[^.]*$/, '');
      if (/\.(md|markdown|txt)$/i.test(name)) return { added: [add([{ path: 'SKILL.md', size: bytes.length, data: () => bytes }], group, base)] };
      const found = skillsIn(readZip(bytes).files.filter((f) => !/(^|\/)(__MACOSX|\.DS_Store)/.test(f.path)));
      need(found.length, 'There is no skill in that file. A skill is a folder with a SKILL.md file.');
      return { added: found.map((x) => add(x.files, group, path.posix.basename(x.dir) || base)) };
    },
    routes: {
      'GET /api/skill': (_, q) => { const s = one(q.get('id')), list = inside(s); return { ...s, files: list, scripts: scripts(list), links: links(s).length }; },
      'POST /api/skill/save': ({ id, title, description, body, group }) => {
        const v = { title: text(title, 80, 'The name'), description: text(description, 1024, 'When to use it'), body: text(body, 200_000, 'What it should do') };
        if (!id) {
          const to = free(path.join(OWN, groupName(group)), slug(v.title));
          fs.mkdirSync(to, { recursive: true });
          fs.writeFileSync(path.join(to, 'SKILL.md'), writeSkill({ ...v, name: path.basename(to) }));
          changed();
          return { id: `aether:${path.relative(OWN, to)}` };
        }
        const s = one(id), now = readSkill(fs.readFileSync(s.file, 'utf8'), s.name);
        need(now, 'That skill no longer exists.');
        fs.writeFileSync(`${s.file}.tmp`, writeSkill({ ...v, head: now.head, title: v.title === now.title ? '' : v.title }));
        fs.renameSync(`${s.file}.tmp`, s.file);
        if (s.place === 'aether' && !s.link && groupName(group) !== s.group) {
          const shared = links(s), to = free(path.join(OWN, groupName(group)), path.basename(s.at));
          fs.mkdirSync(path.dirname(to), { recursive: true });
          fs.renameSync(s.at, to);
          for (const [k, p] of shared) { unlink(p); share(to, k); }
          try { fs.rmdirSync(path.dirname(s.at)); } catch { /* other skills are still in that group */ }
          changed();
          return { id: `aether:${path.relative(OWN, to)}` };
        }
        changed();
        return { id };
      },
      // Lets Claude or Codex use a skill that lives somewhere else, without a second copy.
      'POST /api/skill/share': ({ id, to, on }) => {
        need(Object.hasOwn(SHARE, to), 'Bad request.');
        const s = one(id);
        need(!s.loose, 'Claude agents work in Claude only.');
        need(on || s.in[to] !== 'home', 'The original is in that folder. Delete the skill to take it out.');
        if (on) share(s.at, to); else for (const [k, p] of links(s)) if (k === to) unlink(p);
        return changed();
      },
      // The page asks first. The files move to a folder with deleted skills, so a mistake can be put right.
      'POST /api/skill/remove': ({ id }) => {
        const s = one(id);
        for (const [, p] of links(s)) unlink(p);
        if (s.link) { unlink(s.at); changed(); return { kept: true }; }
        fs.mkdirSync(GONE, { recursive: true });
        const to = free(GONE, path.basename(s.at));
        try { fs.renameSync(s.at, to); } catch (e) {
          if (e.code !== 'EXDEV') throw e;
          fs.cpSync(s.at, to, { recursive: true }); // the original is on another disk
          fs.rmSync(s.at, { recursive: true });
        }
        changed();
        return { moved: to };
      },
      'GET /api/skill/places': () => ({ places: places().map((p) => ({ id: p.id, name: p.name, dirs: p.dirs.filter((d, i) => !i || isDir(d)), on: !state.off.includes(p.id), fixed: !!p.fixed, added: !!p.added, found: isDir(p.dirs[0]) || isDir(p.dirs[1] ?? ''), count: p.dirs.reduce((n, d) => n + walk(d, p.loose).length, 0) })), markets: state.markets }),
      'POST /api/skill/place': ({ id, on, folder, remove }) => {
        if (folder !== undefined) {
          need(typeof folder === 'string' && folder.trim(), 'Type a folder path.');
          const full = path.resolve(home, folder.trim().replace(/^~(?=$|[/\\])/, () => home));
          need(isDir(full), `The folder ${full} does not exist.`);
          need(full !== path.parse(full).root && full !== home, 'Choose a smaller folder, such as the one your skills are in.');
          need(!places().some((p) => p.dirs.includes(full)), 'That folder is already on the list.');
          state.folders.push(full);
        } else if (remove) state.folders = state.folders.filter((f) => `folder:${f}` !== remove);
        else { need(places().some((p) => p.id === id && !p.fixed), 'Bad request.'); state.off = state.off.filter((x) => x !== id); if (!on) state.off.push(id); }
        save();
        return changed();
      },
      'POST /api/market': async ({ add: address, remove }) => {
        if (remove) state.markets = state.markets.filter((m) => m !== remove);
        else { const repo = repoOf(address); await shop(repo); if (!state.markets.some((m) => m.toLowerCase() === repo.toLowerCase())) state.markets.push(repo); }
        save();
        return state.markets;
      },
      'GET /api/market': async (_, q) => { const m = await shop(repoOf(q.get('repo'))); return { repo: m.repo, sha: m.sha, skills: m.list.map(({ dir, s, files }) => ({ dir, name: s.name, title: s.title, description: s.description.slice(0, 400), files: files.length, scripts: scripts(files) })) }; },
      'GET /api/market/skill': async (_, q) => { const { m, x } = await goods(q.get('repo'), q.get('dir')); return { repo: m.repo, sha: m.sha, dir: x.dir, title: x.s.title, description: x.s.description, body: x.s.body.slice(0, 100_000), files: x.files.map(({ path, size, run }) => ({ path, size, run })), scripts: scripts(x.files) }; },
      // Installs exactly the version that was on screen.
      'POST /api/market/add': async ({ repo, dir, sha, group }) => { const { m, x } = await goods(repo, dir); need(m.sha === sha, 'This skill has changed since you opened it. Look at it once more.'); return { id: add(x.files, group || 'Marketplace', x.s.name) }; },
    },
  };
}
