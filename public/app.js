import { Terminal } from './xterm.mjs';
import { FitAddon } from './addon-fit.mjs';
import { connectAccount } from './connect.js';
import { plus, myTabPage } from './aether.js';
import { calendarPage } from './calendar.js';
import { chatView } from './chat.js';
import { memoryPage } from './memory.js';
import { projectsPage } from './projects.js';
import { drawGroups, skillsPage } from './skills.js';
import { tour } from './tour.js';
import { day as dueDay, outreach, pageLink, sourcesBox } from './sources.js';
import { closeStyler, styler, styling, wear } from './looks.js';
import { drawNow, gamesPage, jotIdea, listen, look, moneyPage, set, settingsPage, setup, socialsPage, todayPage } from './pages.js';

export const $ = (s, el = document) => el.querySelector(s);
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const money = (n) => n === null ? 'No price' : n > 0 && n < .01 ? '<$0.01' : n.toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: n >= 100 || Number.isInteger(n) ? 0 : 2 });
export const exact = (n) => n.toLocaleString('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: Number.isInteger(n) ? 0 : 2 });
export const compact = (n) => n.toLocaleString('en-US', { notation: 'compact', maximumFractionDigits: 1 });
const pct = (n) => `${Math.round(n * 100)}%`;
export const short = (p) => p === S.home ? 'Home' : p.split(/[/\\]/).filter(Boolean).pop() ?? p;
export const desktop = window.desktop; // only in the Mac app
export const store = { get: (k, d) => { try { return JSON.parse(localStorage[k]); } catch { return d; } }, set: (k, v) => { localStorage[k] = JSON.stringify(v); } };

export let S;
let toastTimer;
export function toast(text) {
  $('#toast').textContent = text;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { $('#toast').textContent = ''; }, 5000);
}
export async function api(url, body) {
  let r;
  try {
    r = await fetch(`/api/${url}`, body === undefined ? {} : { method: 'POST', body: JSON.stringify(body) });
  } catch { throw new Error('The app is not running. Start it again with npm start.'); }
  const x = await r.json();
  if (r.status === 403 && S) location.reload(); // the app was started again, and the empty page says what to do
  if (!r.ok) throw new Error(x.error);
  return x;
}
export const guard = (fn) => async (...a) => { try { return await fn(...a); } catch (e) { toast(e.message); } };
// Destructive buttons ask once more in place instead of opening a dialog.
export function sure(button, text, fn) {
  if (button.dataset.sure) return fn();
  const old = button.textContent;
  button.dataset.sure = '1';
  button.textContent = text;
  setTimeout(() => { delete button.dataset.sure; button.textContent = old; }, 3000);
}

// ---------- shell ----------
const PAGES = { today: ['Today', todayPage], build: ['Build', buildPage], calendar: ['Calendar', calendarPage], agents: ['Skills', skillsPage], memory: ['Memory', memoryPage], projects: ['Projects', projectsPage], socials: ['Socials', socialsPage], games: ['Games', gamesPage], money: ['Money', moneyPage], deals: ['Brand Deals', dealsPage], computers: ['Computers', computersPage], usage: ['Usage', usagePage], settings: ['Customize', settingsPage] };
export const setTab = Object.fromEntries(Object.entries(PAGES).map(([k, [label]]) => [k, label]));
// The person's own tabs come after the built-in ones, as "tab-" and their id.
const nameOf = (k) => S.settings.names[k] ?? setTab[k] ?? S.myTabs.find((t) => `tab-${t.id}` === k)?.name;
export const tabs = () => [...S.settings.tabs.filter((t) => !S.settings.hidden.includes(t)), ...S.myTabs.map((t) => `tab-${t.id}`)];
const KEYS = 8; // the first tabs have a shortcut; the Mac app uses 9 and 0 for zoom
export let here = ''; // the open workspace
let page = location.hash.slice(1), cleanup = () => {};
export function go(p) {
  cleanup();
  cleanup = () => {};
  closeStyler();
  $('#plans')?.remove();
  page = p;
  history.replaceState(null, '', `#${p}`);
  for (const b of document.querySelectorAll('nav [data-go]')) b.dataset.go === p ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current');
  const el = $('#page').cloneNode(); // a new element, so nothing from the last page still listens
  $('#page').replaceWith(el);
  drawBars();
  if (PAGES[p]) { guard(PAGES[p][1])(el); if (S.changed.includes(p)) guard(myTabPage)(el, `page-${p}`); } else guard(myTabPage)(el, p.slice(4));
  $('#plus').hidden = ['build', 'settings'].includes(p);
  const title = $('h1', el);
  if (title && title.textContent === setTab[p]) title.textContent = nameOf(p);
}
export function drawNav() {
  const list = tabs();
  const mark = desktop ? '⌘' : S.mac ? '⌃' : 'Alt ';
  $('#nav').innerHTML = `<div class="row"><img src="logo.png" alt="" width="20" height="20"><strong class="clip">Aether <span>OS</span></strong><button id="hide" class="push" aria-label="Hide the sidebar" title="Hide the sidebar${desktop ? ' (⌘B)' : ''}">◧</button></div><div id="tabs-nav">${list.map((k, i) => `<button data-go="${k}" ${k === page ? 'aria-current="page"' : ''}><span class="clip">${esc(nameOf(k))}</span>${i < KEYS ? `<kbd>${mark}${i + 1}</kbd>` : ''}</button>`).join('')}<button id="newTab" class="dim">New section…</button></div>
    ${list.includes('usage') ? '<button class="usage-mini" data-go="usage" aria-label="Usage, last 30 days"></button>' : ''}<button id="jot">New idea${desktop ? '<kbd>⌘I</kbd>' : ''}</button><button data-go="settings" ${page === 'settings' ? 'aria-current="page"' : ''}>Customize${desktop ? '<kbd>⌘,</kbd>' : ''}</button>`;
  $('#nav').onclick = (e) => { const b = e.target.closest('[data-go]'); if (b) go(b.dataset.go); };
  $('#hide').onclick = toggleBars;
  $('#jot').onclick = jotIdea;
  $('#newTab').onclick = newTab;
  $('#plus').onclick = guard(() => plus(page));
  desktop?.tabs(list.map((k) => [k, nameOf(k)]));
  miniUsage();
}

// ---------- sidebars ----------
const BARS = { nav: { start: 176, low: 110, high: 340 }, side: { start: 232, low: 130, high: 480 } };
const bars = { nav: BARS.nav.start, side: BARS.side.start, navOff: false, sideOff: false, ...store.get('bars', {}) };
function drawBars() {
  store.set('bars', bars);
  for (const k of ['nav', 'side']) {
    document.body.style.setProperty(`--${k}-w`, `${bars[k]}px`);
    document.body.classList.toggle(`no-${k}`, bars[`${k}Off`]);
  }
  $('#show').hidden = !bars.navOff && !(bars.sideOff && page === 'build');
}
function toggleBars() {
  bars.navOff = bars.sideOff = !(bars.navOff || bars.sideOff);
  drawBars();
}
export function showBars() {
  bars.navOff = bars.sideOff = false;
  drawBars();
}
// Drag to resize, drag far in to hide, double-click for the normal size. Arrow keys work too.
function edge(k) {
  const el = document.createElement('div'), b = BARS[k];
  el.className = `edge ${k}-edge`;
  el.tabIndex = 0;
  el.setAttribute('role', 'separator');
  el.setAttribute('aria-orientation', 'vertical');
  el.setAttribute('aria-label', 'Resize the sidebar');
  const to = (w) => { bars[`${k}Off`] = w < b.low - 40; bars[k] = Math.min(b.high, Math.max(b.low, w)); drawBars(); };
  el.onpointerdown = (e) => { e.preventDefault(); const from = bars[k]; follow(el, e, (dx) => to(from + dx)); };
  el.ondblclick = () => to(b.start);
  el.onkeydown = (e) => { const by = { ArrowLeft: -16, ArrowRight: 16 }[e.key]; if (by) { e.preventDefault(); to(Math.max(b.low, bars[k] + by)); } };
  return el;
}

// The box at the bottom of the sidebar. Its ring shows how full the plan is of the AI that is used most. Pointing at it shows them all.
let plans = null;
const ring = (used, size) => `<svg class="gauge ${used >= 95 ? 'full' : used >= 80 ? 'near' : ''}" width="${size}" height="${size}" viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="8"/>${used === null ? '' : `<circle class="used" cx="10" cy="10" r="8" pathLength="100" stroke-dasharray="${Math.min(100, used)} 100"/>`}</svg>`;
const fullest = (p) => p ? Math.max(...p.windows.map((w) => w.used)) : null;
const miniUsage = guard(async () => {
  if (!$('.usage-mini') || document.hidden) return;
  const u = await api('usage?days=30');
  const show = () => {
    const box = $('.usage-mini');
    if (!box) return;
    const tools = ['Claude', 'Codex'], most = [...tools].sort((a, b) => !!plans?.limits[b] - !!plans?.limits[a] || u.tools[b].tokens - u.tools[a].tokens)[0], used = fullest(plans?.limits[most]);
    box.innerHTML = `<span class="dim">Last 30 days${ring(used, 18)}</span>${tools.map((t) => `<span><span class="row"><i class="dot ${t}"></i>${t}</span>${compact(u.tools[t].tokens)}</span>`).join('')}`;
    box.setAttribute('aria-label', `Usage, last 30 days.${used === null ? '' : ` ${most} plan ${used}% used.`}`);
  };
  plans = { u, limits: plans?.limits ?? {} };
  show();
  plans = { u, limits: await api('limits') };
  show();
  if ($('#plans')) planCard();
});
const when = (t) => new Date(t).toLocaleString(undefined, { ...(t - Date.now() > 72e6 && { weekday: 'short' }), hour: 'numeric', minute: '2-digit' });
function planCard() {
  const box = $('.usage-mini');
  if (!box || !plans) return;
  const d = $('#plans') ?? document.body.appendChild(Object.assign(document.createElement('div'), { id: 'plans' })), r = box.getBoundingClientRect();
  d.setAttribute('role', 'tooltip');
  d.innerHTML = ['Claude', 'Codex'].map((t) => {
    const p = plans.limits[t], u = plans.u.tools[t], used = fullest(p);
    return `<section><div class="row">${ring(used, 34)}<div><b>${t}</b>${p?.plan ? ` <span class="dim">${esc(p.plan.replace(/^./, (c) => c.toUpperCase()))}</span>` : ''}<div class="dim small">${compact(u.tokens)} tokens in 30 days${u.cost ? `, ${money(u.cost)} at normal prices` : ''}</div></div></div>
      ${p ? p.windows.map((w) => `<div class="row small"><span>${esc(w.name)}</span><span class="dim push">${w.resets ? `resets ${when(w.resets)}` : ''}</span><b>${w.used}%</b></div><div class="meter"><i style="width:${Math.min(100, w.used)}%"></i></div>`).join('') + (t === 'Codex' ? `<p class="dim small">As of its last answer, ${when(p.at)}</p>` : '') : `<p class="dim small">${S.tools[t.toLowerCase()] ? t === 'Codex' ? 'Its plan limits show up after its next answer.' : 'No plan limits. They come with a Claude plan, not with an API key.' : 'Not installed on this computer.'}</p>`}</section>`;
  }).join('');
  Object.assign(d.style, { left: `${r.right + 12}px`, bottom: `${Math.max(12, innerHeight - r.bottom)}px` });
}
for (const [on, off] of [['mouseover', 'mouseout'], ['focusin', 'focusout']]) {
  addEventListener(on, (e) => { if (e.target.closest?.('.usage-mini') && !$('#plans')) planCard(); });
  addEventListener(off, (e) => { if (e.target.closest?.('.usage-mini') && !e.relatedTarget?.closest?.('.usage-mini')) $('#plans')?.remove(); });
}
addEventListener('keydown', (e) => {
  const p = S && !desktop && (S.mac ? e.ctrlKey && !e.altKey : e.altKey && !e.ctrlKey) && !e.metaKey && tabs().slice(0, KEYS)[Number(e.key) - 1];
  if (p) { e.preventDefault(); e.stopPropagation(); go(p); }
}, true);

// ---------- terminals ----------
const cards = new Map();
const views = store.get('views', {}); // where each workspace's canvas was left
let view = { x: 0, y: 0, z: 1 }, top = 1, chosen = null;
const places = store.get('places', {});
const FONT = 13;

function place(c) {
  const { x, y, w, h } = places[c.id];
  Object.assign(c.el.style, { left: `${x * view.z + view.x}px`, top: `${y * view.z + view.y}px`, width: `${w * view.z}px`, height: `${h * view.z}px` });
}
function fit(c) {
  if (!c.el.isConnected) return;
  c.term.options.fontSize = c.el.classList.contains('full') ? FONT : FONT * view.z;
  c.fit.fit();
}
let fitTimer;
function layout() {
  for (const c of cards.values()) place(c);
  if ($('#zoom')) { $('#zoom').value = view.z; $('#zoomText').textContent = pct(view.z); }
  clearTimeout(fitTimer);
  fitTimer = setTimeout(() => { cards.forEach(fit); views[here] = view; store.set('views', views); store.set('places', places); }, 60);
}
const shown = () => [...cards.values()].filter((c) => c.workspace === here);
function freeSpot(workspace) {
  const n = [...cards.values()].filter((c) => c.workspace === workspace).length;
  const room = $('#canvas'), w = Math.min(660, Math.max(320, (room?.clientWidth ?? 9999) / view.z - 40)), h = Math.min(420, Math.max(220, (room?.clientHeight ?? 9999) / view.z - 140));
  return { x: 20 + (n % 2) * (w + 20), y: 60 + Math.floor(n / 2) * (h + 20), w, h };
}
export function select(id) {
  chosen = id;
  for (const c of cards.values()) c.el.classList.toggle('on', c.id === id);
  if (cards.has(id)) cards.get(id).el.style.zIndex = ++top;
  if ($('#target')) $('#target').value = ['claude', 'codex'].includes(cards.get(id)?.kind) ? id : '';
}
function addCard(s) {
  places[s.id] ??= freeSpot(s.workspace);
  const el = document.createElement('section');
  el.className = 'card';
  const chat = s.look === 'aether';
  el.setAttribute('aria-label', `${s.kind} in ${s.title}`);
  el.innerHTML = `<header><i class="dot ${s.kind}"></i><span class="clip" data-title></span><span class="dim push" data-status></span>
    ${chat ? '<button data-dress>Customize</button>' : ''}<button data-full aria-label="Expand or shrink">⤢</button><button data-end aria-label="End it">✕</button></header><div class="term"></div><div class="grip"></div>${['n', 's', 'w', 'e', 'nw', 'ne', 'sw', 'se'].map((d) => `<div class="pull ${d}" data-pull="${d}"></div>`).join('')}`;
  if (chat) return addChat(s, el);
  const term = new Terminal({ windowsPty: S.windowsBuild ? { backend: 'conpty', buildNumber: S.windowsBuild } : undefined, allowTransparency: true, cursorBlink: true, scrollback: 5000, fontSize: FONT * view.z, fontFamily: 'ui-monospace, "SF Mono", Menlo, "Cascadia Mono", Consolas, monospace', theme: { background: '#00000000', foreground: '#f3ede8', cursor: '#f0b48f', selectionBackground: '#ffffff40' } });
  const c = { id: s.id, kind: s.kind, el, term, fit: new FitAddon() };
  term.loadAddon(c.fit);
  const ws = c.ws = new WebSocket(`ws://${location.host}/ws?id=${s.id}`);
  c.send = (m) => ws.readyState === 1 && ws.send(JSON.stringify(m));
  ws.onmessage = (e) => term.write(e.data);
  ws.onopen = () => { if (c.el.isConnected) fit(c); c.send({ cols: term.cols, rows: term.rows, redraw: true }); };
  term.attachCustomKeyEventHandler((e) => {
    if (e.key === 'Enter' && e.shiftKey && ['claude', 'codex'].includes(s.kind)) { // a new line instead of sending
      e.preventDefault();
      if (e.type === 'keydown') c.send({ input: '\x1b\r' });
      return false;
    }
    // Off the Mac, copy and paste share Control with the terminal: Ctrl+C copies when text is selected.
    if (S.mac || !e.ctrlKey || e.altKey || e.metaKey) return true;
    const key = e.key.toLowerCase();
    if (key === 'v') return false;
    if (key !== 'c' || !term.hasSelection()) return true;
    if (e.type === 'keydown') setTimeout(() => term.clearSelection());
    return false;
  });
  term.onData((input) => c.send({ input }));
  term.onResize(({ cols, rows }) => c.send({ cols, rows }));
  return finishCard(s, el, c);
}
function addChat(s, el) {
  const c = { id: s.id, kind: s.kind, el }, box = $('.term', el);
  box.className = 'chat';
  c.send = (m) => c.ws.readyState === 1 ? c.ws.send(JSON.stringify(m)) : toast('This chat is not connected. Try again in a moment.');
  const talk = chatView(box, s, c.send, (part) => { select(s.id); styler(c, part); reveal(s.id); });
  const { look: _, ...rest } = talk;
  Object.assign(c, rest, { title: s.title, wear(look) { wear(el, look); talk.wear(look); } });
  Object.defineProperty(c, 'look', { get: () => talk.look });
  c.wear(s.style);
  $('[data-dress]', el).onclick = () => { select(s.id); styler(c); reveal(s.id); };
  c.ws = new WebSocket(`ws://${location.host}/ws?id=${s.id}`);
  c.ws.onmessage = (e) => c.show(JSON.parse(e.data));
  return finishCard(s, el, c);
}
// What terminals and chats share: moving, resizing, expanding, ending and dropped files.
function finishCard(s, el, c) {
  const { term } = c;
  c.workspace = s.workspace;
  el.addEventListener('pointerdown', () => select(s.id), true);
  $('[data-full]', el).onclick = () => { el.classList.toggle('full'); fit(c); term.focus(); };
  $('[data-end]', el).onclick = (e) => {
    const end = guard(async () => { await api('end', { id: s.id }); await refresh(); });
    S.sessions.find((x) => x.id === s.id)?.status === 'Ended' ? end() : sure(e.currentTarget, 'End it?', end);
  };
  el.ondragover = (e) => { if (desktop) e.preventDefault(); };
  el.ondrop = (e) => { // like Terminal, dropping files types their paths
    if (!desktop || !e.dataTransfer.files.length) return;
    e.preventDefault();
    select(s.id);
    term.paste(`${[...e.dataTransfer.files].map((f) => `'${desktop.pathOf(f).replaceAll("'", "'\\''")}'`).join(' ')} `);
    term.focus();
  };
  const drag = (handle, move) => handle.addEventListener('pointerdown', (e) => {
    if (e.target.closest('button') || e.button || el.classList.contains('full')) return;
    e.preventDefault();
    const from = { ...places[s.id] };
    follow(handle, e, (dx, dy) => { move(places[s.id], from, dx / view.z, dy / view.z); layout(); });
  });
  drag($('header', el), (p, f, dx, dy) => { p.x = f.x + dx; p.y = f.y + dy; });
  // Every edge and corner resizes the card. The opposite side stays where it is.
  for (const handle of el.querySelectorAll('.pull')) {
    const d = handle.dataset.pull;
    drag(handle, (p, f, dx, dy) => {
      if (/[ew]/.test(d)) { p.w = Math.max(300, f.w + (d.includes('w') ? -dx : dx)); if (d.includes('w')) p.x = f.x + f.w - p.w; }
      if (/[ns]/.test(d)) { p.h = Math.max(160, f.h + (d.includes('n') ? -dy : dy)); if (d.includes('n')) p.y = f.y + f.h - p.h; }
    });
  }
  cards.set(s.id, c);
  return c;
}
function follow(el, e, move, done = () => {}) {
  el.setPointerCapture(e.pointerId);
  const step = (m) => move(m.clientX - e.clientX, m.clientY - e.clientY);
  el.addEventListener('pointermove', step);
  el.addEventListener('lostpointercapture', () => { el.removeEventListener('pointermove', step); done(); }, { once: true });
}
function mount(c) {
  const canvas = $('#canvas');
  if (!canvas || c.workspace !== here) return;
  canvas.append(c.el);
  place(c);
  if (!c.term.element) c.term.open($('.term', c.el));
  fit(c);
}
export const launch = guard(async (options) => {
  const s = await api('sessions', { workspace: here, look: S.settings.cards, ...options });
  if (page !== 'build') go('build');
  await refresh();
  select(s.id);
  reveal(s.id);
  cards.get(s.id).term.focus();
});
// Opens a workspace: the canvas shows its cards only.
function enter(id) {
  if (id !== here) {
    view = views[id] ?? (here ? { x: 0, y: 0, z: 1 } : view); // the first workspace takes over what was open without one
    here = id;
    store.set('here', here);
    if ($('#canvas')) for (const c of cards.values()) { c.el.classList.remove('full'); c.workspace === here ? mount(c) : c.el.remove(); }
    layout();
  }
  if ($('#side')) drawSide();
}
export function reveal(id) {
  enter(cards.get(id).workspace);
  const box = $('#canvas').getBoundingClientRect(), p = places[id], z = view.z;
  if (p.x * z + view.x < 0 || (p.x + p.w) * z + view.x > box.width) view.x = Math.max(20, (box.width - p.w * z) / 2) - p.x * z;
  if (p.y * z + view.y < 50 || (p.y + p.h) * z + view.y > box.height - 70) view.y = 60 - p.y * z;
  layout();
}
function zoomTo(z, cx, cy) {
  z = Math.min(1.5, Math.max(.4, z));
  view = { x: cx - (cx - view.x) * z / view.z, y: cy - (cy - view.y) * z / view.z, z };
  layout();
}
// Lays all cards out side by side so that together they fill the canvas, in about the order they already have.
function fitAll() {
  const all = shown().sort((a, b) => { const p = places[a.id], q = places[b.id]; return Math.abs(p.y - q.y) > 150 ? p.y - q.y : p.x - q.x; });
  if (!all.length) return;
  for (const c of all) c.el.classList.remove('full');
  const box = $('#canvas').getBoundingClientRect(), gap = 12, left = 14, up = 56, W = box.width - 2 * left, H = box.height - up - 76;
  const zoomFor = (cols) => Math.min(1, (W / cols - gap) / 540, (H / Math.ceil(all.length / cols) - gap) / 300);
  let cols = 1;
  for (let n = 2; n <= all.length; n++) if (zoomFor(n) > zoomFor(cols)) cols = n;
  const rows = Math.ceil(all.length / cols), z = Math.max(.4, zoomFor(cols)), h = (H - gap * (rows - 1)) / rows;
  view = { x: 0, y: 0, z };
  all.forEach((c, i) => {
    const row = Math.floor(i / cols), inRow = row === rows - 1 ? all.length - row * cols : cols, w = (W - gap * (inRow - 1)) / inRow;
    places[c.id] = { x: (left + (i % cols) * (w + gap)) / z, y: (up + row * (h + gap)) / z, w: w / z, h: h / z };
  });
  layout();
}

export async function refresh(all = true) {
  if (all) { const was = JSON.stringify(S?.myTabs), old = S, before = S?.settings, now = await api('state');
    if (old && old.settings !== before) now.settings = old.settings; // saved while this answer was on its way
    S = now; if (was !== JSON.stringify(S.myTabs)) drawNav(); } else S.sessions = await api('sessions');
  if (!S.workspaces.some((w) => w.id === here)) enter((S.workspaces.find((w) => w.id === store.get('here')) ?? S.workspaces[0])?.id ?? '');
  for (const s of S.sessions) {
    const c = cards.get(s.id) ?? addCard(s);
    c.workspace = s.workspace;
    $('[data-title]', c.el).textContent = `${s.kind} · ${s.title}`;
    if (s.style && !styling(s.id) && JSON.stringify(c.look) !== JSON.stringify(s.style)) c.wear(s.style);
    if ($('#canvas') && !c.el.isConnected) mount(c);
    $('[data-status]', c.el).textContent = s.status;
    $('[data-status]', c.el).classList.toggle('needs', s.status === 'Needs you');
  }
  for (const [id, c] of cards) {
    if (S.sessions.some((s) => s.id === id)) continue;
    if (styling(id)) closeStyler();
    c.ws.close();
    c.term.dispose();
    c.el.remove();
    cards.delete(id);
    delete places[id];
  }
  if (page === 'build' && $('#side')) drawSide();
  if (page === 'agents' && $('#groups')) drawGroups();
  if (page === 'today' && $('#now')) drawNow();
}

// ---------- Build ----------
export async function addFolder(folder, name) {
  const { id } = await api('workspaces', { folder, name });
  await refresh();
  enter(id);
}
const openIn = (id) => S.sessions.filter((s) => s.workspace === id);
// Makes a workspace, or changes the one that is passed in.
function workspaceBox(w) {
  const d = document.createElement('dialog'), n = w ? openIn(w.id).filter((s) => s.status !== 'Ended').length : 0;
  d.id = 'workspace';
  d.innerHTML = `<form class="stack"><h2>${w ? 'Change workspace' : 'New workspace'}</h2>
    <label class="stack">Name<input name="name" required maxlength="60" autocomplete="off" placeholder="My website" value="${esc(w?.name ?? '')}"></label>
    <label class="stack">Folder, if you want one<span class="row"><input name="folder" autocomplete="off" placeholder="~/Projects/site" value="${esc(w?.folder ?? '')}" style="flex:1;min-width:0">${desktop ? '<button type="button" class="btn" data-pick>Choose…</button>' : ''}</span></label>
    <p class="dim small">What you open here starts in that folder. Without one it starts in your home folder.</p>
    <p class="warn" role="alert" hidden></p>
    <div class="row">${w ? '<button type="button" data-delete>Delete</button>' : ''}<button type="button" class="push" data-close>Cancel</button><button class="btn">${w ? 'Save' : 'Add'}</button></div>
    ${w ? `<p class="dim small">Deleting it ${n ? `ends the ${n === 1 ? 'one thing' : `${n} things`} still open in it. It` : ''} never touches your files.</p>` : ''}</form>`;
  document.body.append(d);
  const f = $('form', d), tell = (fn) => async (e) => { e?.preventDefault(); try { await fn(); } catch (x) { $('.warn', d).hidden = false; $('.warn', d).textContent = x.message; } };
  f.onsubmit = tell(async () => { const { id } = await api('workspaces', { id: w?.id, name: f.name.value, folder: f.folder.value }); d.close(); await refresh(); enter(id); });
  $('[data-close]', d).onclick = () => d.close();
  if (desktop) $('[data-pick]', d).onclick = tell(async () => { const p = await desktop.pickFolder(); if (p) { f.folder.value = p; f.name.value ||= short(p); } });
  if (w) $('[data-delete]', d).onclick = (e) => sure(e.currentTarget, n ? `End ${n} and delete?` : 'Delete?', tell(async () => { await api('workspaces/delete', { id: w.id, end: n > 0 }); d.close(); await refresh(); }));
  d.onclose = () => d.remove();
  d.showModal();
}
function buildPage(el) {
  el.innerHTML = `<aside id="side"></aside><div id="canvas"><div id="tools"><span id="count"></span><button id="fitAll">Show all</button>
    <label class="push">Zoom <input id="zoom" type="range" min=".4" max="1.5" step=".05"> <span id="zoomText"></span></label></div>
    <div id="empty"><h1>Nothing is open here yet</h1><span class="dim">Open something on the left, or tell Claude what to do below.</span></div>
    <form id="talk" class="talk"><input name="text" aria-label="Message" autocomplete="off" placeholder="Talk to Claude"><select id="target" aria-label="Send to"></select><button class="btn">Send</button></form></div>`;
  const canvas = $('#canvas');
  $('#side').after(edge('side'));
  $('#fitAll').onclick = fitAll;
  $('#zoom').oninput = (e) => zoomTo(Number(e.target.value), canvas.clientWidth / 2, canvas.clientHeight / 2);
  canvas.addEventListener('pointerdown', (e) => {
    if (e.target !== canvas) return;
    const from = { ...view };
    canvas.classList.add('moving');
    follow(canvas, e, (dx, dy) => { view.x = from.x + dx; view.y = from.y + dy; layout(); }, () => canvas.classList.remove('moving'));
  });
  canvas.addEventListener('wheel', (e) => {
    if (e.ctrlKey || e.metaKey) {
      e.preventDefault();
      e.stopPropagation();
      const b = canvas.getBoundingClientRect();
      zoomTo(view.z * Math.exp(-e.deltaY / 300), e.clientX - b.left, e.clientY - b.top);
    } else if (e.target === canvas) {
      e.preventDefault();
      view.x -= e.deltaX;
      view.y -= e.deltaY;
      layout();
    }
  }, { capture: true, passive: false });
  $('#talk').onsubmit = (e) => {
    e.preventDefault();
    const text = e.target.text.value.trim(), c = cards.get($('#target').value);
    if (!text) return;
    // Asking for an "Aether tab" is clear enough without choosing it in the list.
    if ($('#target').value === 'tab' || (!c && ABOUT_TAB.test(text))) { makeTab(text); return; }
    if (c?.say) {
      if (S.sessions.find((s) => s.id === c.id)?.status === 'Ended') return toast('That chat has ended. Choose “New Claude” instead.');
      c.say(text);
      select(c.id);
      reveal(c.id);
    } else if (c) {
      if (S.sessions.find((s) => s.id === c.id)?.status === 'Ended') return toast('That terminal has ended. Choose “New Claude” instead.');
      c.send({ input: text });
      setTimeout(() => c.send({ input: '\r' }), 150); // sent apart so it counts as Enter, not as pasted text
      select(c.id);
      reveal(c.id);
    } else launch({ kind: 'claude', prompt: text });
    e.target.text.value = '';
  };
  $('#target').onchange = () => { $('#talk').text.placeholder = $('#target').value === 'tab' ? 'What should your section do? For example: turn my scripts into speech with ElevenLabs' : 'Talk to Claude'; };
  $('#side').onclick = guard(async (e) => {
    const b = e.target.closest('button');
    if (b?.id === 'newSpace') workspaceBox();
    if (b?.dataset.edit) workspaceBox(S.workspaces.find((w) => w.id === b.dataset.edit));
    if (b?.dataset.cards) { await set({ cards: b.dataset.cards }); drawSide(); }
    if (b?.dataset.kind) await launch({ kind: b.dataset.kind });
    if (b?.dataset.connect) connectAccount(b.dataset.connect);
    if (b?.dataset.ws) enter(b.dataset.ws);
    if (b?.dataset.id) { select(b.dataset.id); reveal(b.dataset.id); cards.get(b.dataset.id).term.focus(); }
  });
  for (const c of cards.values()) mount(c);
  layout();
  drawSide();
  cleanup = () => cards.forEach((c) => { c.el.classList.remove('full'); c.el.remove(); });
}
const ABOUT_TAB = /\baether\b.*\btab\b|\btab\b.*\baether\b/i;
const makeTab = guard(async (text) => {
  const t = await api('tab/build', { text });
  $('#talk').reset();
  await refresh();
  go(`tab-${t.id}`);
});
// An empty tab with the widget gallery open. One that was never filled is used again.
export const newTab = guard(async () => {
  const id = S.myTabs.find((t) => t.empty)?.id ?? (await api('tab/new', {})).id;
  await refresh();
  go(`tab-${id}`);
});
// Replacing a button between press and release would lose the click.
export const held = (el) => !!$(':active', el);
let sideDrawn = '';
function drawSide() {
  const get = (k) => S.tools[k] ? `data-kind="${k}"` : `data-connect="${k}" title="Not connected yet"`;
  const line = (s) => `<button class="sess" data-id="${s.id}"><i class="dot ${s.kind}"></i><span class="clip">${esc(!s.agent && s.kind !== 'ssh' && (s.cwd === S.home || S.workspaces.some((w) => w.id === s.workspace && w.name === s.title)) ? s.kind : s.title)}</span><span class="push ${s.status === 'Needs you' ? 'needs' : 'dim'}">${s.status}</span></button>`;
  const html = `<div class="launch"><button class="btn" data-kind="shell">Shell</button><button class="btn" ${get('claude')}>Claude</button><button class="btn" ${get('codex')}>Codex</button></div>
    <div class="seg look" role="group" aria-label="How Claude and Codex open"><button data-cards="terminal" aria-pressed="${S.settings.cards === 'terminal'}">Terminal</button><button data-cards="aether" aria-pressed="${S.settings.cards === 'aether'}">Aether</button></div>
    <h2>Workspaces</h2>${S.workspaces.length ? '' : `<p class="dim small">Make one for each thing you work on. It keeps its own tabs together.</p>${S.sessions.map(line).join('')}`}
    ${S.workspaces.map((w) => `<div class="space"><button class="ws clip" data-ws="${w.id}" title="${esc(w.folder || w.name)}" aria-pressed="${w.id === here}">${esc(w.name)}</button><button data-edit="${w.id}" aria-label="Change ${esc(w.name)}">⋯</button></div>${openIn(w.id).map(line).join('')}`).join('')}
    <button id="newSpace" class="dim">+ New workspace</button>`;
  // Redraw only on change, and never while a button is held.
  if (!$('#side').innerHTML || (html !== sideDrawn && !held($('#side')))) { $('#side').innerHTML = html; sideDrawn = html; }
  const n = shown().length, name = S.workspaces.find((w) => w.id === here)?.name ?? 'Canvas';
  $('#empty').hidden = n > 0;
  $('#count').textContent = `${name} · ${n} ${n === 1 ? 'card' : 'cards'}`;
  const target = $('#target');
  if (document.activeElement !== target) {
    const now = `<option value="">New Claude</option><option value="tab">New section</option>${openIn(here).filter((s) => ['claude', 'codex'].includes(s.kind)).map((s) => `<option value="${s.id}">${esc(s.kind)} · ${esc(s.title)}</option>`).join('')}`;
    if (target.dataset.now !== now) { target.dataset.now = now; const was = target.value; target.innerHTML = now; select(chosen); if (was === 'tab') target.value = was; }
  }
}

// ---------- Brand Deals ----------
const STAGES = { talks: 'In talks', production: 'In production', paid: 'Paid', declined: 'Declined' };
function dealsPage(el) {
  const options = (now) => Object.entries(STAGES).map(([k, v]) => `<option value="${k}" ${k === now ? 'selected' : ''}>${v}</option>`).join('');
  el.innerHTML = `<div class="page"><div class="row"><h1>Brand Deals</h1><button class="btn push" id="toSources">Sources</button></div><div class="tiles" id="tiles"></div><div class="panel">
    <form class="form"><input name="brand" required maxlength="200" placeholder="Brand" aria-label="Brand"><input name="contact" maxlength="200" placeholder="Contact" aria-label="Contact"><input name="channel" maxlength="200" placeholder="Channel" aria-label="Channel"><input name="amount" type="number" min="0" step="any" required placeholder="Amount ($)" aria-label="Amount in dollars"><input name="due" type="date" aria-label="Deadline" title="Deadline, if there is one"><select name="stage" aria-label="Stage">${options('talks')}</select><button class="btn">Add deal</button></form>
    <input id="filter" style="width:100%" aria-label="Filter deals" placeholder="Filter: a brand, contact or channel, or /talks /production /paid /declined"><div id="list"></div></div><div class="panel stack" id="outreach" hidden></div></div>`;
  // One deal at a time, so another window's changes stay.
  const change = async (way, x) => { S.deals = (await api(way, { list: 'deals', ...x })).deals; draw(); };
  const draw = () => {
    const all = [...S.deals, ...S.sources.deals]; // the ones from a source are changed there
    const sum = (list) => list.reduce((n, d) => n + Math.round(d.amount * 100), 0) / 100;
    $('#tiles').innerHTML = [['All deals', all], ...Object.entries(STAGES).map(([k, v]) => [v, all.filter((d) => d.stage === k)])]
      .map(([label, list]) => `<div class="panel"><span class="dim">${label}</span><b>${list.length}</b><span>${exact(sum(list))}</span></div>`).join('');
    const words = $('#filter').value.toLowerCase().split(/\s+/).filter(Boolean);
    const shown = all.filter((d) => words.every((w) => w[0] === '/' ? d.stage.startsWith(w.slice(1)) : `${d.brand} ${d.contact} ${d.channel}`.toLowerCase().includes(w)));
    $('#list').innerHTML = shown.length ? `<table><thead><tr><th>Brand</th><th>Contact</th><th>Channel</th><th class="num">Amount</th><th>Deadline</th><th>Stage</th><th><span class="dim">Remove</span></th></tr></thead><tbody>${shown.map((d) => S.sources.deals.includes(d) ? `<tr><td>${esc(d.brand)}</td><td>${esc(d.contact)}</td><td>${esc(d.channel)}</td><td class="num">${exact(d.amount)}</td><td>${dueDay(d.due)}</td><td>${STAGES[d.stage]}</td><td>${pageLink(d)}</td></tr>` : `<tr data-id="${esc(d.id)}"><td>${esc(d.brand)}</td><td>${esc(d.contact)}</td><td>${esc(d.channel)}</td><td class="num">${exact(d.amount)}</td><td><input type="date" data-due value="${esc(d.due ?? '')}" aria-label="Deadline of ${esc(d.brand)}"></td><td><select aria-label="Stage of ${esc(d.brand)}">${options(d.stage)}</select></td><td><button aria-label="Remove ${esc(d.brand)}">✕</button></td></tr>`).join('')}</tbody></table>`
      : `<p class="dim">${all.length ? 'No deals match that filter.' : 'No deals yet. Add the first one above.'}</p>`;
  };
  $('form', el).onsubmit = guard(async (e) => {
    e.preventDefault();
    await change('item', { item: { id: crypto.randomUUID(), ...Object.fromEntries(new FormData(e.target)) } });
    e.target.reset();
    e.target.brand.focus();
  });
  $('#filter').oninput = draw;
  $('#list').onchange = guard((e) => change('item', { item: { id: e.target.closest('tr').dataset.id, [e.target.dataset.due === undefined ? 'stage' : 'due']: e.target.value } }));
  $('#list').onclick = (e) => {
    const b = e.target.closest('button');
    if (b) sure(b, 'Remove?', guard(() => change('remove', { id: b.closest('tr').dataset.id })));
  };
  // Someone from the log becomes a deal: the form is filled in and waits for the amount.
  const log = () => outreach($('#outreach'), (r) => { const f = $('form', el); f.brand.value = r.who; f.channel.value = r.channel; f.scrollIntoView({ block: 'center' }); f.amount.focus(); });
  $('#toSources').onclick = () => sourcesBox({ deals: true, done: () => { if ($('#toSources')) go('deals'); } });
  draw();
  log();
}

// ---------- Computers ----------
const gb = (n) => `${Math.round(n / 2 ** 30)} GB`;
function machineHtml(m) {
  const meter = (label, v, note) => `<div><div class="row"><span>${label}</span><b class="push">${pct(v)}</b></div><div class="meter"><i style="width:${pct(v)}"></i></div><span class="dim">${note}</span></div>`;
  return `<div class="panel"><h2>${esc(m.name)} (this computer)</h2><p class="dim">${esc(m.chip)}, on for ${Math.floor(m.uptime / 86400)} days ${Math.floor(m.uptime % 86400 / 3600)} hours</p><div class="cols">
    ${meter('Processor', m.cpu, `${m.cores} cores`)}${meter('Memory', m.memory, `of ${gb(m.memoryTotal)}`)}${meter('Disk', m.disk, `of ${gb(m.diskTotal)}`)}</div></div>`;
}
function watchMachine(el) {
  const tick = async () => { try { const m = await api('machine'); if (el.isConnected) el.innerHTML = machineHtml(m); } catch (e) { if (el.isConnected) el.textContent = e.message; } };
  tick();
  const t = setInterval(tick, 3000);
  cleanup = () => clearInterval(t);
}
async function computersPage(el) {
  el.innerHTML = '<div class="page"><h1>Computers</h1><div id="machine" style="margin:16px 0"></div><div class="panel" id="peers"><p class="dim">Looking for your Tailscale network…</p></div></div>';
  watchMachine($('#machine'));
  const t = await api('computers'), box = $('#peers');
  if (!box) return;
  const note = !t.installed ? 'Install Tailscale on this computer to see and open your other computers here.' : t.error ? `Tailscale did not answer: ${t.error}` : t.state !== 'Running' ? 'Tailscale is not connected.' : !t.peers.length ? 'No other computers in your Tailscale network.' : '';
  box.innerHTML = `<h2>Tailscale network</h2>${note ? `<p class="dim">${esc(note)}</p>` : `<table><thead><tr><th>Name</th><th>System</th><th>Status</th><th></th></tr></thead><tbody>${t.peers.map((p) => `<tr><td>${esc(p.name)}</td><td>${esc(p.os)}</td><td>${p.online ? 'Online' : 'Offline'}</td><td class="num">${p.online && p.address && /mac|linux|win/i.test(p.os) ? `<button class="btn" data-host="${esc(p.address)}">Open terminal</button>` : ''}</td></tr>`).join('')}</tbody></table>`}`;
  box.onclick = (e) => { const b = e.target.closest('[data-host]'); if (b) launch({ kind: 'ssh', host: b.dataset.host, cwd: S.home }); };
}

// ---------- Usage ----------
let days = 30, by = 'cost', tab = 'tokens';
async function usagePage(el) {
  el.innerHTML = `<div class="page"><div class="row"><h1>Usage</h1><span class="seg" id="tabs"><button data-v="tokens">Token usage</button><button data-v="machine">Machine resources</button></span></div><div id="body" style="margin-top:16px"><p class="dim">Reading your logs…</p></div></div>`;
  const press = (box, v) => { for (const b of box.children) b.setAttribute('aria-pressed', b.dataset.v === String(v)); };
  $('#tabs').onclick = (e) => { if (e.target.dataset.v) { tab = e.target.dataset.v; go('usage'); } };
  press($('#tabs'), tab);
  if (tab === 'machine') return watchMachine($('#body'));
  const u = await api(`usage?days=${days}`), body = $('#body');
  if (!body) return;
  const t = u.totals, all = t.input + t.read;
  const tile = (label, v) => `<div><span class="dim">${label}</span><b>${v}</b></div>`;
  const table = (label, list, name) => `<div class="panel"><h2>${label}</h2><table><thead><tr><th>Name</th><th class="num">Cost</th><th class="num">Share</th><th class="num">Tokens</th></tr></thead><tbody>${list.slice(0, 12).map((m) => {
    const share = by === 'cost' && t.cost ? (m.cost ?? 0) / t.cost : t.tokens ? m.tokens / t.tokens : 0;
    return `<tr><td title="${esc(m.name)}">${esc(name(m.name))}<div class="bar" style="width:${share * 100}%"></div></td><td class="num">${money(m.cost)}</td><td class="num">${pct(share)}</td><td class="num">${compact(m.tokens)}</td></tr>`;
  }).join('')}</tbody></table>${list.length > 12 ? `<p class="dim">And ${list.length - 12} more.</p>` : ''}</div>`;
  const late = u.oldest && u.oldest > new Date(`${u.days[0].day}T00:00`).getTime() + 864e5;
  body.innerHTML = `<div class="panel"><div class="row"><div><b style="font-size:28px">${by === 'cost' ? money(t.cost) : compact(t.tokens)}</b><div class="dim">${by === 'cost' ? 'What this would cost at API prices. A subscription is billed differently.' : 'Tokens processed'}</div></div>
    <span class="seg push" id="by"><button data-v="cost">Cost</button><button data-v="tokens">Tokens</button></span><span class="seg" id="range">${[7, 30, 90].map((d) => `<button data-v="${d}">${d} days</button>`).join('')}</span></div>
    <div class="row" style="margin:14px 0 4px;gap:16px">${['Claude', 'Codex'].map((k) => `<span><i class="key" style="background:var(--${k.toLowerCase()})"></i>${k} <span class="dim">${by === 'cost' ? money(u.tools[k].tokens && !u.tools[k].cost ? null : u.tools[k].cost) : compact(u.tools[k].tokens)}</span></span>`).join('')}</div>
    <div id="chart"></div><div class="tiles">${tile('Processed tokens', compact(t.tokens))}${tile('Cached input', `${compact(t.read)}${all ? ` (${pct(t.read / all)})` : ''}`)}${tile('Uncached input', compact(t.input))}${tile('Cache writes', compact(t.written))}${tile('Output', compact(t.output))}${tile('Saved by caching', money(t.cacheSaving))}</div>
    ${u.unpriced.length ? `<p class="dim">Not included in cost, because prices.json has no price for: ${esc(u.unpriced.join(', '))}.</p>` : ''}${late ? `<p class="dim">Your logs start on ${new Date(u.oldest).toLocaleDateString()}, so earlier days show zero. Claude Code deletes old logs by itself.</p>` : ''}
    <details><summary>Daily numbers</summary><table><thead><tr><th>Day</th><th class="num">Claude cost</th><th class="num">Claude tokens</th><th class="num">Codex cost</th><th class="num">Codex tokens</th></tr></thead><tbody>${u.days.toReversed().map((d) => `<tr><td>${d.day}</td><td class="num">${money(d.Claude.cost)}</td><td class="num">${compact(d.Claude.tokens)}</td><td class="num">${money(d.Codex.cost)}</td><td class="num">${compact(d.Codex.tokens)}</td></tr>`).join('')}</tbody></table></details></div>
    <div class="cols">${table('Models', u.models, (n) => n)}${table('Folders', u.workspaces, short)}</div>`;
  press($('#by'), by);
  press($('#range'), days);
  $('#by').onclick = (e) => { if (e.target.dataset.v) { by = e.target.dataset.v; go('usage'); } };
  $('#range').onclick = (e) => { if (e.target.dataset.v) { days = Number(e.target.dataset.v); go('usage'); } };
  const draw = () => $('#chart') && chart($('#chart'), u.days);
  draw();
  addEventListener('resize', draw);
  cleanup = () => removeEventListener('resize', draw);
}
function chart(el, data) {
  const W = el.clientWidth, H = 210, L = 52, R = 12, T = 12, B = 24, show = by === 'cost' ? money : compact;
  const max = Math.max(...data.flatMap((d) => [d.Claude[by], d.Codex[by]]), by === 'cost' ? .01 : 1);
  const raw = max / 3, mag = 10 ** Math.floor(Math.log10(raw)), step = [1, 2, 2.5, 5, 10].find((s) => s * mag >= raw) * mag, high = Math.ceil(max / step) * step;
  const x = (i) => L + i * (W - L - R) / (data.length - 1), y = (v) => H - B - v / high * (H - T - B);
  const label = (d) => new Date(`${d}T12:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  const ticks = Array.from({ length: Math.round(high / step) + 1 }, (_, i) => i * step);
  const line = (k) => data.map((d, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(d[k][by]).toFixed(1)}`).join('');
  el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Daily ${by === 'cost' ? 'cost' : 'tokens'}. The same numbers are in the Daily numbers table below.">
    ${ticks.map((v) => `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" stroke="rgb(255 240 230 / .1)"/><text x="${L - 8}" y="${y(v) + 4}" text-anchor="end">${show(v)}</text>`).join('')}
    ${[0, Math.floor((data.length - 1) / 2), data.length - 1].map((i, n) => `<text x="${x(i)}" y="${H - 6}" text-anchor="${['start', 'middle', 'end'][n]}">${label(data[i].day)}</text>`).join('')}
    ${['Codex', 'Claude'].map((k) => `<path d="${line(k)}L${x(data.length - 1)} ${y(0)}L${x(0)} ${y(0)}Z" fill="var(--${k.toLowerCase()})" opacity=".12"/><path d="${line(k)}" fill="none" stroke="var(--${k.toLowerCase()})" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>`).join('')}
    <g id="cross" hidden></g></svg><div id="tip" hidden></div>`;
  const svg = $('svg', el), tip = $('#tip'), cross = $('#cross');
  svg.onpointermove = (e) => {
    const i = Math.min(data.length - 1, Math.max(0, Math.round((e.clientX - svg.getBoundingClientRect().left - L) / (W - L - R) * (data.length - 1)))), d = data[i];
    cross.removeAttribute('hidden');
    cross.innerHTML = `<line x1="${x(i)}" x2="${x(i)}" y1="${T}" y2="${H - B}" stroke="var(--ink-2)"/>${['Codex', 'Claude'].map((k) => `<circle cx="${x(i)}" cy="${y(d[k][by])}" r="4.5" fill="var(--${k.toLowerCase()})" stroke="#1b161c" stroke-width="2"/>`).join('')}`;
    tip.hidden = false;
    tip.innerHTML = `<b>${label(d.day)}</b>${['Claude', 'Codex'].map((k) => `<div><i class="key" style="background:var(--${k.toLowerCase()})"></i>${k} ${show(d[k][by])}</div>`).join('')}`;
    tip.style.left = `${x(i) > W / 2 ? x(i) - tip.offsetWidth - 12 : x(i) + 12}px`;
  };
  svg.onpointerleave = () => { tip.hidden = true; cross.setAttribute('hidden', ''); };
}

// ---------- start ----------
document.body.classList.toggle('app', !!desktop);
await guard(async () => {
  try { S = await api('state'); } catch (e) { $('#page').innerHTML = `<div class="page"><h1>Aether OS</h1><p>${esc(e.message)}</p></div>`; return; }
  $('#nav').after(edge('nav'));
  $('#show').onclick = toggleBars;
  if (!PAGES[page] && !tabs().includes(page)) page = tabs()[0] ?? 'settings';
  drawNav();
  look();
  go(page);
  await refresh();
  listen();
  if (!S.settings.setup) setup(); else if (!S.settings.tour) tour();
  desktop?.onMessage(guard(async (m) => {
    if (m.page) return m.page === page ? null : go(m.page);
    if (m.bars) return toggleBars();
    if (m.idea) return $('dialog') ? null : jotIdea();
    if (page !== 'build') go('build');
    if (m.launch) await launch({ kind: m.launch });
    if (m.folder) await addFolder(m.folder);
    if (m.show && cards.has(m.show)) { select(m.show); reveal(m.show); cards.get(m.show).term.focus(); }
    if (m.clear) cards.get(chosen)?.term.clear();
    if (m.zoom === 'all') fitAll();
    else if ('zoom' in m) zoomTo(m.zoom ? view.z * m.zoom : 1, $('#canvas').clientWidth / 2, $('#canvas').clientHeight / 2);
  }));
  let down = false, n = 0;
  setInterval(async () => {
    if (document.hidden) return;
    try { await refresh(++n % 15 === 0); if (down) location.reload(); } catch (e) { if (!down) toast(e.message); down = true; }
  }, 2000);
  setInterval(miniUsage, 300_000);
})();
