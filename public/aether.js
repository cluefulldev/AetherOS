// The person's own tabs. A tab is a list of blocks; this file knows how to draw each block and nothing else runs.
import { sourcesBox } from './sources.js';
import { $, S, api, newTab, compact, exact, esc, go, guard, refresh, store, sure, toast } from './app.js';
import { markdown } from './chat.js';
import { accounts } from './connect.js';
import { calculate, narrow, numbers, perName, readCell, readTable } from './data.js';
import { arrange, edit, inOrder, placeOn } from './widgets.js';

const pick = (from, path) => String(path ?? '').split('.').filter(Boolean).reduce((x, k) => x?.[k], from);
const plain = (v) => v === undefined || v === null ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v);
const format = (v, as) => typeof v !== 'number' && (v === '' || v === null || !Number.isFinite(Number(v))) ? plain(v) || '–' : as === 'money' ? exact(Number(v)) : as === 'percent' ? `${Math.round(Number(v) * 100) / 100}%` : as === 'number' ? Number(v).toLocaleString() : plain(v);
const all = (blocks) => blocks.flatMap((b) => b.blocks ? [b, ...all(b.blocks)] : [b]);
const uses = (action, id) => new RegExp(`\\{\\{\\s*${id}\\b`).test(JSON.stringify(action));

// ---------- drawing ----------
function graph(rows, b, W, H = 200) {
  const all = rows.map((r) => [plain(pick(r, b.x)), b.calc === 'count' ? 1 : numbers([pick(r, b.y)])[0]]), data = (b.calc ? perName(all, b.calc) : all).slice(-120).filter(([, y]) => Number.isFinite(y));
  if (data.length < 2) return '<p class="dim">There is not enough to draw yet.</p>';
  const L = 52, B = 22, low = Math.min(0, ...data.map((d) => d[1])), high = Math.max(0, ...data.map((d) => d[1])) || 1, step = (W - L) / data.length;
  const x = (i) => L + step * (i + .5), y = (v) => 8 + (H - B - 8) * (1 - (v - low) / (high - low));
  return `<svg class="graph" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(`${b.y} by ${b.x}, from ${data[0].join(': ')} to ${data.at(-1).join(': ')}`)}">
    ${[low, (low + high) / 2, high].map((v) => `<line x1="${L}" x2="${W}" y1="${y(v)}" y2="${y(v)}" stroke="rgb(255 240 230 / .1)"/><text x="${L - 8}" y="${y(v) + 4}" text-anchor="end">${esc(compact(v))}</text>`).join('')}
    ${b.kind === 'bar' ? data.map(([, v], i) => `<rect x="${x(i) - Math.min(24, step * .7) / 2}" width="${Math.min(24, step * .7)}" y="${Math.min(y(v), y(0))}" height="${Math.max(1, Math.abs(y(v) - y(0)))}" rx="3" fill="var(--codex)"/>`).join('') : `<path d="${data.map(([, v], i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(v).toFixed(1)}`).join('')}" fill="none" stroke="var(--codex)" stroke-width="2" stroke-linejoin="round"/>`}
    ${b.kind === 'bar' && data.length < 7 ? data.map(([k], i) => `<text x="${x(i)}" y="${H - 5}" text-anchor="middle">${esc(k.slice(0, Math.max(3, Math.floor(step / 7))))}</text>`).join('') : `<text x="${L}" y="${H - 5}">${esc(data[0][0].slice(0, 20))}</text><text x="${W}" y="${H - 5}" text-anchor="end">${esc(data.at(-1)[0].slice(0, 20))}</text>`}
    ${data.map(([k, v], i) => `<rect x="${L + step * i}" width="${step}" y="0" height="${H - B}" fill="transparent"><title>${esc(k)}: ${v.toLocaleString()}</title></rect>`).join('')}</svg>`;
}
const web = (v) => typeof v === 'string' && /^https:\/\//.test(v) ? v : '';
// A picture, sound or film can arrive as a file, a web address or base64 text.
function media(v, type) {
  if (v?.file && v.type.startsWith(`${type}/`)) return v.file;
  if (web(v)) return v;
  if (typeof v !== 'string' || v.length < 40) return '';
  if (v.startsWith(`data:${type}/`)) return v;
  return /^[A-Za-z0-9+/\s]+=*$/.test(v) ? `data:${{ image: 'image/png', audio: 'audio/mpeg', video: 'video/mp4' }[type]};base64,${v}` : '';
}
// One number: a value as it is, or a sum over one column of a list.
const rowsOf = (b, v) => narrow(v.at(b.show), b, pick);
const value = (b, v) => { const x = rowsOf(b, v); return Array.isArray(x) && b.calc ? calculate(x.map((r) => pick(r, b.y)), b.calc) : x; };
function trend(b, v) {
  const rows = rowsOf(b, v), n = numbers(Array.isArray(rows) ? rows.slice(-120).map((r) => pick(r, b.y)) : []);
  if (n.length < 2) return '';
  const low = Math.min(...n), high = Math.max(...n), points = n.map((y, i) => `${(i / (n.length - 1) * 100).toFixed(2)} ${(37 - (high > low ? (y - low) / (high - low) : .5) * 34).toFixed(2)}`).join('L'), by = n.at(-1) - n[0], since = b.x ? plain(pick(rows.slice(-120)[0], b.x)) : '';
  return `${b.calc === 'last' ? `<span class="dim small">${by > 0 ? '▲' : by < 0 ? '▼' : ''} ${by ? esc(format(Math.abs(by), b.format ?? 'number')) : 'No change'}${since ? ` since ${esc(since)}` : ''}</span>` : ''}<svg class="trend" viewBox="0 0 100 40" preserveAspectRatio="none" aria-hidden="true"><path d="M${points}L100 40L0 40Z" fill="var(--codex)" opacity=".16"/><path d="M${points}" fill="none" stroke="var(--codex)" stroke-width="2" vector-effect="non-scaling-stroke" stroke-linejoin="round"/></svg>`;
}
const NONE = '<p class="dim">Nothing here yet.</p>';
const SHOW = {
  heading: (b, v) => `<h2>${esc(v.text(b.text))}</h2>`,
  text: (b, v) => markdown(v.text(b.text)),
  number: (b, v) => `<span class="dim">${esc(b.label)}</span><b class="big">${esc(format(value(b, v), b.format ?? 'number'))}</b>${b.trend ? trend(b, v) : ''}`,
  progress: (b, v) => { const [now, of] = [Number(value(b, v)), Number(v.at(b.of) ?? b.of)], part = of > 0 && now >= 0 ? Math.min(1, now / of) : 0; return `<div class="row"><span>${esc(b.label)}</span><span class="dim push">${esc(format(value(b, v), 'number'))} of ${esc(format(v.at(b.of) ?? b.of, 'number'))}</span></div><div class="meter"><i style="width:${part * 100}%"></i></div>`; },
  audio: (b, v) => { const src = media(v.at(b.show), 'audio'); return src ? `<div class="row"><audio controls src="${esc(src)}"></audio><a class="btn" href="${esc(src)}" download="${esc(v.at(b.show)?.name ?? 'audio.mp3')}">Save</a></div>` : ''; },
  image: (b, v) => { if (b.url !== undefined) return web(b.url) ? `<img src="${esc(b.url)}" alt="${esc(b.name ?? 'Picture')}">` : '<p class="dim">Paste the address of a picture in its settings.</p>'; const src = media(v.at(b.show), 'image'); return src ? `<img src="${esc(src)}" alt="Result"><div><a class="btn" href="${esc(src)}" download="${esc(v.at(b.show)?.name ?? 'image.png')}">Save</a></div>` : ''; },
  video: (b, v) => { const src = media(v.at(b.show), 'video'); return src ? `<video controls src="${esc(src)}"></video>` : ''; },
  table: (b, v) => { const rows = rowsOf(b, v); return !Array.isArray(rows) || !rows.length ? NONE : `<table><thead><tr>${b.columns.map((c) => `<th>${esc(c.label)}</th>`).join('')}</tr></thead><tbody>${rows.slice(0, 500).map((r) => `<tr>${b.columns.map((c) => { const x = pick(r, c.show); return `<td>${web(x) ? `<a href="${esc(x)}" target="_blank" rel="noopener noreferrer">Open ↗</a>` : esc(format(x, c.format))}</td>`; }).join('')}</tr>`).join('')}</tbody></table>${rows.length > 500 ? `<p class="dim">And ${rows.length - 500} more.</p>` : ''}`; },
  list: (b, v) => { const rows = rowsOf(b, v); return !Array.isArray(rows) || !rows.length ? NONE : rows.slice(0, 200).map((r) => { const link = web(pick(r, b.link)), image = b.image && media(pick(r, b.image), 'image'), title = esc(plain(pick(r, b.title))); return `<div class="row line item">${image ? `<img src="${esc(image)}" alt="">` : ''}<div>${link ? `<a href="${esc(link)}" target="_blank" rel="noopener noreferrer">${title}</a>` : `<b>${title}</b>`}${b.text ? `<div class="dim">${esc(plain(pick(r, b.text)).slice(0, 400))}</div>` : ''}</div></div>`; }).join(''); },
  chart: (b, v) => Array.isArray(v.at(b.show)) ? graph(rowsOf(b, v), b, v.width, v.height) : NONE,
  clock: () => { const d = new Date(); return `<b class="big">${d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}</b><span class="dim">${d.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })}</span>`; },
  countdown: (b) => { const n = Math.ceil((new Date(`${b.date.slice(0, 10)}T00:00`) - Date.now()) / 86_400_000); return `<span class="dim">${esc(b.label ?? '')}</span><b class="big">${n === 0 ? 'Today' : `${Math.abs(n)} ${Math.abs(n) === 1 ? 'day' : 'days'}${n < 0 ? ' ago' : ''}`}</b>`; },
  link: (b) => `<a class="btn wide" target="_blank" rel="noopener noreferrer" href="${esc(b.url)}">${esc(b.label)} ↗</a>`,
  code: (b, v) => { const x = v.at(b.show); return x === undefined ? '' : `<pre>${esc(typeof x === 'string' ? x : JSON.stringify(x, null, 2)).slice(0, 100_000)}</pre>`; },
};
const choices = (b, v) => (Array.isArray(b.options) ? b.options : (v.at(b.options.show) ?? [])).map?.((o) => typeof o !== 'object' || !o ? [o, o] : Array.isArray(b.options) ? [o.value, o.label ?? o.value] : [pick(o, b.options.value), pick(o, b.options.label)]) ?? [];
function input(b, v) {
  const now = v.inputs[b.id], name = `data-in="${esc(b.id)}" aria-label="${esc(b.label ?? b.id)}"`, hint = `placeholder="${esc(b.placeholder ?? '')}"`;
  const range = ['min', 'max', 'step'].map((k) => Number.isFinite(b[k]) ? `${k}="${b[k]}"` : '').join(' ') || 'step="any"';
  const field = {
    long: () => `<textarea rows="5" ${name} ${hint}>${esc(now)}</textarea>`,
    number: () => `<input type="number" ${range} ${name} ${hint} value="${esc(now)}">`,
    slider: () => `<span class="row"><input type="range" ${range} ${name} value="${esc(now)}"><output>${esc(now)}</output></span>`,
    toggle: () => `<input type="checkbox" ${name} ${now ? 'checked' : ''}>`,
    date: () => `<input type="date" ${name} value="${esc(now)}">`,
    file: () => `<input type="file" ${name} accept="${esc(b.accept ?? '')}">`,
    select: () => { const list = choices(b, v); return `<select ${name}>${list.length ? list.map(([k, l]) => `<option value="${esc(k)}" ${String(k) === String(now) ? 'selected' : ''}>${esc(l)}</option>`).join('') : '<option value="">Nothing to choose yet</option>'}</select>`; },
  }[b.kind];
  return `<label class="field ${b.kind === 'toggle' ? 'flat' : ''}"><span class="dim">${esc(b.label ?? b.id)}</span>${field ? field() : `<input ${name} ${hint} autocomplete="off" value="${esc(now)}">`}</label>`;
}

export async function deleteTab(id) {
  await api('tab/remove', { id });
  for (const k of ['tab', 'late', 'ask']) localStorage.removeItem(`${k}-${id}`);
  await refresh();
}

// ---------- the page ----------
let current = null; // the tab on screen, for the plus button
// id is one of the person's tabs, or "page-" and a built-in page. That page is already drawn, and its parts become widgets here.
export async function myTabPage(el, id, start = false) {
  let t = await api(`tab?id=${encodeURIComponent(id)}`), timers = [], ask = store.get(`ask-${id}`, ''), editing = start || (!!t.spec && !t.spec.blocks.length && !id.startsWith('page-')), spec = t.spec, editor = null;
  if (!el.isConnected) return;
  const page = id.startsWith('page-') ? el.firstChild : null, parts = page && partsOf(page);
  // What is typed here is kept by the server. "late" is what it has not confirmed yet, and "tab" is where older versions kept everything.
  const unsent = { ...Object.fromEntries(Object.entries(store.get(`tab-${id}`, {})).filter(([k]) => !(k in t.typed))), ...store.get(`late-${id}`, {}) };
  const v = { inputs: { ...t.typed, ...structuredClone(unsent) }, results: {}, chats: {}, running: new Set(), at: (p) => pick({ ...v.inputs, ...Object.fromEntries(all(spec.blocks).filter((b) => b.type === 'data').map((b) => [b.id, b.rows])), ...v.results }, p), text: (s) => String(s).replace(/\{\{\s*([\w.]+)\s*\}\}/g, (_, p) => plain(v.at(p))) };
  const alive = () => el.isConnected && $('.mytab', el)?.dataset.id === id;
  v.outer = new Map(); // element on the grid -> its block
  const on = (a) => a.ask !== undefined || a.own || t.services.find((s) => s.id === a.api)?.on;
  const inputs = () => all(spec.blocks).filter((b) => b.type === 'input');

  // Draws the blocks that show something again, without touching what the person is typing.
  const redraw = () => {
    for (const [d, b] of v.places) {
      if (b.type === 'chart') { v.width = Math.max(200, d.clientWidth || $('#blocks', el).clientWidth - 30); v.height = d.parentElement.classList.contains('widget') ? Math.max(90, d.clientHeight) : 200; }
      if (SHOW[b.type]) { const html = SHOW[b.type](b, v); if (d.dataset.now !== html) { d.dataset.now = html; d.innerHTML = html; } }
      if (b.type === 'button') { const x = $('button', d); x.disabled = v.running.has(b.run); if (!x.dataset.sure) x.textContent = v.running.has(b.run) ? 'Working…' : b.label; }
      if (b.type === 'input' && b.kind === 'select') {
        const list = choices(b, v);
        if (list.length && !list.some(([k]) => String(k) === String(v.inputs[b.id]))) v.inputs[b.id] = list[0][0];
        const html = input(b, v);
        if (d.dataset.now !== html && !d.contains(document.activeElement)) { d.dataset.now = html; d.innerHTML = html; }
      }
      if (b.type === 'chat') drawChat(d, b);
    }
  };
  const drawChat = (d, b) => {
    const said = v.chats[b.run] ??= [];
    $('.talkback', d).innerHTML = said.map((m) => `<div class="said ${m.role === 'user' ? 'you' : 'ai'}">${m.role === 'user' ? esc(m.content) : markdown(m.content)}</div>`).join('') + (v.running.has(b.run) ? '<p class="dim">…</p>' : '');
    $('.talkback', d).scrollTop = 1e6;
  };
  const run = async (name, extra = {}) => {
    if (v.running.has(name)) return null;
    v.running.add(name);
    redraw();
    try {
      const values = Object.fromEntries(inputs().filter((b) => b.kind !== 'file').map((b) => [b.id, v.inputs[b.id]]));
      const news = await api('tab/run', { id, action: name, inputs: { ...values, ...extra } });
      Object.assign(v.results, news);
      return news;
    } catch (e) {
      const now = await api(`tab?id=${encodeURIComponent(id)}`).catch(() => t), same = (x) => JSON.stringify(x.services);
      if (alive() && same(now) !== same(t)) { t = now; setTimeout(draw); }
      throw e;
    } finally { v.running.delete(name); if (alive()) redraw(); }
  };
  const auto = guard(async (changed, fresh = false) => {
    for (const [name, a] of Object.entries(spec.actions)) {
      if (!a.auto || !on(a) || (fresh && v.results[name] !== undefined) || (changed && !uses(a, changed))) continue;
      const needs = inputs().filter((b) => uses({ ...a, headers: 0 }, b.id));
      if (needs.some((b) => (b.required || uses(a.path, b.id)) && [undefined, null, ''].includes(v.inputs[b.id]))) continue;
      await run(name);
    }
  });

  const connect = (s) => `<form class="panel stack connect" data-api="${esc(s.id)}"><div><b>Connect ${esc(s.name)}</b> <span class="dim">${esc(s.host)}</span></div>
    <p class="dim">${s.saved ? 'Aether OS already has your key for this service. This section may use it once you connect.' : s.needsKey ? `${esc(s.help.text ?? 'Paste the API key from your account.')}${s.help.url ? ` <a href="${esc(s.help.url)}" target="_blank" rel="noopener noreferrer">Get a key</a>` : ''}` : 'This section gets its information from there. No key is needed.'}</p>
    <div class="row">${s.needsKey && !s.saved ? `<input type="password" name="key" required autocomplete="off" spellcheck="false" placeholder="Your ${esc(s.name)} key" aria-label="Your ${esc(s.name)} key" style="flex:1">` : ''}<button class="btn">Connect</button></div></form>`;
  const place = (blocks, box, outer = false) => {
    const onGrid = outer && box.classList.contains('grid');
    for (const b of outer ? inOrder(blocks) : blocks) {
      const d = document.createElement('div');
      d.className = `block ${b.type}`;
      if (onGrid) {
        const w = document.createElement('div');
        w.className = `widget ${['part', 'heading', 'row', 'panel', 'link'].includes(b.type) ? 'bare' : ''}`;
        if (b.name && b.type !== 'part') w.innerHTML = `<h2>${esc(b.name)}</h2>`;
        w.append(d);
        placeOn(w, b.at);
        box.append(w);
        v.outer.set(w, b);
      } else { box.append(d); if (outer) v.outer.set(d, b); }
      if (b.type === 'part') { const part = parts?.get(b.part); if (part) d.append(...part.els); else d.innerHTML = '<p class="dim">This part is not here any more.</p>'; continue; }
      if (b.type === 'note') {
        d.innerHTML = `<textarea aria-label="${esc(b.name || 'Note')}" data-note="${esc(b.id)}" placeholder="Type here…">${esc(v.inputs[b.id] ?? '')}</textarea>`;
        continue;
      }
      if (b.type === 'checklist') { drawList(d, b); continue; }
      if (b.type === 'data') { drawData(d, b); continue; }
      if (b.type === 'panel') { d.classList.add('panel'); if (b.title) d.innerHTML = `<h2>${esc(b.title)}</h2>`; place(b.blocks, d); continue; }
      if (b.type === 'row') { place(b.blocks, d); continue; }
      v.places.set(d, b);
      if (b.type === 'button') {
        d.innerHTML = `<button class="btn">${esc(b.label)}</button>`;
        const press = guard(async () => { const r = await run(b.run); if (r && b.into) { v.inputs[b.into] = plain(r[b.run]); const f = el.querySelector(`[data-in="${b.into}"]`); if (f) f.value = v.inputs[b.into]; keep(b.into); } });
        d.firstChild.onclick = () => b.confirm ? sure(d.firstChild, 'Are you sure?', press) : press();
      }
      if (b.type === 'input') { v.inputs[b.id] = b.kind === 'toggle' ? v.inputs[b.id] ?? b.value === true : v.inputs[b.id] ?? b.value ?? (b.kind === 'slider' ? b.min ?? 0 : ''); if (b.kind !== 'select') d.innerHTML = input(b, v); }
      if (b.type === 'chat') {
        d.innerHTML = `<div class="talkback"></div><form class="say"><textarea rows="1" aria-label="Message" placeholder="${esc(b.placeholder ?? 'Type a message')}"></textarea><button class="btn">Send</button></form>`;
        const box2 = $('textarea', d), said = v.chats[b.run] ??= [];
        box2.onkeydown = (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); $('form', d).requestSubmit(); } };
        $('form', d).onsubmit = guard(async (e) => {
          e.preventDefault();
          const message = box2.value.trim();
          if (!message || v.running.has(b.run)) return;
          said.push({ role: 'user', content: message });
          box2.value = '';
          try { await run(b.run, { message, messages: said }); said.push({ role: 'assistant', content: plain(v.at(b.show)) }); if (alive()) drawChat(d, b); } catch (x) { said.pop(); box2.value = message; redraw(); throw x; }
        });
      }
    }
  };
  let sending = false;
  const keep = guard(async (name) => {
    if (name) unsent[name] = structuredClone(v.inputs[name]);
    store.set(`late-${id}`, unsent);
    if (sending) return;
    sending = true;
    try {
      while (Object.keys(unsent).length) {
        const typed = { ...unsent };
        await api('tab/typed', { id, typed });
        for (const k of Object.keys(typed)) if (unsent[k] === typed[k]) delete unsent[k]; // the rest changed meanwhile
        store.set(`late-${id}`, unsent);
      }
    } finally { sending = false; }
  });
  if (Object.keys(unsent).length) keep();
  const drawList = (d, b) => {
    const items = Array.isArray(v.inputs[b.id]) ? v.inputs[b.id] : v.inputs[b.id] = [];
    d.innerHTML = `${items.map((x, i) => `<div class="row"><label class="check ${x.done ? 'done' : ''}"><input type="checkbox" data-tick="${i}" ${x.done ? 'checked' : ''}> ${esc(x.text)}</label><button class="push dim" data-untick="${i}" aria-label="Remove ${esc(x.text)}">✕</button></div>`).join('')}<form class="row"><input name="item" maxlength="300" autocomplete="off" placeholder="Add something" aria-label="Add something" style="flex:1;min-width:0"><button class="btn">Add</button></form>`;
    const changed = () => { keep(b.id); drawList(d, b); };
    d.onchange = (e) => { const i = e.target.dataset.tick; if (i !== undefined) { items[i].done = e.target.checked; changed(); } };
    d.onclick = (e) => { const i = e.target.dataset.untick; if (i !== undefined) { items.splice(i, 1); changed(); } };
    $('form', d).onsubmit = (e) => { e.preventDefault(); e.stopPropagation(); const text = e.target.item.value.trim(); if (!text) return; items.push({ text, done: false }); changed(); $('[name=item]', d).focus(); };
  };
  // A sheet to type in. Every change is saved in the tab, so graphs and numbers can use it.
  let saving = Promise.resolve();
  const drawData = (d, b, focus) => {
    const cols = b.columns;
    d.innerHTML = `<table><thead><tr>${cols.map((c, i) => `<th><input data-head="${i}" value="${esc(c.label)}" aria-label="Name of column ${i + 1}">${cols.length > 1 ? `<button class="dim" data-nocol="${i}" aria-label="Remove column ${esc(c.label)}">✕</button>` : ''}</th>`).join('')}<th></th></tr></thead><tbody>${b.rows.map((r, y) => `<tr>${cols.map((c, x) => `<td><input data-cell="${y} ${x}" value="${esc(r[c.show])}" aria-label="${esc(c.label)}, row ${y + 1}"></td>`).join('')}<td><button class="dim" data-norow="${y}" aria-label="Remove row ${y + 1}">✕</button></td></tr>`).join('')}</tbody></table>
      <div class="row"><button class="btn" data-row>Add row</button><button class="btn" data-column>Add column</button><label class="btn" tabindex="0">Import a CSV file<input type="file" accept=".csv,.tsv,.txt,text/csv" hidden></label></div>`;
    if (focus) d.querySelector(`[data-cell="${focus}"]`)?.focus();
    const empty = () => Object.fromEntries(cols.map((c) => [c.show, '']));
    const column = (label) => { let n = cols.length + 1; while (cols.some((c) => c.show === `c${n}`)) n++; cols.push({ label, show: `c${n}` }); for (const r of b.rows) r[`c${n}`] = ''; };
    const changed = (at) => { if (at !== undefined) drawData(d, b, at); redraw(); saving = saving.then(async () => { if (alive()) t = await api('tab/save', { id, spec }); }).catch((e) => toast(e.message)); };
    const fill = (table, y, x) => {
      for (let j = cols.length; j < Math.min(30, x + Math.max(...table.map((r) => r.length))); j++) column(`Column ${j + 1}`);
      table.forEach((r, i) => { const row = b.rows[y + i] ??= empty(); r.forEach((c, j) => { if (cols[x + j]) row[cols[x + j].show] = c; }); });
    };
    d.onchange = guard(async (e) => {
      e.stopPropagation();
      const { head, cell } = e.target.dataset, file = e.target.files?.[0];
      if (head !== undefined) { cols[head].label = e.target.value.trim() || `Column ${Number(head) + 1}`; return changed(); }
      if (cell) { const [y, x] = cell.split(' '); b.rows[y][cols[x].show] = readCell(e.target.value); return changed(); }
      if (!file) return;
      const [names, ...rows] = readTable(await file.text());
      if (!rows.length) return toast('That file needs a line with names and at least one row.');
      if (rows.length > 2000) return toast('A data set can hold up to 2,000 rows.');
      b.rows.splice(0);
      fill(rows, 0, 0);
      cols.length = Math.min(cols.length, Math.max(names.length, ...rows.map((r) => r.length)));
      cols.forEach((c, i) => { c.label = plain(names[i]) || `Column ${i + 1}`; });
      changed('');
    });
    d.onpaste = (e) => {
      const text = e.clipboardData.getData('text'), cell = e.target.dataset.cell;
      if (!cell || !/[\t\n]/.test(text.trim())) return;
      e.preventDefault();
      fill(readTable(text), ...cell.split(' ').map(Number));
      changed(cell);
    };
    d.onkeydown = (e) => {
      const cell = e.target.dataset.cell;
      if (e.key !== 'Enter' || !cell || e.isComposing) return;
      e.preventDefault();
      const [y, x] = cell.split(' ').map(Number);
      e.target.blur();
      if (y + 1 === b.rows.length) { b.rows.push(empty()); changed(`${y + 1} ${x}`); } else d.querySelector(`[data-cell="${y + 1} ${x}"]`).focus();
    };
    d.onclick = (e) => {
      const x = e.target.closest('button')?.dataset;
      if (!x) return;
      if ('row' in x) { b.rows.push(empty()); changed(`${b.rows.length - 1} 0`); }
      if ('column' in x) { if (cols.length >= 30) return; column(`Column ${cols.length + 1}`); changed(''); }
      if (x.norow !== undefined) { b.rows.splice(x.norow, 1); changed(''); }
      if (x.nocol !== undefined) sure(e.target, 'Remove?', () => { const [c] = cols.splice(x.nocol, 1); for (const r of b.rows) delete r[c.show]; changed(''); });
    };
  };
  const fillGrid = () => {
    const box = $('#blocks', el);
    v.places = new Map();
    v.outer = new Map();
    box.replaceChildren();
    box.className = spec.blocks.some((b) => b.at) || editing ? `grid ${editing ? 'editing' : ''}` : 'stack';
    place(spec.blocks, box, true);
    redraw();
  };

  const draw = () => {
    timers.forEach(clearInterval);
    timers = [];
    editor = null;
    if (t.building) editing = false;
    spec = t.spec && structuredClone(t.spec);
    v.results = { ...t.results };
    const news = `${t.building ? `<div class="panel row building"><span class="pulse"></span><div style="flex:1"><b>${spec ? 'Changing your section' : 'Putting your section together'}</b><div class="dim" id="status">${esc(t.building)}…</div><div class="dim clip">${esc(t.asked)}</div></div><button id="halt" class="btn">Stop</button></div>` : ''}
      ${t.problem ? `<div class="panel"><b>That did not work</b><p>${esc(t.problem)}</p></div>` : ''}
      ${t.services.filter((s) => !s.on).map(connect).join('')}`;
    if (page) {
      page.classList.add('mytab');
      page.dataset.id = id;
      if (!$('#blocks', el)) page.insertAdjacentHTML('beforeend', '<div id="news"></div><div id="blocks"></div>');
      $('#news', el).innerHTML = news;
    } else el.innerHTML = `<div class="page mytab" data-id="${esc(id)}"><div class="row">${editing ? `<input id="tabName" maxlength="40" value="${esc(spec.name)}" aria-label="Name of this section">` : `<h1>${esc(spec?.name ?? 'New section')}</h1>`}<span class="dim clip">${esc(spec?.about)}</span><button id="drop" class="push">Delete section</button></div>${news}<div id="blocks"></div></div>`;
    $('#editor', el)?.remove();
    el.firstChild.classList.toggle('narrow', editing);
    if (spec) {
      fillGrid();
      auto();
      for (const [name, a] of Object.entries(spec.actions)) if (a.every && on(a)) timers.push(setInterval(() => { if (!alive()) return timers.forEach(clearInterval); if (!document.hidden) run(name).catch(() => {}); }, a.every * 1000));
      timers.push(setInterval(() => { if (!alive()) return timers.forEach(clearInterval); for (const [d, b] of v.places) if (['clock', 'countdown'].includes(b.type)) { const html = SHOW[b.type](b, v); if (d.dataset.now !== html) { d.dataset.now = html; d.innerHTML = html; } } }, 1000));
    }
    if (editing) startEditing();
    if (t.building) {
      const wait = setInterval(async () => {
        if (!alive()) return clearInterval(wait);
        try {
          const now = await api(`tab?id=${encodeURIComponent(id)}`);
          if (!alive()) return;
          if (now.building) { $('#status', el).textContent = `${now.building}…`; return; }
          clearInterval(wait);
          t = now;
          await refresh();
          draw();
        } catch (e) { clearInterval(wait); toast(e.message); }
      }, 1000);
    }
  };
  const act = async (what) => { t = await api(`tab/${what}`, { id }); if (page && !t.spec.blocks.length && !editing) { await refresh(); return go(id.slice(5)); } draw(); await refresh(); };
  // Gives a page that was never changed its own parts as widgets, where they are now.
  const prepare = () => {
    if (page && !spec.blocks.length) spec.blocks = [...parts].map(([part, x]) => ({ type: 'part', part, label: x.label, at: x.at }));
    const high = new Map([...v.outer].map(([d, b]) => [b, d.offsetHeight + (d.classList.contains('widget') || b.type === 'panel' ? 0 : 28)]));
    arrange(spec.blocks, (b) => high.get(b));
  };
  const save = async (full = false) => {
    const was = t.building;
    t = await api('tab/save', { id, spec });
    if (full || was !== t.building) { draw(); return; }
    for (const k of Object.keys(v.results)) if (!spec.actions[k]) delete v.results[k];
    fillGrid();
    auto(undefined, true);
    $('#undo', el).hidden = !t.undo;
    refresh().catch(() => {});
  };
  const startEditing = guard(async () => {
    prepare();
    fillGrid();
    el.insertAdjacentHTML('beforeend', `<aside id="editor"><div class="row"><b>Edit this section</b><span class="push"><button id="undo" ${t.undo ? '' : 'hidden'}>Undo</button> <button id="done" class="btn">Done</button></span></div>${askForm()}<div id="widgets"></div></aside>`);
    editor = await edit({ el, get spec() { return spec; }, get places() { return v.places; }, get outer() { return v.outer; }, results: () => v.results, at: v.at, save, parts, redraw: (all) => { if (all) fillGrid(); else redraw(); } });
  });
  const askForm = () => `<form id="change" class="stack"><textarea name="text" rows="2" aria-label="Change this section" placeholder="Say what you want: “a graph of my views next to my to-dos”">${esc(ask)}</textarea><button class="btn wide" ${t.building ? 'disabled' : ''}>Ask Aether</button></form>`;
  const build = async (text) => {
    if (page && !spec.blocks.length) { prepare(); await api('tab/save', { id, spec }); }
    editing = false;
    t = await api('tab/build', { id, text });
    ask = '';
    store.set(`ask-${id}`, '');
    await refresh();
    draw();
  };
  current = {
    id, here: () => el.isConnected, askForm, build, act, get view() { return t; }, get editing() { return editing; },
    edit: () => { if (t.building) return toast('Aether is changing this section right now.'); editing = true; t = { ...t, spec }; draw(); },
    reset: async () => { await api('tab/remove', { id }); await refresh(); go(id.slice(5)); },
  };
  el.oninput = (e) => {
    if (e.target.name === 'text' && e.target.form.id === 'change') { ask = e.target.value; store.set(`ask-${id}`, ask); return; }
    if (e.target.dataset.note) { v.inputs[e.target.dataset.note] = e.target.value; keep(e.target.dataset.note); return; }
    const b = spec && inputs().find((x) => x.id === e.target.dataset.in);
    if (!b || b.kind === 'file') return;
    v.inputs[b.id] = b.kind === 'toggle' ? e.target.checked : ['number', 'slider'].includes(b.kind) && e.target.value !== '' ? Number(e.target.value) : e.target.value;
    if (b.kind === 'slider') e.target.nextElementSibling.textContent = e.target.value;
    keep(b.id);
  };
  el.onchange = guard(async (e) => {
    if (e.target.id === 'tabName') { spec.name = e.target.value.trim() || spec.name; e.target.value = spec.name; await save(); return; }
    const name = e.target.dataset.in, f = e.target.files?.[0];
    if (!name) return;
    if (f) {
      const r = await fetch(`/api/tab/file?${new URLSearchParams({ id, input: name, name: f.name })}`, { method: 'POST', headers: { 'content-type': f.type || 'application/octet-stream' }, body: f });
      if (!r.ok) throw new Error((await r.json()).error);
      v.inputs[name] = f.name;
    }
    redraw();
    await auto(name);
  });
  el.onclick = guard(async (e) => {
    const b = e.target.closest('button');
    if (b?.id === 'undo' && b.closest('#editor')) await act('undo');
    if (b?.id === 'done') { editing = false; if (page && !t.spec.blocks.length) return go(id.slice(5)); if (!spec.blocks.length) return go('today'); draw(); }
    if (b?.id === 'halt') await act('stop');
    if (b?.id === 'drop') sure(b, 'Delete it?', guard(async () => { await deleteTab(id); go('build'); }));
  });
  el.onsubmit = guard(async (e) => {
    if (e.target.id === 'change') {
      e.preventDefault();
      const text = e.target.text.value.trim();
      if (!text) return;
      await build(text);
    } else if (e.target.matches('.connect')) {
      e.preventDefault();
      t = await api('tab/connect', { id, api: e.target.dataset.api, key: e.target.key?.value });
      draw();
    }
  });
  if (page && !t.spec.blocks.length && !t.building && !editing && !t.problem) return;
  draw();
}

// The parts of a built-in page under its title. Each one keeps its name as long as the page has it.
const PART_NAMES = { skills: 'Skills',  tiles: 'Totals', add: 'Add', cards: 'Cards', now: 'Running now', goals: 'Goals', goal: 'Goals', ideas: 'Ideas', idea: 'Ideas' };
function partsOf(page) {
  const kids = [...page.children].slice(1).flatMap((x) => x.classList.contains('cols') && !x.id ? [...x.children] : [x]), parts = new Map(), W = page.clientWidth - 48, box = page.getBoundingClientRect();
  let first = [], before = null;
  kids.forEach((x, i) => {
    // Something hidden for now, such as a form that opens later, moves along with the part above it.
    if (x.getBoundingClientRect().height < 2) { (before?.els ?? first).push(x); return; }
    const key = x.id || $('[id]', x)?.id || `part${i + 1}`, r = x.getBoundingClientRect();
    const w = r.width > W * .8 ? 12 : Math.max(3, Math.round(r.width / W * 12));
    parts.set(parts.has(key) ? `${key}-${i}` : key, before = { els: [...first, x], label: $('h2', x)?.textContent.trim().slice(0, 40) || PART_NAMES[key] || key, x: Math.min(12 - w, Math.max(0, Math.round((r.left - box.left - 24) / W * 12))), top: r.top, w, h: Math.min(60, Math.max(1, Math.ceil((r.height + 12) / 56))) });
    first = [];
  });
  // Parts that stand next to each other stay next to each other.
  let y = 0, row = 0, top = null;
  for (const p of parts.values()) { if (top !== null && Math.abs(p.top - top) > 8) { y += row; row = 0; } top = p.top; row = Math.max(row, p.h); p.at = { x: p.x, y, w: p.w, h: p.h }; }
  return parts;
}

// The plus at the bottom right: change the tab on screen by saying what you want, or by hand.
export async function plus(page) {
  if ($('dialog.plus')) return;
  const id = page.startsWith('tab-') ? page.slice(4) : `page-${page}`;
  if (current?.id !== id || !current.here()) await myTabPage($('#page'), id);
  const c = current, t = c.view, d = document.createElement('dialog');
  d.className = 'plus';
  d.innerHTML = `<div class="row"><h1>Change this section</h1><button id="close" class="push" aria-label="Close">✕</button></div>${c.askForm()}
    <button id="byHand" class="btn wide"><b>Edit by hand</b><span class="dim">Add widgets, drag them around and resize them</span></button>
    <div class="row">${t.undo ? '<button id="back1">Undo the last change</button>' : ''}${c.id.startsWith('page-') && t.spec.blocks.length ? '<button id="original" class="push">Back to the original</button>' : ''}</div>`;
  document.body.append(d);
  d.onclose = () => d.remove();
  d.onclick = guard(async (e) => {
    const b = e.target.closest('button');
    if (e.target === d || b?.id === 'close') d.close();
    if (b?.id === 'byHand') { d.close(); c.edit(); }
    if (b?.id === 'back1') { d.close(); await c.act('undo'); }
    if (b?.id === 'original') sure(b, 'Undo all your changes here?', guard(async () => { d.close(); await c.reset(); }));
  });
  $('#change', d).onsubmit = guard(async (e) => { e.preventDefault(); const text = e.target.text.value.trim(); if (!text) return; d.close(); await c.build(text); });
  $('textarea', d).onkeydown = (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); $('#change', d).requestSubmit(); } };
  d.showModal();
  $('textarea', d).focus();
}


// ---------- Connections, on the Customize page ----------
export async function connections(box) {
  const c = await api('connections');
  if (!box.isConnected) return;
  box.innerHTML = `<div data-accounts></div>
    ${c.services.map((s) => `<div class="row line"><i class="dot"></i><span>${esc(s.name)}</span><span class="dim clip">${esc(s.origin.replace('https://', ''))}${s.tabs.length ? `, used by ${esc(s.tabs.join(', '))}` : ''}</span><button class="push" data-forget="${esc(s.origin)}">Disconnect</button></div>`).join('')}
    <div class="row line"><i class="dot"></i><span>Sources</span><span class="dim push clip">${S.sources.list.length ? esc(S.sources.list.map((s) => s.name).join(', ')) : 'Notion, Google Sheets, CSV files or any web API'}</span><button class="btn" data-sources>${S.sources.list.length ? 'Open' : 'Connect'}</button></div>
    <div class="wrap line">${S.myTabs.some((t) => t.name === 'ElevenLabs') ? '' : '<button class="btn" data-starter="elevenlabs">Add the ElevenLabs section</button>'}<button class="btn" data-newtab>Connect something else</button></div>
    <p class="dim small">Aether OS uses the Claude Code and Codex on this computer, with their own sign-in. Keys for other services stay on this computer and go only to that service.</p>`;
  accounts($('[data-accounts]', box), c);
  box.onclick = guard(async (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if ('newtab' in b.dataset) newTab();
    if ('sources' in b.dataset) sourcesBox({ done: () => { if (box.isConnected) connections(box); } });
    if (b.dataset.starter) { const t = await api('tab/add', { starter: b.dataset.starter }); await refresh(); go(`tab-${t.id}`); }
    if (b.dataset.forget) sure(b, 'Disconnect?', guard(async () => { await api('forget', { origin: b.dataset.forget }); connections(box); }));
  });
}
