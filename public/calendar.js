// The Calendar page: day, week and month, new events, ideas to drag onto a free hour, and the calendars it shows.
import { $, S, api, esc, go, guard, refresh, reveal, select, store, sure, toast } from './app.js';

const HOUR = 46, DAY = 86_400_000, STEP = 15;
const pad = (n) => String(n).padStart(2, '0');
const dayOf = (t) => { const d = new Date(t); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const noon = (day) => new Date(`${day}T12:00`);
const plus = (day, n) => { const d = noon(day); d.setDate(d.getDate() + n); return dayOf(d); };
const start = (day) => new Date(`${day}T00:00`).getTime();
const hm = (t) => `${pad(new Date(t).getHours())}:${pad(new Date(t).getMinutes())}`;
const clock = (t) => new Date(t).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
const show = (day, how) => noon(day).toLocaleDateString(undefined, how);
const FIRST = (() => { try { const l = new Intl.Locale(navigator.language); return (l.getWeekInfo?.() ?? l.weekInfo).firstDay % 7; } catch { return 0; } })();
const weekStart = (day) => plus(day, -((noon(day).getDay() - FIRST + 7) % 7));

let view, at = dayOf(Date.now()), C = null, todos = [], dragged = null;

// The days on screen for a view.
export function daysOf(v, day) {
  if (v === 'day') return [day];
  const first = weekStart(v === 'month' ? `${day.slice(0, 8)}01` : day);
  if (v === 'week') return Array.from({ length: 7 }, (_, i) => plus(first, i));
  const days = Array.from({ length: 42 }, (_, i) => plus(first, i));
  return days[35].slice(0, 7) === day.slice(0, 7) ? days : days.slice(0, 35);
}
const long = (e) => e.allDay || e.end - e.start >= DAY; // shown at the top, not between the hours
const covers = (e, day) => (e.allDay ? e.start <= day && e.end > day : e.start < start(plus(day, 1)) && Math.max(e.end, e.start + 1) > start(day));
// Puts events that overlap next to each other. Each gets a column and the number of columns.
export function lanes(events) {
  const out = [];
  let group = [], ends = [], last = -Infinity;
  const close = () => { for (const x of group) x.of = ends.length; group = []; ends = []; };
  for (const e of [...events].sort((a, b) => a.start - b.start || b.end - a.end)) {
    const end = Math.max(e.end, e.start + 20 * 60_000); // a very short event is still drawn 20 minutes tall
    if (e.start >= last) close();
    let lane = ends.findIndex((t) => t <= e.start);
    if (lane < 0) lane = ends.length;
    ends[lane] = end;
    last = Math.max(group.length ? last : -Infinity, end);
    const x = { e, lane, of: 1 };
    group.push(x);
    out.push(x);
  }
  close();
  return out;
}
const colorOf = (e) => (e.due ? '#f0c264' : C.calendars.find((c) => c.id === e.cal)?.color ?? '#f0b48f');
// Everything on the page: real events, changes that wait for the AI, and deadlines of deals.
function everything() {
  const waiting = C.pending.filter((p) => ['add', 'change'].includes(p.kind)).map((p) => ({ ...p, waiting: true }));
  const due = [...S.deals, ...S.sources.deals].filter((d) => d.due && !['paid', 'declined'].includes(d.stage)).map((d) => ({ id: `deal-${d.id}`, title: `${d.brand}: deadline`, start: d.due, end: plus(d.due, 1), allDay: true, due: true }));
  return [...C.events, ...waiting, ...due];
}

export function calendarPage(el) {
  el.innerHTML = `<div class="page" id="calendar"><div class="row"><h1>Calendar</h1><span class="seg" id="views">${['day', 'week', 'month'].map((v) => `<button data-view="${v}">${v[0].toUpperCase()}${v.slice(1)}</button>`).join('')}</span><button data-by="-1" aria-label="Earlier">‹</button><button data-by="0" class="btn">Today</button><button data-by="1" aria-label="Later">›</button><b id="span" class="clip"></b><button id="newEvent" class="btn push">New event</button></div>
    <div id="connectCal"></div>
    <form id="askCal" class="row"><input name="text" required maxlength="1000" autocomplete="off" aria-label="Ask your AI to change your calendar" placeholder="Ask your AI: lunch with Sam on Friday at 1" style="flex:1"><button class="btn">Ask</button></form>
    <div id="waiting"></div><div id="calBody"><div id="grid" class="panel"></div><aside id="calSide"></aside></div></div>`;
  C = null;
  view ??= store.get('calendarView', 'week'); // not at the top: the files import each other
  const page = $('#calendar');
  $('#views').onclick = (e) => { const v = e.target.dataset.view; if (v) { view = v; store.set('calendarView', v); load(true); } };
  page.addEventListener('click', guard(async (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.by) { const n = Number(b.dataset.by); at = !n ? dayOf(Date.now()) : view === 'month' ? `${dayOf(noon(`${at.slice(0, 8)}15`).getTime() + n * 30 * DAY).slice(0, 8)}01` : plus(at, n * (view === 'week' ? 7 : 1)); return load(true); }
    if (b.dataset.day) { at = b.dataset.day; view = 'day'; store.set('calendarView', view); return load(true); }
    if (b.dataset.session) { if (S.sessions.some((s) => s.id === b.dataset.session)) { go('build'); select(b.dataset.session); reveal(b.dataset.session); } else toast('That chat is closed.'); return; }
    if (b.dataset.forget) { await api('calendar/forget', { id: b.dataset.forget }); return load(); }
    if (b.dataset.event) { const x = everything().find((v) => key(v) === b.dataset.event); return x.due ? go('deals') : x.waiting ? toast('Your AI is still working on this one.') : edit(x); }
    if (b.id === 'newEvent') { const t = Math.ceil(Date.now() / 3_600_000) * 3_600_000, on = daysOf(view, at).includes(dayOf(t)) ? t : start(at) + 9 * 3_600_000; return edit({ title: '', start: on, end: on + 3_600_000, allDay: false }); }
  }));
  $('#askCal').onsubmit = guard(async (e) => { e.preventDefault(); await api('calendar/ask', { text: e.target.text.value }); e.target.reset(); toast('Your AI is on it.'); await load(); });
  const t = setInterval(() => { if (!page.isConnected) return clearInterval(t); if (!document.hidden && !dragged && !document.querySelector('dialog[open]') && !$('#connectCal').contains(document.activeElement)) load().catch(() => {}); }, 20_000);
  return load(true);
}
const key = (e) => `${e.id}@${e.start}`;

async function load(jump) {
  const days = daysOf(view, at), [c, t] = await Promise.all([api(`calendar?from=${start(days[0])}&to=${start(plus(days.at(-1), 1))}`), api('track')]);
  if (!$('#calendar') || days[0] !== daysOf(view, at)[0]) return;
  if (c.pending.length) await refresh(false); // the chat that does it can be newer than the page's list
  C = c;
  todos = [...t.ideas.slice(-8).reverse().map((i) => i.text), ...t.projects.flatMap((p) => p.todos.filter((x) => !x.done).map((x) => `${x.text} (${p.name})`))].slice(0, 20);
  draw(days, jump);
}
function draw(days, jump) {
  for (const b of $('#views').children) b.setAttribute('aria-pressed', b.dataset.view === view);
  $('#span').textContent = view === 'day' ? show(at, { weekday: 'long', month: 'long', day: 'numeric' }) : view === 'month' ? show(at, { month: 'long', year: 'numeric' }) : `${show(days[0], { month: 'short', day: 'numeric' })} – ${show(days[6], { month: 'short', day: 'numeric', year: 'numeric' })}`;
  connectPart();
  $('#waiting').innerHTML = C.pending.map((p) => { const s = S.sessions.find((x) => x.id === p.session); return `<div class="row waiting"><span class="clip">${{ add: 'Adding', change: 'Changing', remove: 'Deleting', ask: 'Asked' }[p.kind]}: ${esc(p.title)}</span><span class="${s?.status === 'Needs you' ? 'needs' : 'dim'}">${s?.status === 'Needs you' ? 'Your AI needs you' : s?.status === 'Working' ? 'Your AI is working' : p.kind === 'ask' ? 'Done, see the answer' : 'Waiting for your calendar to show it'}</span><button class="push" data-session="${p.session}">Open the chat</button><button data-forget="${p.id}" aria-label="Stop showing ${esc(p.title)}">✕</button></div>`; }).join('');
  const all = everything(), old = $('.hours')?.scrollTop;
  if (view === 'month') $('#grid').innerHTML = monthGrid(days, all); else {
    $('#grid').innerHTML = hoursGrid(days, all);
    $('.hours').scrollTop = jump || old === undefined ? Math.max(0, (days.includes(dayOf(Date.now())) ? Math.min(new Date().getHours() - 2, 12) : 8) * HOUR) : old;
  }
  drops();
  sidePart();
}

const chip = (e, day) => `<button class="chip-event ${e.waiting ? 'wait' : ''}" data-event="${esc(key(e))}" ${e.due || e.waiting ? '' : 'draggable="true"'} style="--c:${esc(colorOf(e))}" title="${esc(e.title)}">${long(e) || e.start < start(day) ? '' : `<span class="dim">${clock(e.start)}</span> `}${esc(e.title)}</button>`;
function hoursGrid(days, all) {
  const today = dayOf(Date.now()), cols = `style="--n:${days.length}"`;
  const head = days.map((d) => `<button data-day="${d}" ${d === today ? 'aria-current="date"' : ''}><span class="dim">${show(d, { weekday: 'short' })}</span> <b>${noon(d).getDate()}</b></button>`).join('');
  const top = days.map((d) => `<div data-allday="${d}">${all.filter((e) => long(e) && covers(e, d)).map((e) => chip(e, d)).join('')}</div>`).join('');
  const body = days.map((d) => {
    const a = start(d), b = start(plus(d, 1));
    const parts = all.filter((e) => !long(e) && covers(e, d)).map((e) => ({ ...e, whole: e, start: Math.max(e.start, a), end: Math.min(e.end, b) }));
    const y = (t) => (new Date(t).getHours() + new Date(t).getMinutes() / 60) * HOUR; // by the clock, so a day with a time change still lines up
    return `<div class="daycol" data-drop="${d}">${lanes(parts).map(({ e, lane, of }) => { const top = y(e.start), tall = Math.max(20, (e.end >= b ? 24 * HOUR : y(e.end)) - top); return `<button class="event ${e.waiting ? 'wait' : ''} ${tall < 36 ? 'short' : ''}" data-event="${esc(key(e.whole))}" ${e.waiting ? '' : 'draggable="true"'} style="--c:${esc(colorOf(e))};top:${top}px;height:${tall - 2}px;left:${lane / of * 100}%;width:calc(${100 / of}% - 3px)"><b>${esc(e.title)}</b> <span>${clock(e.whole.start)}${tall >= 36 && e.place ? ` · ${esc(e.place)}` : ''}</span></button>`; }).join('')}${d === today ? `<i class="now" style="top:${y(Date.now())}px"></i>` : ''}</div>`;
  }).join('');
  return `<div class="calhead" ${cols}><span></span>${head}</div><div class="caltop" ${cols}><span class="dim small">All day</span>${top}</div><div class="hours"><div class="calgrid" ${cols}><div class="ticks">${Array.from({ length: 24 }, (_, h) => `<span style="top:${h * HOUR}px">${h ? new Date(2026, 0, 1, h).toLocaleTimeString(undefined, { hour: 'numeric' }) : ''}</span>`).join('')}</div>${body}</div></div>`;
}
function monthGrid(days, all) {
  const today = dayOf(Date.now());
  return `<div class="month">${days.slice(0, 7).map((d) => `<span class="dim small">${show(d, { weekday: 'short' })}</span>`).join('')}${days.map((d) => { const some = all.filter((e) => covers(e, d)).sort((a, b) => long(b) - long(a) || new Date(a.start) - new Date(b.start)); return `<div data-allday="${d}" class="${d.slice(0, 7) === at.slice(0, 7) ? '' : 'other'}"><button data-day="${d}" ${d === today ? 'aria-current="date"' : ''} aria-label="${show(d, { month: 'long', day: 'numeric' })}">${noon(d).getDate()}</button>${some.slice(0, some.length > 4 ? 3 : 4).map((e) => chip(e, d)).join('')}${some.length > 4 ? `<button class="dim small" data-day="${d}">${some.length - 3} more</button>` : ''}</div>`; }).join('')}</div>`;
}

// ---------- dragging, and clicking on a free hour ----------
function drops() {
  const slot = (col, e) => { const y = e.clientY - col.getBoundingClientRect().top - (dragged?.grab ?? 0), m = Math.min(24 * 60 - STEP, Math.max(0, Math.round(y / HOUR * 60 / STEP) * STEP)); return new Date(`${col.dataset.drop}T${pad(Math.floor(m / 60))}:${pad(m % 60)}`).getTime(); };
  const begin = (e) => {
    const b = e.target.closest('[draggable]');
    if (!b) return;
    e.dataTransfer.setData('text/plain', b.textContent);
    dragged = b.dataset.todo ? { title: todos[b.dataset.todo], grab: 0 } : { event: everything().find((x) => key(x) === b.dataset.event), grab: b.matches('.event') ? e.clientY - b.getBoundingClientRect().top : 0 };
  };
  $('#calBody').ondragstart = begin;
  $('#calBody').ondragend = () => { dragged = null; mark(null); };
  const mark = (x) => { $('.landing')?.remove(); if (x) x.col.insertAdjacentHTML('beforeend', `<i class="landing" style="top:${(new Date(x.t).getHours() + new Date(x.t).getMinutes() / 60) * HOUR}px">${clock(x.t)}</i>`); };
  $('#grid').ondragover = (e) => { const col = e.target.closest('[data-drop], [data-allday]'); if (!dragged || !col) return; e.preventDefault(); if (col.dataset.drop) mark({ col, t: slot(col, e) }); };
  $('#grid').ondrop = guard(async (e) => {
    const col = e.target.closest('[data-drop], [data-allday]'), x = dragged;
    if (!x || !col) return;
    e.preventDefault();
    const day = col.dataset.allday, t = !day && slot(col, e), old = x.event;
    dragged = null;
    mark(null);
    const lasts = old && !old.allDay ? old.end - old.start : 3_600_000;
    let next = t ? { allDay: false, start: t, end: t + lasts } : { allDay: true, start: day, end: plus(day, 1) };
    // In the month view an event keeps its hour.
    if (day && old && !old.allDay && view === 'month') { const s = new Date(`${day}T${hm(old.start)}`).getTime(); next = { allDay: false, start: s, end: s + lasts }; }
    edit({ ...(old ?? { title: x.title }), ...next }, old);
  });
  $('#grid').onclick = (e) => { if (e.target.dataset.drop) { const t = slot(e.target, { clientY: e.clientY - HOUR / 4 }); edit({ title: '', start: t, end: t + 3_600_000, allDay: false }); } };
}

// ---------- one event ----------
const canWrite = () => C.calendars.filter((c) => (c.mac ? c.edit : true));
const straight = (cal) => C.calendars.find((c) => c.id === cal)?.mac;
function edit(x, was = x.id ? x : null) {
  const d = document.createElement('dialog'), list = canWrite(), own = was && C.calendars.find((c) => c.id === was.cal), fixed = own?.mac && !own.edit;
  const s = x.allDay ? { a: x.start, b: plus(x.end, -1), from: '09:00', to: '10:00' } : { a: dayOf(x.start), b: dayOf(x.end), from: hm(x.start), to: hm(x.end) };
  d.innerHTML = `<form class="stack"><h1>${was ? 'Event' : 'New event'}</h1>
    <input name="title" required maxlength="300" value="${esc(x.title)}" placeholder="What is it?" aria-label="Name">
    <label class="row"><input type="checkbox" name="allDay" ${x.allDay ? 'checked' : ''}> All day</label>
    <div class="when"><span>From</span><input type="date" name="a" required value="${s.a}" aria-label="First day"><input type="time" name="from" required value="${s.from}" aria-label="Start time"><span>To</span><input type="date" name="b" required value="${s.b}" aria-label="Last day"><input type="time" name="to" required value="${s.to}" aria-label="End time"></div>
    ${was || list.length < 2 ? '' : `<select name="cal" aria-label="Calendar">${list.map((c) => `<option value="${esc(c.id)}">${esc(c.name)}${c.from ? ` (${esc(c.from)})` : ''}</option>`).join('')}</select>`}
    <input name="place" maxlength="300" value="${esc(x.place ?? '')}" placeholder="Place or link" aria-label="Place or link"><textarea name="notes" rows="3" maxlength="5000" placeholder="Notes" aria-label="Notes">${esc(x.notes ?? '')}</textarea>
    ${was?.url || /^https?:\/\/\S+$/.test(was?.place ?? '') ? `<a target="_blank" rel="noopener" href="${esc(was.url || was.place)}">Open its link</a>` : ''}
    <p class="dim small" id="how"></p>
    <div class="row">${was && !fixed ? '<button type="button" id="dropEvent">Delete</button>' : ''}<button type="button" id="closeEvent" class="push">${fixed ? 'Close' : 'Cancel'}</button>${fixed ? '' : '<button class="btn" id="saveEvent"></button>'}</div></form>`;
  document.body.append(d);
  const f = $('form', d);
  const look = () => {
    f.from.hidden = f.to.hidden = f.allDay.checked;
    const direct = straight(was?.cal ?? f.cal?.value ?? list[0]?.id);
    $('#how', d).textContent = [fixed ? `The calendar ${own.name} can only be read.` : direct ? '' : 'Your AI makes this change in your real calendar. It shows up here once it is there.', was?.repeats && !fixed ? 'This event repeats. Only this one time changes.' : ''].filter(Boolean).join(' ');
    if (!fixed) $('#saveEvent', d).textContent = direct ? 'Save' : 'Let my AI do it';
  };
  // Moving the start keeps the length.
  let before = f.a.value + f.from.value;
  f.onchange = (e) => {
    if ([f.a, f.from].includes(e.target) && f.a.value && f.from.value) {
      const by = new Date(`${f.a.value}T${f.from.value}`) - new Date(`${before.slice(0, 10)}T${before.slice(10)}`), end = new Date(`${f.b.value}T${f.to.value}`).getTime() + by;
      if (Number.isFinite(end)) { f.b.value = dayOf(end); f.to.value = hm(end); }
      before = f.a.value + f.from.value;
    }
    look();
  };
  look();
  d.onclose = () => d.remove();
  $('#closeEvent', d).onclick = () => d.close();
  const done = async (r, words) => { d.close(); toast(r.asked ? 'Your AI is on it.' : words); await load(); };
  if ($('#dropEvent', d)) $('#dropEvent', d).onclick = (e) => sure(e.target, 'Delete it?', guard(async () => done(await api('calendar/remove', { was }), 'Deleted from your calendar.')));
  f.onsubmit = guard(async (e) => {
    e.preventDefault();
    const allDay = f.allDay.checked;
    await done(await api('calendar/save', { ...(was && { was }), cal: was?.cal ?? f.cal?.value ?? list[0]?.id, title: f.title.value, allDay, start: allDay ? f.a.value : new Date(`${f.a.value}T${f.from.value}`).getTime(), end: allDay ? plus(f.b.value, 1) : new Date(`${f.b.value}T${f.to.value}`).getTime(), place: f.place.value, notes: f.notes.value }), 'Saved in your calendar.');
  });
  d.showModal();
  if (!x.title) f.title.focus();
}

// ---------- which calendars ----------
const HELP = `<details><summary>Where is the private address?</summary><ul><li><b>Google:</b> on a computer, open <a target="_blank" rel="noopener" href="https://calendar.google.com/calendar/r/settings">Google Calendar settings</a>, choose your calendar on the left, then copy “Secret address in iCal format”.</li><li><b>Outlook:</b> open <a target="_blank" rel="noopener" href="https://outlook.live.com/calendar/0/options/calendar/SharedCalendars">Shared calendars in its settings</a>, publish your calendar and copy the ICS link.</li><li><b>iCloud:</b> in Calendar, share the calendar as a public calendar and copy its link. Anyone who has that link can read it.</li></ul><p>Keep the address to yourself. It stays on this computer.</p></details>`;
const linkForm = '<form id="linkCal" class="row"><input name="url" type="password" autocomplete="off" required maxlength="2000" placeholder="Paste a private calendar address (.ics)" aria-label="Private calendar address" style="flex:1"><button class="btn">Connect</button></form>';
let connecting = false;
function connectPart() {
  const none = !C.calendars.length && C.mac !== 'on', box = $('#connectCal'), problems = [C.macProblem, ...C.calendars.map((c) => c.problem && `${c.name}: ${c.problem}`)].filter(Boolean);
  const html = `${problems.map((p) => `<p class="warn">${esc(p)}</p>`).join('')}${none || connecting ? `<section class="panel stack"><h2>Connect your calendar</h2>${C.mac === 'off' ? '<div class="row"><button class="btn" id="macCal">Use this Mac’s calendars</button><span class="dim">Everything in Apple Calendar, also Google and Outlook accounts you added there. Aether can write to it too.</span></div>' : ''}${linkForm}${HELP}<p class="dim small">A private address is read only. Changes go to your AI, which needs your calendar connected too: <a target="_blank" rel="noopener" href="https://claude.ai/settings/connectors">connectors on claude.ai</a>.</p></section>` : ''}`;
  if (box.dataset.now === html) return;
  box.dataset.now = html;
  box.innerHTML = html;
  if ($('#macCal')) $('#macCal').onclick = guard(async (e) => { e.target.disabled = true; toast('macOS asks for permission now.'); try { await api('calendar/mac', { on: true }); connecting = false; } finally { e.target.disabled = false; } await load(); });
  if ($('#linkCal')) $('#linkCal').onsubmit = guard(async (e) => { e.preventDefault(); await api('calendar/link', { url: e.target.url.value }); connecting = false; toast('Connected.'); await load(); });
}
function sidePart() {
  $('#calSide').innerHTML = `<h2>Calendars</h2>${C.calendars.map((c) => `<div class="row"><label class="clip" title="${esc(c.from ?? '')}"><input type="checkbox" data-cal="${esc(c.id)}" ${c.on ? 'checked' : ''} style="accent-color:${esc(c.color)}"> ${esc(c.name)}</label>${c.mac ? '' : `<button class="push" data-unlink="${esc(c.id)}" aria-label="Disconnect ${esc(c.name)}">✕</button>`}</div>`).join('') || '<p class="dim">None yet.</p>'}
    <button id="moreCal" class="dim">Connect another</button>${C.mac === 'on' ? '<button id="macOff" class="dim">Stop using this Mac’s calendars</button>' : ''}
    <h2>Ideas and to-dos</h2>${todos.map((t, i) => `<div class="todo" draggable="true" data-todo="${i}">${esc(t)}</div>`).join('') || '<p class="dim">Ideas and open to-dos show up here.</p>'}${todos.length ? '<p class="dim small">Drag one onto a free hour.</p>' : ''}`;
  $('#calSide').onchange = guard(async (e) => { if (e.target.dataset.cal) { await api('calendar/show', { cal: e.target.dataset.cal, on: e.target.checked }); await load(); } });
  $('#calSide').onclick = guard(async (e) => {
    const b = e.target.closest('button');
    if (b?.dataset.unlink) sure(b, 'Disconnect?', guard(async () => { await api('calendar/unlink', { id: b.dataset.unlink }); await load(); }));
    if (b?.id === 'moreCal') { connecting = !connecting; connectPart(); }
    if (b?.id === 'macOff') sure(b, 'Stop using them?', guard(async () => { await api('calendar/mac', { on: false }); await load(); }));
  });
}

// What is left of today, for the Today page.
export async function agenda(box) {
  const day = dayOf(Date.now()), c = await api(`calendar?from=${start(day)}&to=${start(plus(day, 1))}`);
  if (!box?.isConnected) return;
  const left = c.events.filter((e) => e.allDay || e.end > Date.now());
  box.innerHTML = left.slice(0, 6).map((e) => `<div class="row line"><i class="dot" style="background:${esc(c.calendars.find((x) => x.id === e.cal)?.color ?? '#f0b48f')}"></i><span class="clip">${esc(e.title)}</span><span class="dim push">${e.allDay ? 'All day' : e.start <= Date.now() ? 'Now' : clock(e.start)}</span></div>`).join('')
    || `<p class="dim">${c.calendars.length ? 'Nothing left today.' : 'Your events show up here.'}</p>`;
  box.insertAdjacentHTML('beforeend', `<button class="dim" data-to="calendar">${c.calendars.length || c.mac === 'on' ? 'Open the calendar' : 'Connect your calendar'}</button>`);
}
