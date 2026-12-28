// Keeps the person's own Aether tabs, their connections and their latest results, and asks the AI to build or change a tab.
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { askOnce } from './chat.js';
import { Bad, TABS, need } from './track.js';
import { ID, cleanTab, missing, origin, readTab, send } from './tabs.js';

const SHOWN = /^(audio|image|video)\/[\w.+-]+$/;

// ai() gives the installed AI to use as { kind, bin, env, cwd }. announce tells the person that something finished.
export function myTabs({ data, root, port, ai, announce, own, sources = () => ({}) }) {
  const dir = path.join(data, 'tabs'), keyFile = path.join(data, 'keys.json');
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const write = (file, x) => { fs.writeFileSync(`${file}.tmp`, JSON.stringify(x, null, 2), { mode: 0o600 }); fs.renameSync(`${file}.tmp`, file); };
  // Keys stay on this computer, are kept by web address, and never go back to the page.
  const keys = fs.existsSync(keyFile) ? JSON.parse(fs.readFileSync(keyFile, 'utf8')) : {};
  const tabs = new Map(), files = new Map();
  for (const f of fs.readdirSync(dir).filter((f) => f.endsWith('.json')).sort()) {
    try {
      const t = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
      tabs.set(t.id, { ...t, spec: cleanTab(t.spec, port) });
    } catch (e) { console.error(`The tab ${f} could not be read: ${e.message}`); } // its file stays as it is
  }
  // typed: what the person wrote in its notes, checklists and fields, by the id of the block.
  const store = ({ id, made, spec, before, allowed, typed }) => write(path.join(dir, `${id}.json`), { id, made, spec, before, allowed, typed });
  // A built-in page the person changed is kept like a tab, under "page-" and its name. Build is a canvas and stays as it is.
  const isPage = (id) => /^page-/.test(id);
  const get = (id) => {
    if (typeof id === 'string' && isPage(id) && !tabs.has(id) && id !== 'page-build' && TABS.includes(id.slice(5))) tabs.set(id, { id, made: 0, spec: cleanTab({ name: id.slice(5), blocks: [] }, port), before: null, allowed: [] });
    const t = tabs.get(id);
    need(t, 'That section no longer exists.');
    return t;
  };
  const from = (t, api) => origin(t.spec.apis[api].base, port);
  const isOn = (t, api) => t.allowed.includes(from(t, api)) && (t.spec.apis[api].auth.type === 'none' || !!keys[from(t, api)]);
  const clean = (t, spec) => { t.allowed = t.allowed.filter((at) => Object.values(spec.apis).some((a) => origin(a.base, port) === at)); return spec; };
  const result = (t, r) => {
    if (!(r?.data instanceof Uint8Array)) return r;
    if (!t.links.has(r)) { const id = randomUUID(); t.links.set(r, id); files.set(id, r); }
    return { file: `/result/${t.links.get(r)}`, type: r.type, name: r.name };
  };
  const live = (t) => { t.results ??= {}; t.uploads ??= {}; t.links ??= new Map(); return t; };
  const view = (t) => ({
    id: t.id, spec: t.spec, building: t.building?.status, problem: t.problem, asked: t.asked, undo: !!t.before, typed: t.typed ?? {},
    services: Object.entries(t.spec?.apis ?? {}).map(([id, a]) => ({ id, name: a.name, host: new URL(a.base).host, needsKey: a.auth.type !== 'none', help: a.help, on: isOn(t, id), saved: !!keys[from(t, id)] })),
    results: Object.fromEntries(Object.entries(live(t).results).map(([k, r]) => [k, result(t, r)])),
  });
  const add = (spec) => { const t = { id: randomUUID(), made: Date.now(), spec, before: null, allowed: [] }; tabs.set(t.id, t); return t; };
  const put = (t, spec, before) => { t.spec = clean(t, spec); t.before = before; t.results = {}; store(t); };

  async function build(t, text) {
    const stop = t.building = { status: 'Thinking' };
    const mine = () => t.building === stop;
    const { spec } = t, system = `${fs.readFileSync(path.join(root, 'tabs/GUIDE.md'), 'utf8')}\n${fs.readFileSync(path.join(root, 'tabs/elevenlabs.json'), 'utf8')}`;
    let prompt = spec?.blocks.length ? `This is the section now:\n${JSON.stringify(spec)}\n\nChange it as asked, keep the rest, and answer with the whole new section.\n\nThe person asks: ${text}` : `Make a new section.\n\nThe person asks: ${text}`;
    const list = Object.entries(sources()).map(([k, s]) => `- { "own": "${k}" } is a list, “${s.name}”: ${Object.entries(s.fields).map(([f, l]) => `${f} (${l}, ${s.types[f]})`).join(', ')}`).join('\n');
    if (list) prompt = `Sources this person connected, to use like the other own data:\n${list}\n\n${prompt}`;
    try {
      const use = await ai();
      for (let left = 2; ; left--) {
        const answer = await askOnce({ ...use, system, prompt, web: true, seconds: 600, status: (s) => { stop.status = s; }, started: (kill) => { stop.kill = kill; } });
        if (!mine()) return;
        try {
          const made = readTab(answer, port);
          put(t, made, spec);
          announce({ type: 'finished', agent: use.kind === 'claude' ? 'Claude' : 'Codex', name: `the ${made.name} section`, tab: t.id });
          break;
        } catch (e) {
          if (!(e instanceof Bad) || e.final) throw e;
          need(left, `The AI could not make a section that works. Say it in simpler words or ask for less at once. The last problem was: ${e.message}`);
          stop.status = 'Fixing a mistake';
          prompt += `\n\nYour last answer was:\n${answer.slice(0, 60_000)}\n\nIt cannot be used: ${e.message} Fix that and answer with the whole section again.`;
        }
      }
    } catch (e) { if (mine()) t.problem = e.message; }
    if (mine()) t.building = null;
  }

  async function act(t, name, inputs, done, steps = 0) {
    const a = t.spec.actions[name];
    need(a && steps < 10, 'That action does not exist.');
    const values = { ...inputs, ...Object.fromEntries(t.spec.blocks.filter((b) => b.type === 'data').map((b) => [b.id, b.rows])), ...t.results, ...t.uploads };
    const empty = missing(t.spec, a, values);
    need(!empty.length, `Fill in “${empty[0]}” first.`);
    if (a.own) t.results[name] = await own(a.own);
    else if (a.ask === undefined) {
      need(isOn(t, a.api), `Connect ${t.spec.apis[a.api].name} first.`);
      const at = from(t, a.api), key = t.spec.apis[a.api].auth.type === 'none' ? '' : keys[at].key;
      try { t.results[name] = await send(t.spec.apis[a.api], a, values, key); } catch (e) {
        if (e.status === 401 && key) forget(at); // a wrong key, so the page asks for it again
        throw e;
      }
    } else {
      const prompt = a.ask.replace(/\{\{\s*([\w.]+)\s*\}\}/g, (_, k) => { const v = k.split('.').reduce((x, y) => x?.[y], values) ?? ''; return typeof v === 'object' ? JSON.stringify(v) : v; });
      t.results[name] = await askOnce({ ...await ai(), system: 'You are one step inside a small app. Answer with the requested result only, without an introduction.', prompt });
    }
    done[name] = result(t, t.results[name]);
    // shortcut: files stay in memory until the app closes, keep them on disk if people make hundreds in one sitting
    for (const id of [...files.keys()].slice(0, -60)) files.delete(id);
    return a.then ? act(t, a.then, inputs, done, steps + 1) : done;
  }

  const forget = (at) => { delete keys[at]; write(keyFile, keys); for (const t of tabs.values()) if (t.spec && t.allowed.includes(at)) { t.allowed = t.allowed.filter((x) => x !== at); store(t); } return {}; };

  return {
    changed: () => [...tabs.values()].filter((t) => isPage(t.id) && (t.building || t.spec.blocks.length)).map((t) => t.id.slice(5)),
    list: () => [...tabs.values()].filter((t) => !isPage(t.id)).sort((a, b) => a.made - b.made).map((t) => ({ id: t.id, name: t.spec?.name ?? 'New section', building: !!t.building, empty: t.spec?.blocks.length === 0 && !t.building })),
    services: () => Object.entries(keys).map(([at, k]) => ({ origin: at, name: k.name, tabs: [...tabs.values()].filter((t) => t.allowed.includes(at)).map((t) => t.spec.name) })),
    // The names of the sections that show a source.
    uses: (id) => [...tabs.values()].filter((t) => Object.values(t.spec?.actions ?? {}).some((a) => a.own === id)).map((t) => t.spec.name),
    file: (id) => { const f = files.get(id); return f && { ...f, type: SHOWN.test(f.type) && !/svg/.test(f.type) ? f.type : 'application/octet-stream' }; },
    upload: (id, input, name, type, bytes) => { live(get(id)).uploads[input] = { data: bytes, name: name.slice(0, 200), type: /^[\w.+-]+\/[\w.+-]+$/.test(type) ? type : 'application/octet-stream' }; return {}; },
    routes: {
      'GET /api/tab': (_, q) => view(get(q.get('id'))),
      'POST /api/tab/add': ({ starter }) => { need(/^[a-z]+$/.test(starter), 'Bad request.'); const t = add(cleanTab(JSON.parse(fs.readFileSync(path.join(root, `tabs/${starter}.json`), 'utf8')), port)); store(t); return view(t); },
      'POST /api/tab/new': () => { const t = add(cleanTab({ name: 'New section', blocks: [] }, port)); store(t); return view(t); },
      // The person arranged or edited widgets by hand. Results stay, so nothing flickers.
      'POST /api/tab/save': ({ id, spec }) => {
        const t = live(get(id));
        need(!t.building, 'Aether is changing this section right now.');
        const next = cleanTab(spec, port), { results } = t;
        put(t, next, t.spec);
        t.results = Object.fromEntries(Object.entries(results).filter(([k]) => next.actions[k]));
        return view(t);
      },
      // Only the blocks that changed arrive, so two windows do not undo each other's work.
      'POST /api/tab/typed': ({ id, typed }) => {
        const t = get(id), fine = (x) => x === null || ['string', 'number', 'boolean'].includes(typeof x) || (Array.isArray(x) && x.every((i) => typeof i?.text === 'string'));
        need(typed && typeof typed === 'object' && Object.entries(typed).every(([k, x]) => ID.test(k) && fine(x)), 'Bad request.');
        const all = { ...t.typed, ...typed };
        need(JSON.stringify(all).length < 5e6, 'This section holds too much text. Move some of it to a file.');
        t.typed = all;
        store(t);
        return {};
      },
      'POST /api/tab/build': ({ id, text }) => {
        need(typeof text === 'string' && text.trim() && text.length < 10_000, 'Say what the section should do.');
        const t = id ? get(id) : add(null);
        need(!t.building, 'This section is being changed right now.');
        Object.assign(t, { problem: '', asked: text });
        build(t, text);
        return view(t);
      },
      'POST /api/tab/stop': ({ id }) => { const t = get(id); t.building?.kill?.(); t.building = null; t.problem = 'Stopped.'; return view(t); },
      'POST /api/tab/undo': ({ id }) => { const t = get(id); need(t.before && !t.building, 'There is nothing to undo.'); put(t, cleanTab(t.before, port), t.spec); return view(t); },
      'POST /api/tab/name': ({ id, name }) => { const t = get(id); need(t.spec && !t.building, 'This section is being changed right now.'); t.spec = cleanTab({ ...t.spec, name }, port); store(t); return {}; },
      'POST /api/tab/remove': ({ id }) => { const t = get(id); t.building?.kill?.(); t.building = null; tabs.delete(id); fs.rmSync(path.join(dir, `${t.id}.json`), { force: true }); return {}; }, // for a built-in page this brings the original back
      // The person's own click, for one service in one tab. Until then the tab cannot send it anything.
      'POST /api/tab/connect': ({ id, api, key }) => {
        const t = get(id);
        need(Object.hasOwn(t.spec.apis, api), 'Bad request.');
        const at = from(t, api), { auth, name } = t.spec.apis[api], text = typeof key === 'string' ? key.trim() : '';
        need(auth.type === 'none' || text || keys[at], `Paste your ${name} key.`);
        need(/^[\x21-\x7e]{0,4000}$/.test(text), 'That does not look like a key. Copy it again without spaces.');
        if (text) { keys[at] = { name, key: text }; write(keyFile, keys); }
        if (!t.allowed.includes(at)) t.allowed.push(at);
        store(t);
        return view(t);
      },
      'POST /api/tab/run': async ({ id, action, inputs }) => { const t = live(get(id)); need(t.spec && Object.hasOwn(t.spec.actions, action), 'Bad request.'); return act(t, action, inputs ?? {}, {}); },
      'POST /api/forget': ({ origin: at }) => forget(at),
    },
  };
}
