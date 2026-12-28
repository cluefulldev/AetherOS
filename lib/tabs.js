// Aether tabs: a tab is a JSON file made of ready-made blocks and API requests. It holds no code, so nothing in it can run.
import { Bad, need } from './track.js';
import { OWN } from './own.js';

export const ID = /^[a-zA-Z][\w]{0,39}$/;
const BLOCKS = {
  heading: ['text'], text: ['text'], input: ['id'], button: ['label', 'run'], number: ['show'], progress: ['show', 'of'], audio: ['show'], image: [], video: ['show'],
  table: ['show', 'columns'], list: ['show', 'title'], chart: ['show', 'x', 'y'], chat: ['run', 'show'], code: ['show'], row: ['blocks'], panel: ['blocks'],
  part: ['part'], clock: [], countdown: ['date'], note: ['id'], checklist: ['id'], link: ['label', 'url'], data: ['id', 'columns', 'rows'],
};
const SOURCE = /^src_\w{1,20}$/; // rows from a source the person connected
const HOW = ['is', 'not', 'has', 'more', 'less', 'filled', 'empty'];
const CALC = ['last', 'sum', 'average', 'highest', 'lowest', 'count'];
const KINDS = ['text', 'long', 'number', 'slider', 'select', 'toggle', 'date', 'file'];
const BANNED = /^(host|origin|cookie|content-length|connection|transfer-encoding|proxy-.*|sec-.*)$/i;
export const COLUMNS = 12;
const isMap = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);

export function origin(base, port) {
  need(typeof base === 'string' && URL.canParse(base), `"${base}" is not a web address.`);
  const u = new URL(base), local = ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname);
  need(u.protocol === 'https:' || (local && u.protocol === 'http:'), `${base} must start with https://.`);
  // This app can run commands, so a tab must never be able to call it.
  need(!local || u.port !== String(port), 'A section cannot connect to Aether OS itself.');
  need(!u.username && !u.password && !u.search && !u.hash, `${base} must be a plain address without a key in it.`);
  return u.origin;
}

// How a service wants its key.
export function cleanAuth(auth, what) {
  const { type, name, prefix } = auth ?? { type: 'none' };
  need(['none', 'bearer', 'header', 'query'].includes(type), `${what}.type must be none, bearer, header or query.`);
  need(!['header', 'query'].includes(type) || (/^[\w-]{1,60}$/.test(name) && !BANNED.test(name)), `${what}.name is missing.`);
  return { type, name, prefix: typeof prefix === 'string' ? prefix.trim().slice(0, 30) : undefined };
}

// Checks a whole tab and returns only the parts the app knows. The messages also go back to the AI, so they say what to fix.
export function cleanTab(x, port) {
  need(isMap(x) && JSON.stringify(x).length < 200_000, 'A section must be one JSON object under 200 KB.');
  const text = (v, max, what, must = true) => { need(!must || (typeof v === 'string' && v.trim()), `${what} is missing.`); return typeof v === 'string' ? v.trim().slice(0, max) : undefined; };
  const apis = Object.create(null), actions = Object.create(null); // so that a name like "constructor" is not found by accident
  for (const [id, a] of Object.entries(x.apis ?? {})) {
    need(ID.test(id) && isMap(a), `apis.${id} needs a short name made of letters and digits.`);
    origin(a.base, port);
    const auth = cleanAuth(a.auth, `apis.${id}.auth`);
    const url = a.help?.url;
    need(!url || (URL.canParse(url) && url.startsWith('https://')), `apis.${id}.help.url must start with https://.`);
    apis[id] = { name: text(a.name, 60, `apis.${id}.name`), base: a.base.replace(/\/+$/, ''), auth, help: { url, text: text(a.help?.text, 500, '', false) } };
  }
  for (const [id, a] of Object.entries(x.actions ?? {})) {
    const at = `actions.${id}`;
    need(ID.test(id) && isMap(a), `${at} needs a short name made of letters and digits.`);
    const then = a.then === undefined ? undefined : text(a.then, 40, `${at}.then`);
    if (a.ask !== undefined) { actions[id] = { ask: text(a.ask, 10_000, `${at}.ask`), then }; continue; }
    if (a.own !== undefined) {
      need(typeof a.own === 'string' && (Object.hasOwn(OWN, a.own) || SOURCE.test(a.own)), `${at}.own must be one of: ${Object.keys(OWN).join(', ')}, or the id of a connected source.`);
      actions[id] = { own: a.own, auto: true, every: Math.max(30, Number(a.every) || 60), then };
      continue;
    }
    const method = String(a.method ?? 'GET').toUpperCase();
    need(apis[a.api], `${at}.api must name one of the apis.`);
    need(['GET', 'POST', 'PUT', 'PATCH', 'DELETE'].includes(method), `${at}.method is not known.`);
    need(typeof a.path === 'string' && a.path.startsWith('/'), `${at}.path must start with /.`);
    for (const k of ['query', 'headers']) need(a[k] === undefined || isMap(a[k]), `${at}.${k} must be an object.`);
    need(!Object.keys(a.headers ?? {}).some((h) => BANNED.test(h)), `${at}.headers has a header that is not allowed.`);
    need(!(a.auto || a.every) || method === 'GET', `${at}: only GET requests can run by themselves.`);
    need(a.every === undefined || a.every >= 10, `${at}.every must be at least 10 seconds.`);
    need(a.until === undefined || (typeof a.until.path === 'string' && Array.isArray(a.until.is)), `${at}.until needs path and is.`);
    actions[id] = { api: a.api, method, path: a.path, query: a.query, headers: a.headers, body: a.body, form: a.form === true, auto: a.auto === true || a.every !== undefined, every: a.every, until: a.until && { path: a.until.path, is: a.until.is }, then };
  }
  for (const [id, a] of Object.entries(actions)) need(a.then === undefined || (actions[a.then] && a.then !== id), `actions.${id}.then must name another action.`);
  // The person's own numbers stay on this computer: no request may carry them, also not by way of an AI step.
  const mine = new Set(Object.keys(actions).filter((id) => actions[id].own));
  const carries = (a) => [...JSON.stringify(a).matchAll(/\{\{\s*(\w+)/g)].find((m) => mine.has(m[1]))?.[1];
  for (let more = true; more;) { more = false; for (const [id, a] of Object.entries(actions)) if (a.ask !== undefined && !mine.has(id) && carries(a)) { mine.add(id); more = true; } }
  for (const [id, a] of Object.entries(actions)) need(!a.api || !carries(a), `actions.${id} would send “${carries(a)}” to a service. Aether's own numbers stay on this computer.`);
  // The address of a picture can hold anything, and showing it calls that address. So it may not come from an AI step that saw those numbers.
  const tells = (b) => { const k = (b.type === 'list' ? b.image && b.show : ['image', 'audio', 'video'].includes(b.type) && b.show); const id = k && String(k).split('.')[0]; return id && actions[id]?.ask !== undefined && mine.has(id); };
  const inputs = new Set();
  let count = 0;
  const blocks = (list, at, deep = 0) => {
    need(Array.isArray(list) && (list.length || !deep), `${at} must be a list of blocks.`);
    return list.map((b, i) => {
      const here = `${at}[${i}]`;
      need(isMap(b) && BLOCKS[b.type], `${here}.type must be one of: ${Object.keys(BLOCKS).join(', ')}.`);
      need(++count <= 150 && deep < 5, 'The section has too many blocks.');
      for (const k of BLOCKS[b.type]) need(b[k] !== undefined && b[k] !== '', `${here} (${b.type}) needs ${k}.`);
      if (b.run !== undefined) need(actions[b.run], `${here}.run must name one of the actions.`);
      for (const k of ['show', 'of', 'x', 'y', 'title', 'link', 'image', 'label', 'text', 'value', 'placeholder', 'name', 'url', 'date', 'calc']) need(b[k] === undefined || ['string', 'number', 'boolean'].includes(typeof b[k]), `${here}.${k} must be text.`);
      if (b.type === 'part') need(/^[\w-]{1,40}$/.test(b.part), `${here}.part is not known.`);
      if (b.type === 'image') need(b.url !== undefined || b.show, `${here} (image) needs show or url.`);
      need(!tells(b), `${here} would show a picture, sound or film from an AI step that saw Aether's own numbers. Those stay on this computer.`);
      if (b.type === 'link') need(URL.canParse(b.url) && /^https?:\/\//.test(b.url), `${here}.url must start with https://.`);
      if (b.type === 'countdown') need(!Number.isNaN(Date.parse(b.date)), `${here}.date must look like 2027-01-31.`);
      if (b.calc !== undefined) need(CALC.includes(b.calc) && (b.calc === 'count' || b.y), `${here}.calc must be one of: ${CALC.join(', ')}, and needs y.`);
      if (b.only !== undefined) need(Array.isArray(b.only) && b.only.length <= 10 && b.only.every((o) => typeof o?.show === 'string' && HOW.includes(o.how) && ['string', 'number', 'undefined'].includes(typeof o.value)), `${here}.only must be a list of { show, how, value }, and how is one of: ${HOW.join(', ')}.`);
      if (b.sort !== undefined) need(typeof b.sort?.show === 'string', `${here}.sort needs show.`);
      if (b.most !== undefined) need(Number.isInteger(b.most) && b.most > 0, `${here}.most must be a whole number.`);
      if (b.type === 'data') {
        const { columns: c, rows } = b;
        need(Array.isArray(c) && c.length && c.length <= 30 && c.every((x) => typeof x?.label === 'string' && /^\w{1,30}$/.test(x.show)) && new Set(c.map((x) => x.show)).size === c.length, `${here}.columns needs label and its own short show in each column.`);
        need(Array.isArray(rows) && rows.length <= 2000 && rows.every(isMap), `${here}.rows must be a list of up to 2000 objects.`);
        const cell = (v) => typeof v === 'number' ? v : v === undefined || v === null ? '' : String(v).slice(0, 500);
        b = { ...b, columns: c.map((x) => ({ label: x.label.slice(0, 60), show: x.show })), rows: rows.map((r) => Object.fromEntries(c.map(({ show }) => [show, cell(r[show])]))) };
      }
      if (['note', 'checklist', 'data'].includes(b.type)) { need(ID.test(b.id) && !actions[b.id] && !inputs.has(b.id), `${here}.id must be a name that nothing else uses.`); inputs.add(b.id); }
      if (b.at !== undefined) {
        const whole = (n, low, high) => Number.isInteger(n) && n >= low && n <= high;
        need(!deep && isMap(b.at) && whole(b.at.w, 1, COLUMNS) && whole(b.at.x, 0, COLUMNS - b.at.w) && whole(b.at.y, 0, 2000) && whole(b.at.h, 1, 60), `${here}.at must be { x, y, w, h } in whole cells, inside ${COLUMNS} columns, and only on the outer blocks.`);
        b = { ...b, at: { x: b.at.x, y: b.at.y, w: b.at.w, h: b.at.h } };
      }
      if (b.type === 'input') {
        need(ID.test(b.id) && !actions[b.id] && !inputs.has(b.id), `${here}.id must be a name that nothing else uses.`);
        inputs.add(b.id);
        need(KINDS.includes(b.kind ?? 'text'), `${here}.kind must be one of: ${KINDS.join(', ')}.`);
        need(b.kind !== 'select' || Array.isArray(b.options) || typeof b.options?.show === 'string', `${here}.options must be a list, or { show, value, label }.`);
      }
      if (b.type === 'table') need(Array.isArray(b.columns) && b.columns.every((c) => typeof c?.label === 'string' && typeof c.show === 'string'), `${here}.columns needs label and show in each column.`);
      return b.blocks ? { ...b, blocks: blocks(b.blocks, `${here}.blocks`, deep + 1) } : b;
    });
  };
  const tab = { name: text(x.name, 40, 'name'), about: text(x.about, 200, '', false) ?? '', apis, actions, blocks: blocks(x.blocks, 'blocks') };
  // Every {{name}} and show must lead somewhere, or the tab would look fine and do nothing.
  const known = new Set([...inputs, ...Object.keys(actions), 'message', 'messages']);
  const used = [...JSON.stringify(tab.actions).matchAll(/\{\{\s*(\w+)/g), ...JSON.stringify(tab.blocks).matchAll(/\{\{\s*(\w+)/g)].map((m) => m[1]);
  const shows = (list) => list.flatMap((b) => [...(typeof b.show === 'string' ? [b.show] : []), ...(typeof b.of === 'string' ? [b.of] : []), ...(b.options?.show ? [b.options.show] : []), ...(b.blocks ? shows(b.blocks) : [])]).map((s) => s.split('.')[0]);
  for (const n of [...used, ...shows(tab.blocks)]) need(known.has(n), `"${n}" is used but is not the id of an input or an action.`);
  return tab;
}

export const pick = (from, path) => String(path).split('.').filter(Boolean).reduce((x, k) => x?.[k], from);
// "{{size}}" alone keeps its type, so numbers stay numbers. Inside other text it becomes text.
export function fill(x, values, encode = (s) => s) {
  if (Array.isArray(x)) return x.map((v) => fill(v, values, encode)).filter((v) => v !== undefined);
  if (isMap(x)) return Object.fromEntries(Object.entries(x).map(([k, v]) => [k, fill(v, values, encode)]).filter(([, v]) => v !== undefined));
  if (typeof x !== 'string') return x;
  const whole = x.match(/^\{\{\s*([\w.]+)\s*\}\}$/);
  if (whole && encode('/') === '/') { const v = pick(values, whole[1]); return v === '' ? undefined : v; }
  return x.replace(/\{\{\s*([\w.]+)\s*\}\}/g, (_, k) => { const v = pick(values, k) ?? ''; return encode(typeof v === 'object' ? JSON.stringify(v) : String(v)); });
}

// The inputs an action cannot do without: those in its address, and those marked as required.
export function missing(tab, action, values) {
  const all = (list) => list.flatMap((b) => b.blocks ? all(b.blocks) : b.type === 'input' ? [b] : []);
  const names = (x) => [...(JSON.stringify(x ?? '')).matchAll(/\{\{\s*(\w+)/g)].map((m) => m[1]);
  const path = names(action.path), any = names(action);
  return all(tab.blocks).filter((b) => (path.includes(b.id) || (b.required && any.includes(b.id))) && [undefined, null, ''].includes(values[b.id])).map((b) => b.label ?? b.id);
}
const isFile = (v) => v?.data instanceof Uint8Array;
// Sends one request. key is the secret for this service, and it goes to that service only.
export async function send(api, action, values, key) {
  const base = new URL(api.base), url = new URL(api.base + fill(action.path, values, encodeURIComponent));
  need(url.origin === base.origin, 'That request would leave the connected service.');
  for (const [k, v] of Object.entries(fill(action.query ?? {}, values))) url.searchParams.set(k, typeof v === 'object' ? JSON.stringify(v) : v);
  const headers = Object.fromEntries(Object.entries(fill(action.headers ?? {}, values)).map(([k, v]) => [k, String(v)]));
  if (key) {
    if (api.auth.type === 'bearer') headers.authorization = `Bearer ${key}`;
    if (api.auth.type === 'header') headers[api.auth.name] = `${api.auth.prefix ? `${api.auth.prefix} ` : ''}${key}`;
    if (api.auth.type === 'query') url.searchParams.set(api.auth.name, key);
  }
  let body;
  if (action.body !== undefined && action.method !== 'GET') {
    const filled = fill(action.body, values);
    if (action.form) {
      body = new FormData();
      for (const [k, v] of Object.entries(filled)) isFile(v) ? body.append(k, new Blob([v.data], { type: v.type }), v.name) : body.append(k, typeof v === 'object' ? JSON.stringify(v) : String(v));
    } else if (isFile(filled)) { body = filled.data; headers['content-type'] ??= filled.type; }
    else { body = JSON.stringify(filled); headers['content-type'] ??= 'application/json'; }
  }
  const once = async () => {
    let r, at = url, options = { method: action.method, headers, body, redirect: 'manual', signal: AbortSignal.timeout(180_000) };
    for (let hops = 0; ; hops++) {
      try { r = await fetch(at, options); } catch (e) { throw new Bad(e.name === 'TimeoutError' ? `${api.name} took too long.` : `${api.name} did not answer.`); }
      const to = r.headers.get('location');
      if (r.status < 300 || r.status > 399 || !to) break;
      at = new URL(to, at);
      need(hops < 4 && at.protocol === 'https:' && !/^(localhost|127\.|\[)/.test(at.hostname), `${api.name} sent this request somewhere it may not go.`);
      // Files often live on another server. The key and the content never go there.
      options = { method: 'GET', headers: {}, redirect: 'manual', signal: options.signal };
    }
    const type = (r.headers.get('content-type') ?? '').split(';')[0].trim(), data = Buffer.from(await r.arrayBuffer());
    need(data.length < 2e8, 'The answer is too large.');
    let json;
    if (/json/.test(type) || !type) try { json = JSON.parse(data); } catch { /* shown as text */ }
    if (!r.ok) {
      const said = json?.error?.message ?? json?.detail?.message ?? json?.message ?? json?.detail ?? json?.error ?? (/^text\/plain/.test(type) ? String(data) : '');
      throw Object.assign(new Bad(`${api.name} said no (${r.status}). ${typeof said === 'string' ? said.slice(0, 300) : JSON.stringify(said).slice(0, 300)}`), { status: r.status });
    }
    return json !== undefined ? json : /^(audio|image|video)\//.test(type) || type === 'application/octet-stream' ? { data, type, name: `result.${{ 'audio/mpeg': 'mp3', 'image/jpeg': 'jpg' }[type] ?? type.split('/')[1]}` } : data.toString();
  };
  for (const end = Date.now() + 300_000; ;) {
    const result = await once();
    if (!action.until || action.until.is.includes(pick(result, action.until.path))) return result;
    need(Date.now() < end, `${api.name} is still not done after five minutes.`);
    await new Promise((r) => setTimeout(r, 2500));
  }
}

// The AI sometimes adds words or a code fence around the JSON.
export function readTab(answer, port) {
  const from = answer.indexOf('{'), to = answer.lastIndexOf('}');
  need(from >= 0 && to > from, 'The answer has no JSON object in it.');
  let x;
  try { x = JSON.parse(answer.slice(from, to + 1)); } catch (e) { throw new Bad(`The JSON is not valid: ${e.message}`); }
  if (typeof x.cannot === 'string') throw Object.assign(new Bad(x.cannot.slice(0, 500)), { final: true });
  return cleanTab(x, port);
}
