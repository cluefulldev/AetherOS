// Editing one of the person's own tabs by hand: a gallery of widgets, a grid to arrange them on, and settings for each one.
// It changes the same JSON that Aether writes when somebody asks for a tab, so both can change what the other made.
import { $, api, esc, guard, toast } from './app.js';
import { CALC, HOW, narrow } from './data.js';
import { preview, sourcesBox } from './sources.js';

const COLUMNS = 12, ROW = 44, GAP = 12;
let own; // Aether's own numbers and the person's sources, as the server describes them
const WORDS = ['day', 'month', 'name', 'platform', 'brand', 'stage', 'contact', 'text', 'status', 'kind'];

// ---------- the grid ----------
const hit = (a, b) => a !== b && a.at.x < b.at.x + b.at.w && b.at.x < a.at.x + a.at.w && a.at.y < b.at.y + b.at.h && b.at.y < a.at.y + a.at.h;
const order = (a, b) => a.at.y - b.at.y || a.at.x - b.at.x;
// Widgets that are in the way of the moved one go down until nothing overlaps.
export function settle(list, moved) {
  const done = moved ? [moved] : [];
  for (const b of list.filter((b) => b !== moved).sort(order)) {
    for (let other; (other = done.find((d) => hit(d, b)));) b.at.y = other.at.y + other.at.h;
    done.push(b);
  }
}
const bottom = (list) => Math.max(0, ...list.filter((b) => b.at).map((b) => b.at.y + b.at.h));
export function freePlace(list, w, h) {
  for (let y = 0; ; y++) for (let x = 0; x <= COLUMNS - w; x++) if (!list.some((b) => hit({ at: { x, y, w, h } }, b))) return { x, y, w, h };
}
// Gives every block a place. tall(block) says how high one without a place is now, in pixels.
export function arrange(blocks, tall = () => 180) {
  for (const b of blocks) b.at ??= { x: 0, y: bottom(blocks), w: COLUMNS, h: Math.min(60, Math.max(1, Math.ceil((tall(b) + GAP) / (ROW + GAP)))) };
}
export const inOrder = (blocks) => blocks.some((b) => b.at) ? [...blocks].sort((a, b) => a.at && b.at ? order(a, b) : !!b.at - !!a.at) : blocks;
export const placeOn = (d, at) => { d.style.gridArea = at ? `${at.y + 1} / ${at.x + 1} / span ${at.h} / span ${at.w}` : `auto / 1 / span 4 / span ${COLUMNS}`; };

// ---------- the gallery ----------
const show = (source, more) => ({ source, ...more });
const GALLERY = {
  'Show data': {
    big: ['Big number', 'With its own graph, for active users, sales or anything else', 6, 5, show('gameDays', { type: 'number', label: 'Players', y: 'playing', x: 'day', calc: 'last', trend: true })],
    data: ['Data set', 'Your own table. Type, paste or import, and let graphs use it', 6, 6, { type: 'data', name: 'My data', columns: [{ label: 'Day', show: 'c1' }, { label: 'Number', show: 'c2' }], rows: [1, 2, 3].map(() => ({ c1: '', c2: '' })) }],
    number: ['Number', 'One big number', 3, 2, show('totals', { type: 'number', label: 'Followers', field: 'followers' })],
    progress: ['Progress', 'How close you are', 4, 2, show('totals', { type: 'progress', label: 'Followers', field: 'followers', of: 10000 })],
    line: ['Line graph', 'Scales by itself', 6, 5, show('socialDays', { type: 'chart', name: 'Followers', x: 'day', y: 'followers', kind: 'line' })],
    bar: ['Bar graph', 'Compare months or games', 6, 5, show('moneyMonths', { type: 'chart', name: 'Income', x: 'month', y: 'income', kind: 'bar' })],
    table: ['Table', 'Rows and columns', 6, 5, show('games', { type: 'table', name: 'My games', columns: ['name', 'playing', 'visits'] })],
    list: ['List', 'Short lines', 4, 5, show('ideas', { type: 'list', name: 'My ideas', title: 'text', text: 'day' })],
    service: ['Notion, Sheets, any API', 'Or a CSV file, as a table, graph or number', 6, 5, null],
  },
  'Ready-made': {
    players: ['Playing now', 'All your games', 3, 2, show('totals', { type: 'number', label: 'Playing now', field: 'playing' })],
    profit: ['Profit', 'This month', 3, 2, show('totals', { type: 'number', label: 'Profit this month', field: 'profit', format: 'money' })],
    todos: ['To-dos left', 'In all projects', 3, 2, show('totals', { type: 'number', label: 'To-dos left', field: 'open' })],
    views: ['Views', 'Day by day', 6, 5, show('socialDays', { type: 'chart', name: 'Views', x: 'day', y: 'views', kind: 'line' })],
    aiuse: ['AI use', 'Cost day by day', 6, 5, show('usageDays', { type: 'chart', name: 'Claude and Codex at normal prices', x: 'day', y: 'cost', kind: 'bar' })],
    accounts: ['Accounts', 'Followers for each one', 6, 4, show('socials', { type: 'table', name: 'My accounts', columns: ['name', 'followers', 'views'] })],
    brands: ['Brand deals', 'Who, stage and amount', 6, 4, show('deals', { type: 'table', name: 'Brand deals', columns: ['brand', 'stage', 'amount'] })],
    projects: ['Projects', 'And what is left', 4, 4, show('projects', { type: 'table', name: 'Projects', columns: ['name', 'status', 'open'] })],
    goals: ['Goals', 'All of them', 4, 4, show('goals', { type: 'table', name: 'Goals', columns: ['name', 'now', 'part'] })],
    upnext: ['Up next', 'From your calendar', 4, 4, show('events', { type: 'list', name: 'Up next', title: 'title', text: 'when' })],
    running: ['Running now', 'Claude, Codex, terminals', 4, 4, show('sessions', { type: 'list', name: 'Running now', title: 'name', text: 'status' })],
  },
  Write: {
    heading: ['Heading', 'A title', 12, 1, { type: 'heading', text: 'My heading' }],
    text: ['Text', 'With simple formatting', 4, 3, { type: 'text', text: 'Write something here. **Two stars** make it bold.' }],
    note: ['Note', 'Type in it any time', 4, 4, { type: 'note', name: 'Note' }],
    checklist: ['Checklist', 'Tick things off', 4, 5, { type: 'checklist', name: 'To do' }],
  },
  More: {
    clock: ['Clock', 'Time and date', 3, 2, { type: 'clock' }],
    countdown: ['Countdown', 'Days until something', 3, 2, { type: 'countdown', label: 'Launch' }],
    picture: ['Picture', 'From a web address', 4, 5, { type: 'image', url: '' }],
    link: ['Link', 'Opens a website', 3, 1, { type: 'link', label: 'GitHub', url: 'https://github.com' }],
    chat: ['AI chat', 'Claude or Codex', 5, 7, { type: 'chat', name: 'Ask AI' }],
  },
};
const WIDE = ['big', 'data', 'line', 'service', 'chat']; // shown as a wide tile
const LINE = '<svg viewBox="0 0 24 18" width="26" height="19" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"><path d="M2 14l6-6 5 4 9-9"/></svg>';
const ICONS = { big: '<svg viewBox="0 0 60 26" width="60" height="26"><text y="15" font-size="17" font-weight="600" fill="currentColor">1.2K</text><path d="M0 25l14-3 12 1 14-6 20-7" fill="none" stroke="currentColor" stroke-width="2" opacity=".6"/></svg>', data: '<svg viewBox="0 0 30 22" width="34" height="25" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="1" y="1" width="28" height="20" rx="3"/><path d="M1 8h28M1 14.500h28M11 1v20M20 1v20"/></svg>', number: '42', progress: '<svg viewBox="0 0 24 18" width="26" height="19"><rect y="6" width="24" height="6" rx="3" fill="currentColor" opacity=".3"/><rect y="6" width="15" height="6" rx="3" fill="currentColor"/></svg>', line: LINE, bar: '▥', table: '▦', list: '☰', service: '＋', players: '●', profit: '$', todos: '☑', views: LINE, aiuse: '▥', accounts: '▦', brands: '▦', projects: '▦', goals: '◎', running: '▶', heading: 'H', text: 'T', note: '✎', checklist: '☑', clock: '◷', countdown: '⧗', picture: '▣', link: '↗', chat: '◍' };

const names = (spec) => new Set([...Object.keys(spec.actions), ...Object.keys(spec.apis), ...JSON.stringify(spec.blocks).matchAll(/"id":"(\w+)"/g)].map((x) => Array.isArray(x) ? x[1] : x));
const freeName = (spec, base) => { const used = names(spec); let n = base; for (let i = 2; used.has(n); i++) n = `${base}${i}`; return n; };
// The action that brings one of Aether's own sources, made the first time it is needed.
function source(spec, name) {
  const found = Object.entries(spec.actions).find(([, a]) => a.own === name)?.[0];
  if (found) return found;
  const id = freeName(spec, name);
  spec.actions[id] = { own: name, auto: true, every: 60 };
  return id;
}
const plainFormat = (k) => ['income', 'spending', 'profit', 'profitAll', 'earned', 'amount', 'cost'].includes(k) ? 'money' : WORDS.includes(k) ? undefined : k === 'part' ? 'percent' : 'number';
const formatOf = (from, k) => own[from].source ? { number: 'number', money: 'money' }[own[from].types[k]] : plainFormat(k);
const column = (from, k) => ({ label: from.fields[k], show: k, format: plainFormat(k) });
export function makeWidget(spec, key) {
  const [, , w, h, plan] = Object.values(GALLERY).find((g) => g[key])[key], { source: from, field, ...b } = structuredClone(plan);
  if (from) {
    const id = source(spec, from);
    b.show = field ? `${id}.${field}` : id;
    if (b.columns) b.columns = b.columns.map((k) => column(own[from], k));
  }
  if (['note', 'checklist', 'data'].includes(b.type)) b.id = freeName(spec, b.type);
  if (b.type === 'countdown') b.date = new Date(Date.now() + 30 * 86_400_000).toLocaleDateString('sv');
  if (b.type === 'chat') { const id = freeName(spec, 'chat'); spec.actions[id] = { ask: 'This is a conversation as JSON. Answer the last message.\n{{messages}}' }; Object.assign(b, { run: id, show: id }); }
  return { ...b, at: { x: 0, y: 0, w, h } };
}
// Actions that nothing uses any more go away with their widget. What a service sends stays, so another widget can use it.
export function tidy(spec) {
  const blocks = JSON.stringify(spec.blocks), rest = (id) => JSON.stringify(Object.entries(spec.actions).filter(([k]) => k !== id));
  for (const [id, a] of Object.entries(spec.actions)) if ((a.own || a.ask !== undefined) && !new RegExp(`"${id}[".]|\\{\\{\\s*${id}\\b`).test(blocks + rest(id))) delete spec.actions[id];
}

// ---------- what a service sent ----------
const isMap = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
function walk(x, path, found, deep = 0) {
  if (Array.isArray(x)) { if (x.some(isMap)) found.rows.push(path); if (deep < 5 && x.length) walk(x[0], `${path}.0`, found, deep + 1); }
  else if (isMap(x)) { if (deep < 5 && !x.file) for (const [k, v] of Object.entries(x).slice(0, 60)) if (/^\w+$/.test(k)) walk(v, `${path}.${k}`, found, deep + 1); }
  else if (x !== null && x !== undefined && found.values.length < 200) found.values.push([path, x]);
  return found;
}

// ---------- editing ----------
// tab: { el, spec, results, at(path), save(spec), redraw(), places } from the page. Returns { mark, stop }.
export async function edit(tab) {
  own = await api('own');
  const { el } = tab, grid = $('#blocks', el), side = $('#widgets', el);
  let chosen = null;
  const commit = guard(async () => { tidy(tab.spec); await tab.save(); mark(); });
  const boxOf = (b) => [...tab.places].find(([, x]) => x === b)?.[0];
  function mark() {
    grid.style.minHeight = `${(bottom(tab.spec.blocks) + 4) * (ROW + GAP)}px`;
    for (const d of grid.children) {
      const b = tab.outer.get(d);
      if (!b) continue;
      d.tabIndex = 0;
      d.setAttribute('aria-label', `${b.name ?? b.label ?? b.title ?? b.type} widget. Arrow keys move it, Shift and arrow keys resize it, Delete removes it.`);
      d.classList.toggle('chosen', b === chosen);
      if (!$('.size', d)) d.insertAdjacentHTML('beforeend', '<i class="size"></i>');
    }
  }
  const elementOf = (b) => [...tab.outer].find(([, x]) => x === b)?.[0];
  const choose = (b) => { chosen = b; mark(); draw(); };
  const drop = (b) => {
    if (b.type === 'data' && new RegExp(`"(show|of)":"${b.id}[".]|\\{\\{\\s*${b.id}\\b`).test(JSON.stringify([tab.spec.actions, tab.spec.blocks]))) return toast('Another widget uses this data set. Change or remove that one first.');
    tab.spec.blocks.splice(tab.spec.blocks.indexOf(b), 1); choose(null); commit(); };

  // ----- moving and resizing -----
  const cell = () => ({ w: (grid.clientWidth + GAP) / COLUMNS, h: ROW + GAP });
  // Follows the pointer. change(dx, dy) is in cells; start holds every place from before, so widgets move back when the way is free again.
  function follow(e, b, how, done) {
    const resize = how === 'resize', fresh = how === 'new'; // a new one is held near its top left corner
    const c = cell(), from = [e.clientX, e.clientY + el.firstChild.scrollTop], before = new Map(tab.spec.blocks.map((x) => [x, { ...x.at }])), start = { ...b.at };
    let last = '', at = [e.clientX, e.clientY];
    const update = () => {
      const r = grid.getBoundingClientRect();
      const dx = fresh ? Math.floor((at[0] - r.left) / c.w) - start.x : Math.round((at[0] - from[0]) / c.w), dy = fresh ? Math.floor((at[1] - r.top) / c.h) - start.y : Math.round((at[1] + el.firstChild.scrollTop - from[1]) / c.h);
      if (last === `${dx} ${dy}`) return;
      last = `${dx} ${dy}`;
      for (const [x, p] of before) x.at = { ...p };
      b.at = resize ? { ...start, w: Math.min(COLUMNS - start.x, Math.max(1, start.w + dx)), h: Math.min(60, Math.max(1, start.h + dy)) } : { ...start, x: Math.min(COLUMNS - start.w, Math.max(0, start.x + dx)), y: Math.max(0, start.y + dy) };
      settle(tab.spec.blocks, b);
      for (const [d, x] of tab.outer) placeOn(d, x.at);
      grid.style.minHeight = `${(bottom(tab.spec.blocks) + 4) * c.h}px`;
      if (resize) tab.redraw();
    };
    const scroll = setInterval(() => { const r = el.firstChild.getBoundingClientRect(), by = at[1] > r.bottom - 110 ? 14 : at[1] < r.top + 40 ? -14 : 0; if (by) { el.firstChild.scrollBy(0, by); update(); } }, 30);
    const move = (e) => { at = [e.clientX, e.clientY]; update(); };
    const end = (e) => {
      clearInterval(scroll);
      for (const [k, f] of [['pointermove', move], ['pointerup', end], ['pointercancel', end], ['keydown', esc2]]) removeEventListener(k, f, true);
      document.body.classList.remove('dragging');
      const cancelled = e.type !== 'pointerup';
      if (cancelled) { for (const [x, p] of before) x.at = p; for (const [d, x] of tab.outer) placeOn(d, x.at); }
      done(!cancelled && last !== '' && last !== '0 0', cancelled, e);
    };
    const esc2 = (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); end(e); } };
    document.body.classList.add('dragging');
    if (fresh) update();
    for (const [k, f] of [['pointermove', move], ['pointerup', end], ['pointercancel', end], ['keydown', esc2]]) addEventListener(k, f, true);
  }
  grid.onpointerdown = (e) => {
    const d = e.target.closest('#blocks > *'), b = tab.outer.get(d);
    if (!b || e.button) return;
    e.preventDefault();
    d.focus({ preventScroll: true });
    d.classList.add('held');
    follow(e, b, e.target.classList.contains('size') ? 'resize' : 'move', (moved) => { d.classList.remove('held'); if (moved) commit(); choose(b); });
  };
  grid.onkeydown = (e) => {
    const b = tab.outer.get(e.target), by = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (!b) return;
    if (['Delete', 'Backspace'].includes(e.key)) { e.preventDefault(); return drop(b); }
    if (e.key === 'Enter') { e.preventDefault(); return choose(b); }
    if (!by) return;
    e.preventDefault();
    const { x, y, w, h } = b.at;
    b.at = e.shiftKey ? { x, y, w: Math.min(COLUMNS - x, Math.max(1, w + by[0])), h: Math.min(60, Math.max(1, h + by[1])) } : { x: Math.min(COLUMNS - w, Math.max(0, x + by[0])), y: Math.max(0, y + by[1]), w, h };
    settle(tab.spec.blocks, b);
    Promise.resolve(commit()).then(() => elementOf(b)?.focus());
  };

  // ----- the gallery -----
  const add = (key, at) => {
    const b = makeWidget(tab.spec, key);
    b.at = at ?? freePlace(tab.spec.blocks, b.at.w, b.at.h);
    tab.spec.blocks.push(b);
    return b;
  };
  const gallery = () => {
    side.innerHTML = `<h2>Widgets</h2><p class="dim small">Drag one onto the section, or click it.</p><input id="find" type="search" placeholder="Find a widget" aria-label="Find a widget">${Object.entries(GALLERY).map(([title, items]) => `<section><h3>${title}</h3><div class="gallery-grid">${Object.entries(items).map(([k, [label, hint]]) => `<button data-add="${k}" title="${hint}" ${WIDE.includes(k) ? 'class="wide2"' : ''}><span class="face"><i>${ICONS[k]}</i>${WIDE.includes(k) ? `<span class="dim">${hint}</span>` : ''}</span><b>${label}</b></button>`).join('')}</div></section>`).join('')}<p class="dim small">Need a button, a form or something special? Say it at the top.</p>`;
    $('#find', side).oninput = (e) => { const q = e.target.value.trim().toLowerCase(); for (const b of side.querySelectorAll('[data-add]')) b.hidden = !b.textContent.toLowerCase().includes(q); for (const s of side.querySelectorAll('section')) s.hidden = !$('[data-add]:not([hidden])', s); };
  };
  const press = guard(async (key) => { if (key === 'service') return connectNew(); const b = add(key); await commit(); choose(b); elementOf(b)?.scrollIntoView({ block: 'nearest' }); });
  let dragged = false; // the release at the end of a drag is not a click
  side.onpointerdown = (e) => {
    const button = e.target.closest('[data-add]');
    dragged = false;
    if (!button || e.button || button.dataset.add === 'service') return;
    const from = [e.clientX, e.clientY];
    let going = false;
    const stop = () => { removeEventListener('pointermove', move, true); removeEventListener('pointerup', stop, true); };
    const move = (e) => {
      if (going || Math.hypot(e.clientX - from[0], e.clientY - from[1]) < 6) return;
      going = true;
      stop();
      const b = add(button.dataset.add), d = document.createElement('div');
      d.className = 'block panel held';
      d.innerHTML = `<b>${button.querySelector('b').textContent}</b>`;
      grid.append(d);
      tab.outer.set(d, b);
      placeOn(d, b.at);
      dragged = true;
      follow(e, b, 'new', (_, cancelled, e) => {
        const r = grid.getBoundingClientRect();
        if (cancelled || e.clientX > r.right + 20) { tab.spec.blocks.splice(tab.spec.blocks.indexOf(b), 1); tidy(tab.spec); tab.redraw(true); mark(); return; }
        settle(tab.spec.blocks, b);
        Promise.resolve(commit()).then(() => choose(b));
      });
    };
    addEventListener('pointermove', move, true);
    addEventListener('pointerup', stop, true);
  };

  // ----- settings of one widget -----
  const options = (list, now) => list.map(([v, l]) => `<option value="${esc(v)}" ${String(v) === String(now ?? '') ? 'selected' : ''}>${esc(l)}</option>`).join('');
  const field = (label, inner) => `<label class="field"><span class="dim">${label}</span>${inner}</label>`;
  const line = (label, k, b, more = '') => field(label, `<input data-k="${k}" value="${esc(b[k])}" ${more}>`);
  const services = () => Object.entries(tab.spec.actions).filter(([, a]) => a.api);
  const found = () => services().reduce((all, [id]) => walk(tab.results()[id], id, all), { rows: [], values: [] });
  const serviceName = (path) => { const [id, ...rest] = path.split('.'), set = sets().find((x) => x.id === id); if (set) return set.name || 'My data'; return `${tab.spec.apis[tab.spec.actions[id].api].name}${rest.length ? `: ${rest.join(' › ')}` : ''}`; };
  const sets = () => tab.spec.blocks.filter((x) => x.type === 'data');
  const rowSource = (b) => { const a = tab.spec.actions[String(b.show).split('.')[0]]; return a?.own ? `own:${a.own}` : `at:${b.show}`; };
  const fieldsOf = (b) => {
    const a = tab.spec.actions[String(b.show).split('.')[0]];
    if (a?.own && !own[a.own]) return []; // the source was removed
    if (a?.own) { const s = own[a.own], first = s.source && tab.at(b.show); return Object.entries(s.fields).map(([k, l]) => [k, l, s.source ? ['number', 'money'].includes(s.types[k]) || (Array.isArray(first) && typeof first.find((r) => r[k] !== '')?.[k] === 'number') : !WORDS.includes(k)]); }
    const set = sets().find((x) => x.id === b.show);
    if (set) return set.columns.map((c) => { const full = set.rows.map((r) => r[c.show]).filter((x) => x !== ''); return [c.show, c.label, full.length ? full.some((x) => typeof x === 'number') : !/day|date|month|time|name/i.test(c.label)]; });
    const row = tab.at(b.show)?.find?.(isMap);
    return row ? walk(row, '', { rows: [], values: [] }).values.map(([p, x]) => [p.slice(1), p.slice(1).replaceAll('.', ' › '), Number.isFinite(Number(x)) && x !== '' && typeof x !== 'boolean']) : [];
  };
  const rowLists = () => [...sets().map((x) => [`at:${x.id}`, serviceName(x.id)]), ...Object.entries(own).filter(([, s]) => s.rows).sort(([, x], [, y]) => !!y.source - !!x.source).map(([k, s]) => [`own:${k}`, s.name]), ...found().rows.map((p) => [`at:${p}`, serviceName(p)])];
  const rowsPicker = (b) => {
    const list = rowLists(), now = rowSource(b);
    if (!list.some(([k]) => k === now)) list.push([now, now.startsWith('own:src_') ? 'A source that was removed' : 'What it shows now']);
    return field('Data', `<select data-rows>${options(list, now)}<option value="new">Connect something new…</option></select>`);
  };
  const valuePicker = (b) => {
    const totals = Object.entries(tab.spec.actions).find(([, a]) => a.own === 'totals')?.[0] ?? 'totals';
    const list = [...Object.entries(own.totals.fields).map(([k, l]) => [`${totals}.${k}`, l]), ...found().values.map(([p, x]) => [p, `${serviceName(p)} (${String(x).slice(0, 20)})`]), ...rowLists().map(([k, l]) => [`rows:${k}`, `From a list: ${l}`])], now = b.calc ? `rows:${rowSource(b)}` : b.show;
    if (!list.some(([k]) => k === now)) list.push([now, 'What it shows now']);
    return field('Data', `<select data-value>${options(list, now)}<option value="new">Connect something new…</option></select>`) + (b.calc ? pickField('Number', 'y', b, true) + field('Which one', `<select data-k="calc">${options(Object.entries(CALC), b.calc)}</select>`) + (b.type === 'number' ? `<label class="check"><input type="checkbox" data-k="trend" ${b.trend ? 'checked' : ''}> Show a small graph</label>` : '') : '');
  };
  const pickField = (label, k, b, numbers = false, none = false) => { const list = fieldsOf(b).filter(([, , n]) => !numbers || n).map(([v, l]) => [v, l]); if (b[k] && !list.some(([v]) => v === b[k])) list.push([b[k], b[k]]); return field(label, `<select data-k="${k}">${options(none ? [['', 'Nothing'], ...list] : list, b[k])}</select>`); };
  const FORMATS = [['number', 'Number'], ['money', 'Dollars'], ['percent', 'Percent']];
  const SHOWS = {
    chart: (b) => pickField('Number to draw', 'y', b, true) + pickField('Along the bottom', 'x', b) + field('Rows with the same name', `<select data-k="calc">${options([['', 'Draw each one'], ['sum', 'Add them up'], ['average', 'Take the average'], ['count', 'Count them']], b.calc)}</select>`),
    list: (b) => pickField('First line', 'title', b) + pickField('Second line', 'text', b, false, true) + pickField('Opens this address', 'link', b, false, true),
  };
  const FORM = {
    heading: (b) => line('Text', 'text', b),
    data: () => '<p class="dim small">Press Done, then type in it, paste cells from a spreadsheet, or import a CSV file. Any graph, table or number on this tab can use it: pick its name under Data.</p>',
    text: (b) => field('Text', `<textarea data-k="text" rows="8">${esc(b.text)}</textarea>`),
    number: (b) => line('Label', 'label', b) + valuePicker(b) + field('Shown as', `<select data-k="format">${options(FORMATS, b.format)}</select>`),
    progress: (b) => line('Label', 'label', b) + valuePicker(b) + (typeof b.of === 'string' && !/^\d+$/.test(b.of) ? '' : line('Target', 'of', b, 'type="number" min="1" step="any"')),
    chart: (b) => rowsPicker(b) + SHOWS.chart(b) + field('Kind', `<select data-k="kind">${options([['line', 'Line'], ['bar', 'Bars']], b.kind)}</select>`),
    table: (b) => rowsPicker(b) + `<fieldset class="field"><legend class="dim">Columns</legend>${fieldsOf(b).slice(0, 40).map(([k, l]) => `<label class="check"><input type="checkbox" data-col="${esc(k)}" ${b.columns.some((c) => c.show === k) ? 'checked' : ''}> ${esc(l)}</label>`).join('')}</fieldset>`,
    list: (b) => rowsPicker(b) + SHOWS.list(b),
    image: (b) => b.show ? '' : line('Web address of the picture', 'url', b, 'type="url" placeholder="https://…"'),
    link: (b) => line('Label', 'label', b) + line('Web address', 'url', b, 'type="url"'),
    countdown: (b) => line('Until', 'label', b) + line('Date', 'date', b, 'type="date"'),
    button: (b) => line('Label', 'label', b), input: (b) => line('Label', 'label', b),
  };
  const NAMED = ['chart', 'table', 'list', 'image', 'note', 'checklist', 'chat', 'code', 'data'];
  const LABEL = { data: 'Data set', heading: 'Heading', text: 'Text', number: 'Number', progress: 'Progress', chart: 'Graph', table: 'Table', list: 'List', image: 'Picture', link: 'Link', countdown: 'Countdown', clock: 'Clock', note: 'Note', checklist: 'Checklist', chat: 'AI chat', code: 'What the service sends', button: 'Button', input: 'Input', panel: 'Group', row: 'Group' };
  function settings(b) {
    side.innerHTML = `<div class="row"><button id="allWidgets" aria-label="Back to all widgets">‹ Widgets</button></div><h2>${LABEL[b.type] ?? 'Widget'}</h2><div class="stack">${NAMED.includes(b.type) ? line('Title', 'name', b, 'placeholder="No title"') : ''}${FORM[b.type]?.(b) ?? ''}${SOURCED.includes(b.type) ? '<button id="toSource" class="btn">Source page…</button>' : ''}${['panel', 'row', 'audio', 'video'].includes(b.type) || (b.type === 'chat' && !tab.spec.actions[b.run]?.ask) ? '<p class="dim small">Move and resize it here. To change what is inside, ask Aether at the bottom.</p>' : ''}<button id="gone">Delete this widget</button></div>`;
    if (box) sourcePage(b, true);
  }
  // The source page of a widget: where its rows come from, what it shows of them, and which ones.
  const SOURCED = ['number', 'progress', 'chart', 'table', 'list'];
  const read = (r, path) => String(path).split('.').filter(Boolean).reduce((x, k) => x?.[k], r);
  let box = null;
  function rules(b) {
    const list = fieldsOf(b).map(([k, l]) => [k, l]);
    return `<h2>Which rows</h2>${(b.only ?? []).map((o, i) => `<div class="row rule"><select data-only="${i} show" aria-label="Column">${options(list, o.show)}</select><select data-only="${i} how" aria-label="Rule">${options(Object.entries(HOW), o.how)}</select>${['filled', 'empty'].includes(o.how) ? '' : `<input data-only="${i} value" value="${esc(o.value)}" aria-label="Value" placeholder="${/day|date/i.test(list.find(([k]) => k === o.show)?.[1] ?? '') ? '2027-01-31' : 'A word or a number'}">`}<button data-unrule="${i}" aria-label="Remove this rule">✕</button></div>`).join('')}
      <div class="row"><button data-rule>${b.only?.length ? 'Add another rule' : 'Only some rows…'}</button></div>
      <div class="two">${field('Order', `<select data-sort="show">${options([['', 'As they come'], ...list], b.sort?.show)}</select>`)}${b.sort ? field('Which way', `<select data-sort="down">${options([['', 'Lowest, oldest or A first'], ['1', 'Highest, newest or Z first']], b.sort.down ? '1' : '')}</select>`) : ''}${field('At most', `<input data-most type="number" min="1" step="1" value="${b.most ?? ''}" placeholder="All rows">`)}</div>`;
  }
  function headings(b) {
    return `<fieldset class="field"><legend class="dim">Columns, and what to call them</legend>${fieldsOf(b).slice(0, 60).map(([k, l]) => { const c = b.columns.find((x) => x.show === k); return `<div class="row rule"><label class="check"><input type="checkbox" data-col="${esc(k)}" ${c ? 'checked' : ''}> ${esc(l)}</label>${c ? `<input class="push" data-head="${esc(k)}" value="${esc(c.label)}" aria-label="Heading for ${esc(l)}"><select data-as="${esc(k)}" aria-label="How ${esc(l)} looks">${options([['', 'As it is'], ...FORMATS], c.format)}</select>` : ''}</div>`; }).join('')}</fieldset>`;
  }
  const sample = (b) => {
    const all = tab.at(b.show), rows = narrow(all, b, read);
    if (!Array.isArray(all)) return all === undefined ? '<p class="dim">Reading…</p>' : `<p>Now: <b>${esc(String(typeof all === 'object' ? JSON.stringify(all).slice(0, 200) : all))}</b></p>`;
    const cols = b.type === 'table' ? b.columns.map((c) => ({ key: c.show, name: c.label })) : fieldsOf(b).slice(0, 8).map(([key, name]) => ({ key, name }));
    return `<p class="dim small">${rows.length.toLocaleString()} of ${all.length.toLocaleString()} rows</p>${preview(cols, rows.slice(0, 6), (r, c) => read(r, c.key))}`;
  };
  function sourcePage(b, again = false) {
    if (!box) {
      box = document.createElement('dialog');
      box.className = 'skill wide-box';
      box.id = 'sourcePage';
      document.body.append(box);
      const timer = setInterval(() => { const at = $('#sample', box), html = sample(chosen ?? b); if (at && at.dataset.now !== html) { at.dataset.now = html; at.innerHTML = html; } }, 400);
      box.onclose = () => { clearInterval(timer); box.remove(); box = null; if (chosen) settings(chosen); };
      box.onchange = change;
      box.onclick = guard(async (e) => {
        const x = e.target.closest('button'), w = chosen;
        if (!x || !w) return;
        if (x.className === 'shut') return box.close();
        if (x.id === 'moreSources') return connectNew(w);
        if (!('rule' in x.dataset || 'unrule' in x.dataset)) return;
        w.only = 'rule' in x.dataset ? [...(w.only ?? []), { show: fieldsOf(w)[0]?.[0] ?? '', how: 'is', value: '' }] : w.only.filter((_, i) => i !== Number(x.dataset.unrule));
        if (!w.only.length) delete w.only;
        await tab.save();
        mark();
        settings(w);
      });
    }
    const top = box.scrollTop;
    box.innerHTML = `<button class="shut" aria-label="Close">✕</button><h1>Source of “${esc(b.name || b.label || LABEL[b.type])}”</h1>
      <h2>Where it comes from</h2><div class="row where">${['number', 'progress'].includes(b.type) ? '' : rowsPicker(b)}<button id="moreSources" class="btn">Notion, Sheets, files and APIs…</button></div>
      <div class="stack shows">${b.type === 'table' ? headings(b) : (['number', 'progress'].includes(b.type) ? valuePicker(b) : '') + (SHOWS[b.type]?.(b) ?? '')}</div>
      ${['number', 'progress'].includes(b.type) && !b.calc ? '' : rules(b)}<h2>What the widget gets</h2><div id="sample"></div>`;
    box.scrollTop = top;
    if (!again) box.showModal();
  }
  // Sources are set up in a box of their own. Afterwards the widget b shows the chosen one, or a new table does.
  function connectNew(b) {
    sourcesBox({ done: guard(async () => { own = await api('own'); if (chosen) settings(chosen); }), pick: guard(async (id) => {
      own = await api('own');
      const w = b ?? add('table');
      connectRows(w, `own:${id}`);
      if (['number', 'progress'].includes(w.type)) w.label = own[id].name;
      tidy(tab.spec);
      await commit();
      choose(w);
    }) });
  }
  const draw = () => chosen && tab.spec.blocks.includes(chosen) ? settings(chosen) : gallery();

  // A new source also needs new fields. They start with the most likely ones.
  function connectRows(b, value) {
    delete b.only; delete b.sort; delete b.most; delete b.link;
    if (b.type === 'chart') delete b.calc;
    if (value.startsWith('own:')) b.show = source(tab.spec, value.slice(4)); else b.show = value.slice(3);
    const list = fieldsOf(b), numbers = list.filter(([, , n]) => n), first = list.find(([, , n]) => !n) ?? list[0];
    if (['number', 'progress'].includes(b.type)) { b.x = (list.find(([k, l]) => /day|date|month|time/i.test(`${k} ${l}`)) ?? first)?.[0]; b.y = numbers[0]?.[0] ?? first?.[0]; b.calc ??= 'last'; b.label = list.find(([k]) => k === b.y)?.[1] ?? b.label; if (b.type === 'number') b.format = (value.startsWith('own:') && formatOf(value.slice(4), b.y)) || 'number'; return; }
    if (b.type === 'chart') { b.x = (list.find(([k, l]) => /day|date|month|time/i.test(`${k} ${l}`)) ?? first)?.[0] ?? ''; b.y = numbers[0]?.[0] ?? ''; }
    if (b.type === 'list') { b.title = first?.[0] ?? ''; b.text = list.find((f) => f !== first)?.[0]; }
    if (b.type === 'table') b.columns = list.slice(0, 4).map(([k, label, n]) => ({ label, show: k, format: value.startsWith('own:') ? formatOf(value.slice(4), k) : n ? 'number' : undefined }));
    b.name = value.startsWith('own:') ? own[value.slice(4)].name : serviceName(b.show);
  }
  const change = guard(async (e) => {
    const b = chosen, x = e.target, { k, col } = x.dataset;
    const { only, sort, head, as } = x.dataset, most = 'most' in x.dataset;
    if (!b || !(k || col || only || sort || head || as !== undefined || most || 'rows' in x.dataset || 'value' in x.dataset)) return;
    if (x.value === 'new') { settings(b); return connectNew(b); }
    const before = structuredClone(b);
    if ('rows' in x.dataset) connectRows(b, x.value);
    else if (x.value.startsWith('rows:')) connectRows(b, x.value.slice(5));
    else if ('value' in x.dataset) {
      for (const n of ['calc', 'trend', 'x', 'y', 'only', 'sort', 'most']) delete b[n];
      const [id, key] = x.value.split('.');
      b.show = tab.spec.actions[id]?.api ? x.value : `${source(tab.spec, 'totals')}.${key}`;
      if (!tab.spec.actions[id]?.api) { b.label = own.totals.fields[key]; if (b.type === 'number') b.format = plainFormat(key); }
    } else if (col) {
      const f = fieldsOf(b).find(([n]) => n === col), isOwn = rowSource(b).startsWith('own:');
      if (!x.checked && b.columns.length === 1) { x.checked = true; return toast('A table needs one column.'); }
      b.columns = x.checked ? [...b.columns, { label: f[1], show: col, format: isOwn ? formatOf(rowSource(b).slice(4), col) : f[2] ? 'number' : undefined }] : b.columns.filter((c) => c.show !== col);
    } else if (only) { const [i, what] = only.split(' '); b.only[i] = { ...b.only[i], [what]: x.value.trim() }; }
    else if (sort) { if (sort === 'show') { if (x.value) b.sort = { show: x.value, down: b.sort?.down }; else delete b.sort; } else b.sort.down = x.value === '1'; }
    else if (most) { const n = Math.floor(Number(x.value)); if (n > 0) b.most = n; else delete b.most; }
    else if (head) b.columns.find((c) => c.show === head).label = x.value.trim() || fieldsOf(b).find(([n]) => n === head)[1];
    else if (as !== undefined) b.columns.find((c) => c.show === as).format = x.value || undefined;
    else if (x.type === 'checkbox') b[k] = x.checked;
    else if (k === 'of') b.of = Number(x.value) || 1;
    else if (x.value.trim() || !['label', 'text', 'url', 'date'].includes(k) || (k === 'text' && b.type === 'list')) b[k] = x.value.trim() || undefined;
    try { await tab.save(); } catch (error) { for (const n of Object.keys(b)) delete b[n]; Object.assign(b, before); settings(b); throw error; }
    mark();
    if (box || 'rows' in x.dataset || 'value' in x.dataset) settings(b);
  });
  side.onchange = change;
  side.onclick = (e) => {
    const b = e.target.closest('button');
    if (b?.dataset.add && !dragged) press(b.dataset.add);
    if (b?.id === 'allWidgets') choose(null);
    if (b?.id === 'gone') drop(chosen);
    if (b?.id === 'toSource') sourcePage(chosen);
  };
  mark();
  draw();
  return { mark };
}
