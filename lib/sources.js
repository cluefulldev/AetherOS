// Where the person's own rows come from: Notion databases, Google Sheets, CSV files and web addresses with data.
// A source is set up once. Pages and widgets then use its rows by name. Nothing is ever written back.
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { READS, withClaude } from './connectors.js';
import { readTable } from '../public/data.js';
import { cleanAuth, origin, pick, send } from './tabs.js';
import { Bad, STAGES, need } from './track.js';

const API = 'https://api.notion.com/v1/', VERSION = '2026-03-11';
// shortcut: 1,000 rows from Notion (those that changed last) and 5,000 from the others, read in parts if someone has more
const MOST = { notion: 1000, other: 5000 }, WIDE = 60;
const PRIVATE = 'Google does not show this sheet to Aether, because it is private. Share it as “Anyone with the link”, or use the private way.';

// What a source can fill in on Brand Deals. like: names of columns that probably hold it. types: the kinds of columns that fit best.
const DATES = ['date', 'created_time', 'last_edited_time', 'formula'];
export const FIELDS = {
  deals: {
    brand: { name: 'Brand', like: /brand|company|sponsor|client|partner/i, must: true },
    contact: { name: 'Contact', like: /contact|e-?mail|person|agent|manager/i },
    channel: { name: 'Channel', like: /channel|platform|where/i },
    amount: { name: 'Amount', like: /amount|price|fee|budget|value|rate|\$|money|pay(ment|out)?$/i, types: ['number', 'money', 'formula', 'rollup'] },
    due: { name: 'Deadline', like: /deadline|due|deliver|publish|go.?live/i, types: DATES },
    stage: { name: 'Stage', like: /stage|status|state/i, types: ['status', 'select', 'text'] },
    paidOn: { name: 'Paid on', like: /paid (on|date)|date paid|payment date/i, types: DATES },
  },
  log: {
    who: { name: 'Who', like: /brand|company|who|name|contact|person|client|sender|^from$/i, must: true },
    day: { name: 'Last contact', like: /last|sent|contacted|reached|date/i, types: DATES },
    channel: { name: 'How', like: /channel|platform|method|via|medium|how/i },
    status: { name: 'Status', like: /status|stage|state|repl(y|ied)|response/i },
    follow: { name: 'Follow up on', like: /follow|next|remind/i, types: DATES },
    notes: { name: 'Notes', like: /note|comment|summary|preview|message(?!s)|detail/i },
  },
};

const words = (list) => (list ?? []).map((t) => t.plain_text ?? '').join('');
// Any kind of Notion column as plain text or a number.
export function plain(p) {
  const v = p?.[p.type];
  if (v === null || v === undefined) return '';
  switch (p.type) {
    case 'title': case 'rich_text': return words(v);
    case 'select': case 'status': return v.name ?? '';
    case 'multi_select': return v.map((x) => x.name).join(', ');
    case 'people': return v.map((x) => x.name ?? '').filter(Boolean).join(', ');
    case 'date': return v.start ?? '';
    case 'checkbox': case 'boolean': return v ? 'Yes' : 'No';
    case 'formula': return plain(v);
    case 'rollup': return v.type === 'array' ? v.array.map(plain).filter((x) => x !== '').join(', ') : plain(v);
    case 'unique_id': return `${v.prefix ? `${v.prefix}-` : ''}${v.number}`;
    default: return typeof v === 'object' ? '' : v; // number, email, url, phone_number, dates of the page and text from a formula
  }
}
const text = (x, max = 200) => String(x ?? '').trim().slice(0, max);
const isMap = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
const pad = (n) => String(n).padStart(2, '0');
// 2027-01-31, 1/31/2027, 31.1.2027, Jan 31, 2027 and 31 January 2027 become 2027-01-31. Anything else becomes ''.
export function dayOf(x, dayFirst = false) {
  const s = String(x ?? '').trim(), iso = /^\d{4}-\d\d-\d\d/.exec(s)?.[0], parts = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})\b/.exec(s);
  if (iso) return iso;
  if (parts) { const [a, b] = [Number(parts[1]), Number(parts[2])], [m, d] = dayFirst || a > 12 ? [b, a] : [a, b]; return m >= 1 && m <= 12 && d >= 1 && d <= 31 ? `${parts[3]}-${pad(m)}-${pad(d)}` : ''; }
  if (!/^([a-z]{3,9}\.? \d{1,2}(st|nd|rd|th)?,? \d{4}|\d{1,2}\.? [a-z]{3,9}\.? \d{4})$/i.test(s)) return '';
  const d = new Date(s.replace(/(\d)(st|nd|rd|th)/i, '$1').replaceAll('.', ''));
  return Number.isNaN(d.getTime()) ? '' : `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
// shortcut: text amounts are read the American way ("$1,200.50"), so "1.200,50" comes out wrong. A number column is always right.
export const money = (x) => {
  const times = typeof x === 'string' && /\d\s*(?:(k|thousand)|(m|mio|mil|million))\b/i.exec(x);
  const n = typeof x === 'number' ? x : Number(String(x).replace(/[^\d.-]/g, '')) * (times ? times[1] ? 1e3 : 1e6 : 1);
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : 0;
};
export const guessStage = (name) => /declin|reject|lost|cancel|dead|\bpass(ed)?\b|\bno\b(?! (reply|answer|response))/i.test(name) ? 'declined' : /un-?paid|not paid|await|invoice|produc|progress|active|sign|agreed|confirm|film|edit|\bwon\b/i.test(name) ? 'production' : /paid|done|complete|closed/i.test(name) ? 'paid' : 'talks';
// The columns that probably belong to each field. Every column is used once.
export function guess(to, columns) {
  const left = [...columns], match = {};
  for (const [k, f] of Object.entries(FIELDS[to]).sort(([, a], [, b]) => !!b.types - !!a.types)) {
    const fits = left.filter((c) => (f.types ? f.types.includes(c.type) : c.type !== 'relation'));
    const c = (f.must && fits.find((x) => x.type === 'title')) || fits.find((x) => f.like.test(x.name));
    if (c) { match[k] = c.key; left.splice(left.indexOf(c), 1); }
  }
  return match;
}
// Where a Notion page opens. Nothing else may become a link.
const link = (url) => /^https:\/\/([\w-]+\.)?notion\.(so|com|site)\//.test(url ?? '') ? url : '';

// ---------- rows out of a CSV file, a sheet or JSON ----------
// Every reader gives { columns: [{ id, name, type, choices? }], rows: [{ id, url?, cells: [value of each column] }] }.
const AMOUNT = /amount|price|fee|budget|revenue|income|cost|profit|earn|salary|\$|€|£/i;
export function shape(names, lines) {
  const seen = {}, columns = [];
  for (let i = 0; i < Math.max(names.length, ...lines.slice(0, 50).map((r) => r.length)) && columns.length < WIDE; i++) {
    const values = lines.map((r) => r[i] ?? ''), full = values.filter((v) => v !== '');
    if (!text(names[i]) && !full.length) continue;
    const name = text(names[i], 80) || `Column ${i + 1}`, n = seen[name] = (seen[name] ?? 0) + 1;
    const dayFirst = full.some((v) => /^(1[3-9]|2\d|3[01])[/.-]\d{1,2}[/.-]\d{4}/.test(v)), days = full.length > 0 && full.every((v) => typeof v === 'string' && dayOf(v, dayFirst));
    const type = days ? 'date' : full.length && full.filter((v) => typeof v === 'number').length >= full.length * .8 ? (AMOUNT.test(name) ? 'money' : 'number') : 'text';
    columns.push({ id: n > 1 ? `${name} (${n})` : name, name: n > 1 ? `${name} (${n})` : name, type, values: days ? values.map((v) => dayOf(v, dayFirst)) : values });
  }
  return { columns: columns.map(({ values, ...c }) => c), rows: lines.map((_, i) => ({ id: String(i), cells: columns.map((c) => c.values[i]) })) };
}
const cell = (v) => typeof v === 'number' ? v : typeof v === 'boolean' ? (v ? 'Yes' : 'No') : v === null || v === undefined ? '' : String(v).slice(0, 500);
function flat(x, to = {}, at = '', deep = 0) {
  for (const [k, v] of Object.entries(x)) {
    const name = at ? `${at} › ${k}` : k;
    if (isMap(v)) { if (deep < 3) flat(v, to, name, deep + 1); } else if (Array.isArray(v)) { if (v.every((y) => !isMap(y) && !Array.isArray(y))) to[name] = cell(v.join(', ')); } else to[name] = cell(v);
  }
  return to;
}
// Every list in an answer, by its path, the longest first.
export function listsIn(x, at = '', found = [], deep = 0) {
  if (Array.isArray(x)) { if (x.some((v) => isMap(v) || Array.isArray(v))) found.push({ path: at, count: x.length }); } else if (isMap(x) && deep < 5) for (const [k, v] of Object.entries(x)) if (!k.includes('.')) listsIn(v, at ? `${at}.${k}` : k, found, deep + 1);
  return deep ? found : found.sort((a, b) => b.count - a.count).slice(0, 30);
}
export function fromJson(x, wanted) {
  need(!(isMap(x) && typeof x.error === 'string' && Object.keys(x).length === 1), `The answer was: ${text(x.error)}`);
  const lists = listsIn(x), list = lists.some((l) => l.path === wanted) ? wanted : lists[0]?.path, all = list === undefined ? [x] : pick(x, list);
  need(list !== undefined || isMap(x), 'The answer has no rows in it.');
  if (Array.isArray(all[0])) return { ...shape(all[0].map(cell), all.slice(1).filter(Array.isArray).map((r) => r.map(cell))), lists, list };
  const rows = all.filter(isMap).map((r) => flat(r)), names = [...new Set(rows.slice(0, 200).flatMap(Object.keys))];
  return { ...shape(names, rows.map((r) => names.map((n) => r[n] ?? ''))), lists, list };
}
export function fromText(s, wanted) {
  if (/^\s*</.test(s)) throw new Bad('That address shows a web page, not data.');
  let json;
  if (/^\s*[[{]/.test(s)) try { json = JSON.parse(s); } catch { /* a table that starts with a bracket */ }
  if (json) return fromJson(json, wanted);
  const [names, ...lines] = readTable(s);
  need(lines.length, 'There must be one line with the names of the columns and at least one row under it.');
  return shape(names, lines);
}
// The address that gives a sheet as a table. Works for a sheet that is shared by link, one that is published, and the person's own small script.
export function sheetUrl(s) {
  const at = String(s ?? '').trim(), u = URL.canParse(at) ? new URL(at) : {}, gid = /[?&#]gid=(\d+)/.exec(at)?.[1], tab = gid ? `&gid=${gid}` : '';
  if (u.protocol === 'https:' && u.hostname === 'script.google.com' && /\/macros\/s\/[\w-]+\/exec$/.test(u.pathname)) return u.origin + u.pathname;
  const [, out, id] = u.protocol === 'https:' && u.hostname === 'docs.google.com' && /\/spreadsheets\/(?:u\/\d+\/)?d\/(e\/)?([\w-]{10,})/.exec(u.pathname) || [];
  need(id, 'That is not the address of a Google Sheet. Open the sheet and copy the address at the top of the browser.');
  return out ? `https://docs.google.com/spreadsheets/d/e/${id}/pub?output=csv${tab && `${tab}&single=true`}` : `https://docs.google.com/spreadsheets/d/${id}/export?format=csv${tab}`;
}

export function sources({ data, dir, port, save, changed = () => {}, where = () => [], claude = () => { throw new Bad('This needs Claude Code on this computer.'); } }) {
  const mine = data.sources ??= { list: [], uses: [] };
  mine.notion ??= { key: '', name: '' };
  if (data.notion) { // up to 2.5 there was only Notion, and only on Brand Deals
    Object.assign(mine.notion, { key: data.notion.key, name: data.notion.name });
    for (const t of data.notion.tables ?? []) {
      let s = mine.list.find((x) => x.from === t.source);
      if (!s) mine.list.push(s = { id: newId(), kind: 'notion', name: t.name, from: t.source, columns: [], next: 1, count: 0, at: 0, problem: '' });
      mine.uses.push({ id: t.id, source: s.id, to: t.to, match: t.match, stages: t.stages });
    }
    delete data.notion;
    save();
  }
  function newId() { return `src_${randomUUID().slice(0, 8)}`; }
  // The rows are in files of their own, because everything else is saved again after each small change.
  const file = (id) => path.join(dir, `${id}.json`), kept = new Map();
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const rowsOf = (id) => {
    if (!kept.has(id)) { let rows = []; try { rows = JSON.parse(fs.readFileSync(file(id), 'utf8')); } catch { /* not read yet */ } kept.set(id, rows); }
    return kept.get(id);
  };
  const keepRows = (id, rows) => { fs.writeFileSync(`${file(id)}.tmp`, JSON.stringify(rows), { mode: 0o600 }); fs.renameSync(`${file(id)}.tmp`, file(id)); kept.set(id, rows); };
  const find = (id) => { const s = mine.list.find((x) => x.id === id); need(s, 'That source is not here any more.'); return s; };

  // ---------- Notion ----------
  async function call(way, body, key = mine.notion.key, again = true) {
    need(key, 'Connect Notion first.');
    let r;
    try {
      r = await fetch(API + way, { method: body ? 'POST' : 'GET', redirect: 'error', signal: AbortSignal.timeout(20_000), headers: { authorization: `Bearer ${key}`, 'notion-version': VERSION, ...(body && { 'content-type': 'application/json' }) }, ...(body && { body: JSON.stringify(body) }) });
    } catch { throw new Bad('Notion did not answer. Check the internet connection.'); }
    if ([429, 529].includes(r.status) && again) {
      const wait = Number(r.headers.get('retry-after')) || 1;
      if (wait <= 15) { await new Promise((ok) => { setTimeout(ok, wait * 1000); }); return call(way, body, key, false); }
    }
    need(r.status !== 401, 'Notion does not accept this key. Copy it again from your connection.');
    need(r.status !== 403, 'The connection may not read content. In Notion, turn on “Read content” for it.');
    need(r.status !== 404, 'Notion does not show this database to Aether any more. In Notion, open the database, choose •••, Connections, and add your connection.');
    need(r.ok, r.status === 429 ? 'Notion is busy. Aether tries again in a few minutes.' : `Notion said no (${r.status}).`);
    try { return await r.json(); } catch { throw new Bad('Notion sent an answer that cannot be read.'); }
  }
  async function pages(way, body, most) {
    const all = [];
    for (let start; all.length < most;) {
      const x = await call(way, { ...body, page_size: 100, ...(start && { start_cursor: start }) });
      all.push(...x.results);
      if (!x.has_more || !(start = x.next_cursor)) break;
    }
    return all.slice(0, most);
  }
  const good = (id) => { need(typeof id === 'string' && /^[\w-]{1,64}$/.test(id), 'Choose a database.'); return id; };
  const nameOf = (s) => text(words(s.title)) || 'Untitled database';

  async function readNotion(source) {
    const s = await call(`data_sources/${good(source)}`), props = Object.values(s.properties ?? {}).slice(0, WIDE);
    const pagesOf = await pages(`data_sources/${source}/query`, { sorts: [{ timestamp: 'last_edited_time', direction: 'descending' }] }, MOST.notion);
    return {
      name: nameOf(s), cut: pagesOf.length === MOST.notion,
      columns: props.map((p) => ({ id: p.id, name: p.name, type: p.type, ...(p[p.type]?.options && { choices: p[p.type].options.map((o) => o.name) }) })),
      rows: pagesOf.filter((p) => p.object === 'page').map((p) => { const cells = Object.values(p.properties ?? {}); return { id: p.id, url: link(p.url), cells: props.map((c) => { const v = plain(cells.find((x) => x.id === c.id)); return DATES.slice(0, 3).includes(c.type) ? dayOf(v) : cell(v); }) }; }),
    };
  }

  // ---------- reading any source ----------
  const short = (t) => ({ ...t, rows: t.rows.slice(0, MOST.other), cut: t.rows.length > MOST.other });
  // Connectors of the person's Claude account. session: one Claude Code for several reads.
  async function readClaude(s, session) {
    const how = READS[s.read], args = how ? how.args(s.ask ?? '', s.more ?? '') : JSON.parse(s.ask || '{}'), answer = await session.read(s.from, how?.tool ?? s.read, args);
    const lines = how?.rows?.(answer);
    if (lines) { need(lines.length, 'There is nothing in it.'); return short(shape(lines[0].map(cell), lines.slice(1).map((r) => r.map(cell)))); }
    // Nothing found is an answer too. The columns from before stay.
    if (!listsIn(answer).length && s.columns.length && isMap(answer)) return { columns: s.columns.map(({ key: _, ...c }) => c), rows: [], list: s.list };
    need(!isMap(answer) || Object.keys(answer).length, 'Nothing was found, so there are no columns yet. Try something that finds at least one.');
    return short(fromJson(answer, s.list));
  }
  async function read(s, session) {
    if (s.kind === 'notion') return readNotion(s.from);
    if (s.kind === 'claude') return session ? readClaude(s, session) : withClaude(await claude(), (c) => readClaude(s, c));
    const u = new URL(s.from), google = s.kind === 'sheet';
    let answer;
    try { answer = await send({ name: google ? 'Google' : u.host, base: u.origin, auth: s.auth }, { method: 'GET', path: u.pathname + u.search }, {}, s.key); } catch (e) {
      if (google && [401, 403, 404, 410].includes(e.status)) throw new Bad(PRIVATE);
      throw e;
    }
    if (answer?.data instanceof Uint8Array) answer = Buffer.from(answer.data).toString();
    if (google && typeof answer === 'string' && /^\s*</.test(answer)) throw new Bad(PRIVATE);
    return short(typeof answer === 'string' ? fromText(answer, s.list) : fromJson(answer, s.list));
  }
  // Puts new rows in a source. A column keeps its short key for good, so widgets still find it after columns were moved, added or renamed.
  function take(s, { columns, rows, cut, lists, list, name }) {
    const old = s.columns, gone = (c) => !columns.some((x) => x.id === c.id);
    s.columns = columns.map((c, i) => {
      const was = old.find((o) => o.id === c.id) ?? (s.kind !== 'notion' && old.length === columns.length && gone(old[i]) ? old[i] : null);
      return { key: was?.key ?? `c${s.next++}`, ...c };
    });
    const keys = s.columns.map((c) => c.key);
    keepRows(s.id, rows.map((r) => ({ _id: r.id, ...(r.url && { _url: r.url }), ...Object.fromEntries(keys.map((k, i) => [k, r.cells[i] ?? ''])) })));
    Object.assign(s, { count: rows.length, cut: !!cut, lists, list, at: Date.now(), problem: '' });
    if (s.kind === 'notion') s.name = name;
  }
  async function again(s, session) {
    s.tried = Date.now();
    try {
      const news = await read(s, session);
      if (mine.list.includes(s)) take(s, news); // else it was removed or changed meanwhile
    } catch (e) { s.problem = e instanceof Bad ? e.message : 'This source could not be read.'; } // the last rows stay
  }
  let busy = null;
  const sync = (now = false) => busy ??= (async () => {
    const mail = mine.list.filter((s) => s.kind === 'claude' && (now || Date.now() - (s.tried ?? 0) > 14 * 60_000));
    if (mail.length) {
      try {
        await withClaude(await claude(), async (c) => { for (const s of mail) await again(s, c); });
      } catch (e) { for (const s of mail) s.problem = e.message; }
    }
    for (const s of mine.list) {
      if (s.kind === 'claude') continue;
      if (s.kind === 'file' || (s.kind === 'notion' && !mine.notion.key)) continue;
      await again(s);
    }
    save();
    await changed();
  })().finally(() => { busy = null; });

  // ---------- Brand Deals ----------
  const keyOf = (s, k) => s.columns.find((c) => c.key === k || c.id === k)?.key;
  function rows(to) {
    return mine.uses.filter((u) => u.to === to).flatMap((u) => {
      const s = find(u.source), keys = Object.fromEntries(Object.entries(u.match).map(([k, c]) => [k, keyOf(s, c)]));
      return rowsOf(s.id).map((r) => {
        const get = (k) => r[keys[k]] ?? '', row = { id: `${s.id}-${r._id}`, url: r._url ?? '', from: s.kind === 'notion' ? 'Notion' : s.name };
        if (to === 'log') return { ...row, who: text(get('who')), day: dayOf(get('day')), channel: text(get('channel')), status: text(get('status')), follow: dayOf(get('follow')), notes: text(get('notes'), 500) };
        const was = text(get('stage')), stage = was ? u.stages[was] ?? guessStage(was) : 'talks', due = dayOf(get('due')), paidOn = stage === 'paid' && dayOf(get('paidOn'));
        return { ...row, brand: text(get('brand')), contact: text(get('contact')), channel: text(get('channel')), amount: money(get('amount')), stage, ...(due && { due }), ...(paidOn && { paidOn }) };
      }).filter((r) => r.brand || r.who);
    });
  }
  const lost = (u) => { const s = find(u.source), f = Object.entries(FIELDS[u.to]).find(([k]) => u.match[k] && !keyOf(s, u.match[k])); return s.columns.length && f ? `The column for “${f[1].name}” is gone. Press Change and choose it again.` : ''; };
  const brief = (s) => ({ id: s.id, kind: s.kind, name: s.name, at: s.at, problem: s.problem, count: s.count, cut: !!s.cut, from: ['notion', 'file'].includes(s.kind) ? s.from : s.kind === 'claude' ? s.from.replace('claude.ai ', '') : new URL(s.from).host, where: where(s.id) });
  const view = () => ({ notion: { on: !!mine.notion.key, name: mine.notion.name }, list: mine.list.map(brief), uses: mine.uses.map((u) => ({ id: u.id, source: u.source, to: u.to, problem: lost(u) })), deals: rows('deals'), log: rows('log') });
  // The different words in a column, to match stages with or to filter by.
  const choicesOf = (s, c) => { if (c.choices) return c.choices; const all = new Set(); for (const r of rowsOf(s.id)) { if (typeof r[c.key] === 'string' && r[c.key]) all.add(r[c.key]); if (all.size > 40) return []; } return [...all]; };
  const show = (s) => ({ ...brief(s), ...(s.kind === 'claude' && { read: s.read, ask: s.ask, more: s.more, form: asks(READS[s.read]) }), auth: s.auth, saved: !!s.key, lists: s.lists, list: s.list, columns: s.columns.map((c) => ({ key: c.key, name: c.name, type: c.type, choices: choicesOf(s, c) })), rows: rowsOf(s.id).slice(0, 6) });
  const asks = (r) => r && { name: r.name, ask: r.ask, hint: r.hint, start: r.start, more: r.more };
  const done = async (answer) => { save(); await changed(); return answer; };
  const without = (gone) => { mine.list = mine.list.filter((s) => !gone(s)); mine.uses = mine.uses.filter((u) => mine.list.some((s) => s.id === u.source)); for (const f of fs.readdirSync(dir)) if (!mine.list.some((s) => f === `${s.id}.json`)) fs.rmSync(path.join(dir, f), { force: true }); for (const id of kept.keys()) if (!mine.list.some((s) => s.id === id)) kept.delete(id); };

  return {
    view, rows,
    sync: () => mine.list.length ? sync() : null,
    own: () => Object.fromEntries(mine.list.map((s) => [s.id, { name: s.name, rows: true, source: true, fields: { ...Object.fromEntries(s.columns.map((c) => [c.key, c.name])), ...(s.kind === 'notion' && { _url: 'Page in Notion' }) }, types: { ...Object.fromEntries(s.columns.map((c) => [c.key, c.type])), ...(s.kind === 'notion' && { _url: 'url' }) } }])),
    // A widget can outlive its source, and then it is empty.
    data: (id) => mine.list.some((s) => s.id === id) ? rowsOf(id) : [],
    routes: {
      'GET /api/sources': view,
      'GET /api/sources/one': (_, q) => show(find(q.get('id'))),
      'POST /api/sources/notion': async ({ key }) => {
        const k = String(key ?? '').trim();
        need(/^[\x21-\x7e]{20,300}$/.test(k), 'That does not look like a Notion key. It starts with “ntn_”.');
        const me = await call('users/me', undefined, k);
        mine.notion = { key: k, name: text(me.bot?.workspace_name ?? me.name ?? 'Notion') };
        return done(view());
      },
      'GET /api/sources/notion': async () => (await pages('search', { filter: { property: 'object', value: 'data_source' }, sort: { timestamp: 'last_edited_time', direction: 'descending' } }, 300)).filter((s) => s.object === 'data_source' && !s.in_trash).map((s) => ({ id: s.id, name: nameOf(s) })),
      // What can be read from each connector. Reads with a form come first, then everything else it marks as only reading.
      'GET /api/sources/claude': async () => (await withClaude(await claude(), (c) => c.servers())).map((s) => {
        const known = Object.entries(READS).filter(([, r]) => r.like.test(s.name) && s.tools.includes(r.tool));
        return { from: s.name, name: s.name.replace('claude.ai ', ''), state: s.state, reads: [...known.map(([id, r]) => ({ id, ...asks(r) })), ...s.tools.map((t) => ({ id: t, name: t.replaceAll(/[_-]+/g, ' '), own: true }))] };
      }),
      'POST /api/sources/unnotion': () => { mine.notion = { key: '', name: '' }; without((s) => s.kind === 'notion'); return done(view()); },
      // Makes a source, or changes one when it gets an id. It is kept only when it can be read.
      'POST /api/sources/save': async ({ id, kind, name, from, text: csv, auth, key, list, read: what, ask, more }) => {
        const old = id ? find(id) : mine.list.find((s) => kind === 'notion' && s.from === from), s = old ? structuredClone(old) : { id: newId(), kind, columns: [], next: 1 };
        need(['notion', 'sheet', 'file', 'link', 'claude'].includes(s.kind), 'Bad request.');
        let table;
        if (s.kind === 'notion') s.from = from ?? s.from;
        else if (s.kind === 'file') {
          if (csv !== undefined || !old) { need(typeof csv === 'string' && csv.trim(), 'Choose a CSV file.'); s.from = text(from, 120) || 'A file'; table = short(fromText(csv, list)); }
        } else if (s.kind === 'claude') {
          if (!old) { need(text(from) && /^[\w.-]{1,120}$/.test(what ?? ''), 'Choose what to read.'); Object.assign(s, { from: text(from), read: what }); }
          if (ask !== undefined) s.ask = text(ask, 4000);
          if (more !== undefined) s.more = text(more, 100);
          const form = READS[s.read];
          need(!form?.ask || s.ask, `Fill in “${form?.ask}”.`);
          if (!form && s.ask) { let x; try { x = JSON.parse(s.ask); } catch { /* told below */ } need(isMap(x), 'The extra settings must be JSON, like {"query": "invoice"}.'); }
          if (typeof list === 'string') s.list = list;
        } else {
          const was = s.from && new URL(s.from).origin;
          if (from) {
            if (s.kind === 'sheet') s.from = sheetUrl(from);
            else { need(URL.canParse(from.trim()), 'That is not a web address.'); const u = new URL(from.trim()); need(!u.username && !u.password, 'Leave the name and password out of the address.'); u.hash = ''; origin(u.origin, port); s.from = u.href; }
          }
          need(s.from, 'Paste the address.');
          if (was && new URL(s.from).origin !== was) s.key = ''; // a key never goes to another place than the one it was typed in for
          if (auth || !s.auth) s.auth = cleanAuth(auth, 'The key');
          if (s.auth.type === 'none') s.key = '';
          if (text(key)) { need(/^[\x21-\x7e]{1,4000}$/.test(key.trim()), 'That does not look like a key. Copy it again without spaces.'); s.key = key.trim(); }
          need(s.auth.type === 'none' || s.key, 'Paste the key.');
          if (typeof list === 'string') s.list = list;
        }
        table ??= s.kind === 'file' ? null : await read(s);
        if (table) { need(table.columns.length, 'There are no columns in it.'); take(s, table); }
        if (s.kind !== 'notion') s.name = text(name, 60) || s.name || text(s.kind === 'file' ? s.from.replace(/\.\w+$/, '') : s.kind === 'sheet' ? 'Google Sheet' : s.kind === 'claude' ? `${s.from.replace('claude.ai ', '')}${READS[s.read]?.ask && s.read !== 'sheet' ? `: ${s.ask}` : ''}` : new URL(s.from).host, 60);
        if (old) need(mine.list.some((x) => x.id === s.id), 'That source is not here any more.');
        mine.list = old ? mine.list.map((x) => x.id === s.id ? s : x) : [...mine.list, s];
        return done(show(s));
      },
      'POST /api/sources/remove': ({ id }) => { find(id); without((s) => s.id === id); return done(view()); },
      'POST /api/sources/sync': async () => { await sync(true); return view(); },
      // Brand Deals: which column is what.
      'GET /api/sources/match': (_, q) => {
        const s = find(q.get('id')), to = q.get('to');
        need(Object.hasOwn(FIELDS, to), 'Bad request.');
        const now = mine.uses.find((u) => u.source === s.id && u.to === to), columns = show(s).columns;
        return { name: s.name, columns, fields: Object.entries(FIELDS[to]).map(([id, f]) => ({ id, name: f.name, must: !!f.must })), match: now ? Object.fromEntries(Object.entries(now.match).map(([k, c]) => [k, keyOf(s, c)])) : guess(to, s.columns), stages: { ...Object.fromEntries(columns.flatMap((c) => c.choices).map((c) => [c, guessStage(c)])), ...now?.stages } };
      },
      'POST /api/sources/use': ({ source, to, match = {}, stages = {} }) => {
        const s = find(source);
        need(Object.hasOwn(FIELDS, to), 'Bad request.');
        const picked = Object.fromEntries(Object.keys(FIELDS[to]).filter((k) => keyOf(s, match[k])).map((k) => [k, match[k]]));
        for (const [k, f] of Object.entries(FIELDS[to])) need(!f.must || picked[k], `Choose the column for “${f.name}”.`);
        mine.uses = [...mine.uses.filter((u) => u.source !== s.id || u.to !== to), { id: randomUUID(), source: s.id, to, match: picked, stages: Object.fromEntries(Object.entries(stages).filter(([, v]) => STAGES.includes(v)).slice(0, 200)) }];
        return done(view());
      },
      'POST /api/sources/unuse': ({ id }) => { mine.uses = mine.uses.filter((u) => u.id !== id); return done(view()); },
    },
  };
}
