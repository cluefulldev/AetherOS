// The Projects section: a gallery, a board and a timeline of everything the person makes, and a page for each project.
import { $, S, addFolder, api, compact, desktop, esc, exact, go, guard, launch, reveal, select, short, store, sure, toast } from './app.js';
import { BACKGROUNDS, PLATFORMS, T, addEarned, day, earn, earned, fields, latest, live, options, picture, remove, save, sendPhoto, uid } from './pages.js';
import { HUES, box, many } from './skills.js';

const STATES = { idea: 'Idea', building: 'Building', live: 'Live', paused: 'Paused' };
const VIEWS = { gallery: 'Gallery', board: 'Board', timeline: 'Timeline' };
const ORDER = ['building', 'live', 'idea', 'paused'];
let up = {}; // project id -> whether its website answers
const project = (id) => T.projects.find((p) => p.id === id);
const change = (id, what) => save('projects', { id, ...what });
const next = (p) => p.todos.find((t) => !t.done);

// ---------- how a project looks ----------
const seed = (p) => [...p.id].reduce((n, c) => (n * 31 + c.charCodeAt(0)) >>> 0, 7);
const color = (p) => p.color || HUES[seed(p) % HUES.length];
const letter = (p) => p.icon || [...p.name][0].toUpperCase();
const style = (p) => `--hue:${color(p)};--at:${15 + seed(p) % 71}%`;
const cover = (p) => `<div class="cover" ${p.cover ? `style="background-image:url(${picture(p.cover)})"` : ''}></div>`;
// The ring around the icon fills up as the to-dos are done. A live project is a full one.
function ring(p) {
  const done = p.todos.filter((t) => t.done).length, part = p.status === 'live' ? 1 : p.todos.length ? done / p.todos.length : 0;
  return `<span class="eclipse ${p.status === 'live' ? 'lit' : ''}" role="img" aria-label="${p.todos.length ? `${done} of ${many(p.todos.length, 'to-do')} done` : 'No to-dos yet'}"><svg viewBox="0 0 48 48" aria-hidden="true"><circle cx="24" cy="24" r="21"/>${part ? `<circle class="part" cx="24" cy="24" r="21" pathLength="100" stroke-dasharray="${part * 100} 100"/>` : ''}</svg><i>${esc(letter(p))}</i></span>`;
}
const state = (p) => `<span class="state ${p.status}"><i></i>${STATES[p.status]}</span>`;
const site = (p) => p.url ? `<span class="row small"><i class="dot ${p.id in up ? up[p.id] ? 'up' : 'down' : ''}"></i><span class="dim">${p.id in up ? up[p.id] ? 'Online' : 'Not answering' : 'Checking'}</span></span>` : '';
// What its games, accounts and income add up to.
function numbers(p) {
  const games = T.games.filter((g) => p.linked?.includes(g.id)), channels = T.channels.filter((c) => p.linked?.includes(c.id));
  const sum = (list, k) => compact(list.reduce((n, x) => n + (latest(x)[k] ?? 0), 0)), made = [p.id, ...games.map((g) => g.id), ...channels.map((c) => c.id)].reduce((n, id) => n + earned(id), 0);
  return [...(games.length ? [['Playing now', sum(games, 'playing')], ['Visits', sum(games, 'visits')]] : []), ...(made ? [['Made', exact(made)]] : []), ...(channels.length ? [['Views', sum(channels, 'views')], ['Followers', sum(channels, 'followers')]] : [])];
}
const figures = (list) => list.map(([k, v]) => `<span><b>${v}</b> <span class="dim">${k}</span></span>`).join('');

// ---------- Jump back in ----------
const same = (p) => S.workspaces.find((w) => w.folder && w.folder === p.folder);
const openIn = (p) => { const w = same(p); return S.sessions.filter((s) => s.status !== 'Ended' && p.folder && (s.cwd === p.folder || s.workspace === w?.id)); };
const show = (id) => { go('build'); select(id); reveal(id); };
// Goes on with the chat that is open, or opens the workspace of the project with a new one.
async function jump(p) {
  if (!p.folder) { openProject(p.id); $('#project [name=folder]').focus(); return toast('Choose the folder this project is in.'); }
  const chat = openIn(p).find((s) => ['claude', 'codex'].includes(s.kind));
  if (chat) return show(chat.id);
  if (!same(p)) await addFolder(p.folder, p.name.slice(0, 60));
  await launch({ kind: S.tools.claude ? 'claude' : S.tools.codex ? 'codex' : 'shell', cwd: p.folder });
}
const jumpButton = (p) => `<button class="btn jump" data-jump>${p.folder ? 'Jump back in' : 'Choose a folder'}</button>`;

// ---------- going live ----------
async function move(p, status) {
  await change(p.id, { status });
  if (status === 'live' && p.status !== 'live') eclipse(project(p.id));
}
function eclipse(p) {
  const d = document.createElement('div');
  d.className = 'launching';
  d.style = style(p);
  d.innerHTML = `<div class="sun"><i></i></div><p role="status"><b>${esc(p.name)}</b><span>is live</span></p>`;
  const end = () => { d.remove(); removeEventListener('keydown', end, true); };
  d.onclick = end;
  addEventListener('keydown', end, true);
  setTimeout(end, 5200);
  document.body.append(d);
}

// ---------- the section ----------
export function projectsPage(el) {
  let view = store.get('projects', 'gallery');
  el.innerHTML = `<div class="page projects"><div class="row"><h1>Projects</h1><span class="seg" id="view" role="group" aria-label="View">${Object.entries(VIEWS).map(([k, v]) => `<button data-view="${k}">${v}</button>`).join('')}</span><button id="newProject" class="btn push">New project</button></div>
    <div id="cards"></div>
    <div class="panel"><h2>Idea inbox</h2><form id="idea" class="row"><input name="text" required maxlength="5000" autocomplete="off" placeholder="An idea for an app, a video or a game" aria-label="Idea" style="flex:1"><button class="btn">Save</button></form><div id="ideas"></div></div></div>`;
  const draw = () => {
    for (const b of $('#view').children) b.setAttribute('aria-pressed', b.dataset.view === view);
    const list = T.projects.toSorted((a, b) => ORDER.indexOf(a.status) - ORDER.indexOf(b.status));
    $('#cards').className = view === 'gallery' ? 'shelf' : view; // .gallery is the one for backgrounds
    $('#cards').innerHTML = !list.length ? '<button class="panel blank" data-new><b>Add your first project</b><span class="dim">An app, a game, a site or a channel. It gets its own page with to-dos, notes, links and chats.</span></button>' : { gallery, board, timeline }[view](list);
    $('#ideas').innerHTML = T.ideas.toReversed().map((i) => `<div class="row line" data-idea="${i.id}"><span style="flex:1">${esc(i.text)}</span><span class="dim small">${day(i.day)}</span><button class="btn" data-claude ${S.tools.claude ? '' : 'disabled title="Claude Code is not installed"'}>Start Claude</button><button class="btn" data-project>Make it a project</button><button data-drop aria-label="Remove idea">✕</button></div>`).join('') || `<p class="dim">Save ideas here the moment you have them.${desktop ? ' ⌘I works on every page.' : ''}</p>`;
  };
  $('#view').onclick = (e) => { if (e.target.dataset.view) { view = e.target.dataset.view; store.set('projects', view); draw(); } };
  $('#newProject').onclick = newProject;
  $('#idea').onsubmit = guard(async (e) => { e.preventDefault(); await save('ideas', { id: uid(), ...fields(e.target) }); e.target.reset(); draw(); });
  $('#ideas').onclick = guard(async (e) => {
    const b = e.target.closest('button'), idea = T.ideas.find((i) => i.id === b?.closest('[data-idea]').dataset.idea);
    if (!idea) return;
    if ('claude' in b.dataset) await launch({ kind: 'claude', prompt: idea.text });
    if ('project' in b.dataset) { await save('projects', { id: uid(), name: idea.text.slice(0, 80), status: 'idea', notes: idea.text.length > 80 ? idea.text : '' }); await remove('ideas', idea.id); draw(); }
    if ('drop' in b.dataset) sure(b, 'Remove?', guard(async () => { await remove('ideas', idea.id); draw(); }));
  });
  const cards = $('#cards'), of = (e) => project(e.target.closest('[data-id]')?.dataset.id);
  cards.onclick = guard(async (e) => {
    const p = of(e), b = e.target.closest('button');
    if (b && 'new' in b.dataset) return newProject();
    if (!p || !b) return;
    if ('jump' in b.dataset) await jump(p); else openProject(p.id);
  });
  cards.onchange = guard(async (e) => {
    const p = of(e);
    if ('state' in e.target.dataset) await move(p, e.target.value);
    if ('next' in e.target.dataset) { const t = next(p); await change(p.id, { todos: p.todos.map((x) => x === t ? { ...x, done: true } : x) }); }
    draw();
  });
  // The board: a card is dragged to another column. The list on the card does the same with the keyboard.
  let dragged = null;
  const column = (e) => e.target.closest('[data-column]'), light = (to) => { for (const c of cards.querySelectorAll('.over')) if (c !== to) c.classList.remove('over'); to?.classList.add('over'); };
  cards.ondragstart = (e) => { dragged = of(e)?.id ?? null; if (dragged) { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', project(dragged).name); } };
  cards.ondragover = (e) => { if (!dragged) return; const to = column(e); light(to); if (to) e.preventDefault(); };
  cards.ondragend = () => { dragged = null; light(null); };
  cards.ondrop = guard(async (e) => { const to = column(e)?.dataset.column, p = project(dragged); if (!to || !p) return; e.preventDefault(); dragged = null; if (p.status !== to) await move(p, to); draw(); });
  return live(el.firstChild, draw).then(() => check(el.firstChild, draw));
}
// Asks each website once whether it answers.
const check = async (page, draw) => {
  if (!T.projects.some((p) => p.url)) return;
  up = await api('live').catch(() => up);
  if (page?.isConnected && !page.contains(document.activeElement)) draw();
};

const step = (p) => { const t = next(p); return t ? `<label class="step"><input type="checkbox" data-next aria-label="Done: ${esc(t.text)}"><span><span class="dim small">Next</span><br><span class="two-lines">${esc(t.text)}</span></span></label>` : `<p class="step dim">${p.todos.length ? 'Everything is done.' : 'No next step yet.'}</p>`; };
const gallery = (list) => list.map((p) => `<article class="project" data-id="${p.id}" style="${style(p)}">${cover(p)}<div class="body"><div class="row">${ring(p)}<div class="row push">${site(p)}${state(p)}</div></div>
    <button class="open clip" data-open>${esc(p.name)}</button>${step(p)}
    ${numbers(p).length ? `<div class="figures">${figures(numbers(p).slice(0, 3))}</div>` : ''}<div class="foot">${jumpButton(p)}</div></div></article>`).join('') + '<button class="project blank" data-new><b>New project</b></button>';

const board = (list) => Object.entries(STATES).map(([k, v]) => {
  const mine = list.filter((p) => p.status === k);
  return `<section data-column="${k}" aria-label="${v}"><h2>${v} <span class="dim">${mine.length || ''}</span></h2>${mine.map((p) => `<article class="project small-card" draggable="true" data-id="${p.id}" style="${style(p)}"><div class="row">${ring(p)}<button class="open clip" data-open>${esc(p.name)}</button></div><p class="dim small two-lines">${esc(next(p)?.text ?? (p.todos.length ? 'Everything is done.' : 'No next step yet.'))}</p><select data-state aria-label="State of ${esc(p.name)}">${options(STATES, p.status)}</select></article>`).join('')}</section>`;
}).join('');

// One line per project, from its start to its launch, or to its target date.
function timeline(list) {
  const at = (d) => new Date(`${d}T12:00`).getTime(), dated = list.filter((p) => p.start).sort((a, b) => a.start.localeCompare(b.start)), rest = list.filter((p) => !p.start);
  const all = [T.today, ...dated.flatMap((p) => [p.start, p.due, p.launched])].filter(Boolean).sort(), a = new Date(at(all[0])), z = new Date(at(all.at(-1)));
  const from = new Date(a.getFullYear(), a.getMonth(), 1), to = new Date(z.getFullYear(), z.getMonth() + 1, 1), months = (to.getFullYear() - from.getFullYear()) * 12 + to.getMonth() - from.getMonth();
  const x = (d) => Math.min(100, Math.max(0, (at(d) - from) / (to - from) * 100)), every = Math.ceil(months / 12);
  const row = (p) => {
    const end = p.launched || (T.today > p.start ? T.today : p.start), l = x(p.start), w = Math.max(.6, x(end) - l), late = p.due && !p.launched && p.due < T.today;
    const words = `Started ${day(p.start)}${p.launched ? `, live since ${day(p.launched)}` : p.due ? `, ${late ? 'was planned for' : 'planned for'} ${day(p.due)}` : ''}`;
    return `<div class="lane" data-id="${p.id}" style="${style(p)}"><button class="open clip" data-open>${esc(p.name)}</button><div class="track" title="${words}"><span class="sr">${words}</span>${p.due && !p.launched && p.due > end ? `<i class="plan" style="left:${x(end)}%;width:${x(p.due) - x(end)}%"></i>` : ''}<i class="bar ${p.status}" style="left:${l}%;width:${w}%"></i>${p.launched ? `<i class="launch" style="left:${x(p.launched)}%"></i>` : ''}</div></div>`;
  };
  return `<div class="panel">${dated.length ? `<div class="lane months-row"><span></span><div class="track">${Array.from({ length: months }, (_, i) => i % every ? '' : `<span style="left:${(new Date(from.getFullYear(), from.getMonth() + i, 1) - from) / (to - from) * 100}%">${new Date(from.getFullYear(), from.getMonth() + i, 1).toLocaleDateString(undefined, { month: 'short', ...(months > 12 && { year: '2-digit' }) })}</span>`).join('')}</div></div>
    <div class="lanes"><div class="now-line"><i style="left:${x(T.today)}%"></i></div>${dated.map(row).join('')}</div>` : ''}
    ${rest.length ? `<p class="dim small">No start date yet: ${rest.map((p) => `<span data-id="${p.id}"><button data-open>${esc(p.name)}</button></span>`).join('')} Open one to add it.</p>` : ''}</div>`;
}

function newProject() {
  const d = box(`<h1>New project</h1><form class="stack"><label class="stack">Name<input name="name" required maxlength="200" autocomplete="off" placeholder="Night market game"></label><label class="stack">Where is it now?<select name="status">${options(STATES, 'building')}</select></label><label class="stack">What is the next step?<input name="todo" maxlength="500" autocomplete="off" placeholder="Draw the first map"></label><div class="row"><button class="btn push">Add project</button></div></form>`, false);
  $('form', d).onsubmit = guard(async (e) => {
    e.preventDefault();
    const { todo, ...rest } = fields(e.target), id = uid();
    await save('projects', { id, ...rest, todos: [{ text: todo }] });
    d.close();
    openProject(id);
  });
}

// ---------- the page of one project ----------
const ago = (t) => { const n = Math.round((Date.now() - t) / 864e5); return n < 1 ? 'Today' : n < 2 ? 'Yesterday' : new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }); };
export function openProject(id) {
  const el = $('#page').cloneNode(), p = project(id); // a new element, as go() makes, so the gallery stops listening
  $('#page').replaceWith(el);
  $('#plus').hidden = true; // that button changes the section, not one project
  const folders = { '': 'No folder yet', [S.home]: 'Home', ...Object.fromEntries(S.workspaces.filter((w) => w.folder).map((w) => [w.folder, w.name])), ...(p.folder && !S.workspaces.some((w) => w.folder === p.folder) && p.folder !== S.home && { [p.folder]: short(p.folder) }), ...(desktop && { pick: 'Choose a folder…' }) };
  el.innerHTML = `<div class="page projects" id="project"><button id="back" class="dim">‹ All projects</button><header id="hero"></header>
    <div class="halves"><div class="stack"><section class="panel"><h2>To-dos</h2><div id="todos"></div><form id="todo" class="row"><input name="todo" required maxlength="500" autocomplete="off" placeholder="What is left to do?" aria-label="New to-do" style="flex:1"><button class="btn">Add</button></form></section>
      <section class="panel"><h2>Notes</h2><textarea id="notes" rows="9" maxlength="20000" aria-label="Notes" placeholder="Plans, names, anything you want to find again">${esc(p.notes)}</textarea></section></div>
    <div class="stack"><section class="panel"><h2>Chats</h2><div id="chats"></div></section>
      <section class="panel"><h2>Numbers</h2><div id="numbers"></div></section>
      <section class="panel"><h2>Links</h2><div id="links"></div><form id="link" class="row"><input name="name" maxlength="200" autocomplete="off" placeholder="Name" aria-label="Name of the link" style="flex:1"><input name="url" required maxlength="500" autocomplete="off" placeholder="Web address" aria-label="Web address" style="flex:2"><button class="btn">Add</button></form></section>
      <section class="panel"><h2>Details</h2><form id="details" class="stack"><label class="pair">Name<input name="name" required maxlength="200" value="${esc(p.name)}"></label><label class="pair">Folder<select name="folder">${options(folders, p.folder)}</select></label><label class="pair">Website<input name="url" maxlength="500" placeholder="If it has one" value="${esc(p.url)}"></label>
        <label class="pair">Started<input type="date" name="start" value="${esc(p.start)}"></label><label class="pair">Planned for<input type="date" name="due" value="${esc(p.due)}"></label><label class="pair" id="launched">Live since<input type="date" name="launched"></label></form><button id="drop" class="dim">Remove project</button></section></div></div></div>`;
  const page = el.firstChild, now = () => project(id);
  const put = async (what) => { await change(id, what); if (page.isConnected) draw(); };
  const draw = () => {
    const p = now();
    if (!p) return go('projects'); // removed in another window
    $('#hero').style = style(p);
    $('#hero').innerHTML = `${cover(p)}<button id="dress" class="btn">Change look</button><div class="row">${ring(p)}<div class="title"><h1 class="clip">${esc(p.name)}</h1><div class="row">${p.url ? `${site(p)}<a class="small clip" target="_blank" rel="noopener" href="${esc(p.url)}">${esc(p.url.replace(/^https?:\/\/|\/$/g, ''))}</a>` : `<span class="dim small">${p.folder ? esc(short(p.folder)) : 'No folder yet'}</span>`}</div></div><select data-state class="push" aria-label="State of ${esc(p.name)}">${options(STATES, p.status)}</select>${jumpButton(p)}</div>`;
    const first = next(p);
    $('#todos').innerHTML = p.todos.map((t, i) => `<div class="row task"><label class="row" style="flex:1"><input type="checkbox" data-todo="${i}" ${t.done ? 'checked' : ''}><span class="${t.done ? 'dim done' : ''}">${esc(t.text)}</span></label>${t === first ? '<span class="badge">Next</span>' : t.done ? '' : `<button data-first="${i}" class="dim small">Do next</button>`}<button data-untodo="${i}" aria-label="Remove ${esc(t.text)}">✕</button></div>`).join('') || '<p class="dim">Add the first step. It shows up on the card.</p>';
    const list = numbers(p), all = [...T.games.map((g) => [g.id, g.name]), ...T.channels.map((c) => [c.id, `${c.handle} (${PLATFORMS[c.platform]})`])], free = all.filter(([k]) => !p.linked?.includes(k));
    $('#numbers').innerHTML = `${list.length ? `<div class="figures big">${figures(list)}</div>` : ''}${all.filter(([k]) => p.linked?.includes(k)).map(([k, v]) => `<div class="row"><span class="clip">${esc(v)}</span><button class="push" data-unlink="${k}" aria-label="Unlink ${esc(v)}">✕</button></div>`).join('')}
      ${free.length ? `<select id="linkUp" aria-label="Show the numbers of">${options({ '': 'Link a game or account…', ...Object.fromEntries(free) }, '')}</select>` : all.length ? '' : '<p class="dim">Add a game or an account in its section, then link it here to see its numbers.</p>'}${earn(p.id)}`;
    $('#links').innerHTML = (p.links ?? []).map((l, i) => `<div class="row"><a class="clip" target="_blank" rel="noopener" href="${esc(l.url)}">${esc(l.name || l.url.replace(/^https?:\/\/|\/$/g, ''))}</a><button class="push" data-unlinked="${i}" aria-label="Remove ${esc(l.name || l.url)}">✕</button></div>`).join('');
    const f = $('#details');
    $('#launched').hidden = !['live', 'paused'].includes(p.status);
    if (document.activeElement !== f.launched) f.launched.value = p.launched ?? '';
  };
  const chats = guard(async () => {
    const p = now(), running = openIn(p).filter((s) => ['claude', 'codex'].includes(s.kind)), old = p.folder ? await api(`chats?project=${encodeURIComponent(id)}`) : [];
    if (!page.isConnected) return;
    $('#chats').innerHTML = running.map((s) => `<button class="chatline" data-show="${s.id}"><i class="dot ${s.kind}"></i><span class="clip">${esc(s.title)}</span><span class="push ${s.status === 'Needs you' ? 'needs' : 'dim'} small">Open now · ${s.status}</span></button>`).join('')
      + old.map((c) => `<button class="chatline" data-resume="${esc(c.id)}" data-kind="${c.kind}" ${S.tools[c.kind] ? 'title="Go on with this chat"' : 'disabled title="Not installed"'}><i class="dot ${c.kind}"></i><span class="clip">${esc(c.title)}</span><span class="push dim small">${ago(c.at)}</span></button>`).join('')
      || `<p class="dim">${p.folder ? 'No chats in this folder yet.' : 'Choose a folder under Details, and your chats with Claude and Codex in it show up here.'}</p>`;
  });
  $('#back').onclick = () => go('projects');
  let timer;
  $('#notes').oninput = (e) => { clearTimeout(timer); const notes = e.target.value; timer = setTimeout(guard(() => change(id, { notes })), 500); };
  page.onsubmit = guard(async (e) => {
    e.preventDefault();
    const f = e.target;
    if (f.id === 'todo') { await put({ todos: [...now().todos, { text: f.todo.value }] }); f.reset(); }
    if (f.id === 'link') { await put({ links: [...now().links ?? [], fields(f)] }); f.reset(); }
    if (f.dataset.earn) { await addEarned(f); draw(); }
  });
  page.onchange = guard(async (e) => {
    const x = e.target, p = now();
    if ('state' in x.dataset) { await move(p, x.value); return draw(); }
    if (x.dataset.todo) return put({ todos: p.todos.map((t, i) => i === Number(x.dataset.todo) ? { ...t, done: x.checked } : t) });
    if (x.id === 'linkUp' && x.value) return put({ linked: [...p.linked ?? [], x.value] });
    if (x.form?.id !== 'details') return;
    if (x.value === 'pick' && x.name === 'folder') {
      const chosen = await desktop.pickFolder();
      if (chosen) x.add(new Option(short(chosen), chosen), 0);
      x.value = chosen ?? p.folder;
    }
    try { await put({ [x.name]: x.value }); } catch (error) { x.value = p[x.name] ?? ''; throw error; }
    if (x.name === 'folder') await chats();
    if (x.name === 'url') { x.value = now().url; delete up[id]; draw(); await check(page, draw); }
  });
  page.onclick = guard(async (e) => {
    const b = e.target.closest('button'), p = now();
    if (!b || !p) return;
    const { first, untodo, unlink, unlinked, resume, kind } = b.dataset;
    if ('jump' in b.dataset) await jump(p);
    if (b.dataset.show) show(b.dataset.show);
    if (resume) { if (!same(p)) await addFolder(p.folder, p.name.slice(0, 60)); await launch({ kind, resume, cwd: p.folder }); }
    if (first) await put({ todos: [p.todos[first], ...p.todos.filter((_, i) => i !== Number(first))] });
    if (untodo) await put({ todos: p.todos.filter((_, i) => i !== Number(untodo)) });
    if (unlink) await put({ linked: p.linked.filter((k) => k !== unlink) });
    if (unlinked) await put({ links: p.links.filter((_, i) => i !== Number(unlinked)) });
    if (b.id === 'dress') dress(id, draw);
    if (b.id === 'drop') sure(b, 'Remove it? Your files stay.', guard(async () => { clearTimeout(timer); await remove('projects', id); go('projects'); }));
  });
  draw();
  chats();
  live(page, draw).then(() => check(page, draw)).catch(() => {});
}
// Icon, color and picture of a project.
function dress(id, done) {
  const d = box('<h1>Change look</h1><div class="stack"></div>', false), body = d.lastChild;
  const draw = () => {
    const p = project(id);
    body.innerHTML = `<label class="stack">Icon<input name="icon" maxlength="16" autocomplete="off" placeholder="A letter or an emoji" value="${esc(p.icon)}"></label>
      <div class="stack">Color<div class="row swatches">${HUES.map((c, i) => `<button data-color="${c}" style="background:${c}" aria-label="Color ${i + 1}" aria-pressed="${c === color(p)}"></button>`).join('')}<input type="color" aria-label="Another color" value="${color(p)}"></div></div>
      <div class="stack">Cover<div class="gallery"><button data-cover="" aria-pressed="${!p.cover}" class="plain" style="${style(p)}"><span>Eclipse</span></button>${Object.entries(BACKGROUNDS).filter(([k]) => k !== 'glass').map(([k, v]) => `<button data-cover="${k}" aria-pressed="${p.cover === k}" style="background-image:url(${picture(k)})"><span>${v}</span></button>`).join('')}${p.cover?.startsWith('cover-') ? `<button data-cover="${p.cover}" aria-pressed="true" style="background-image:url(${picture(p.cover)})"><span>Yours</span></button>` : ''}<label class="add" tabindex="0"><input type="file" accept="image/*,.heic" hidden>Your picture</label></div></div>`;
  };
  const put = async (what) => { await change(id, what); draw(); done(); };
  body.onclick = guard(async (e) => { const b = e.target.closest('button'); if (b?.dataset.color) await put({ color: b.dataset.color }); if (b && 'cover' in b.dataset) await put({ cover: b.dataset.cover }); });
  body.onkeydown = (e) => { if (e.target.matches('.add') && ['Enter', ' '].includes(e.key)) { e.preventDefault(); $('input', e.target).click(); } };
  body.onchange = guard(async (e) => {
    const x = e.target;
    if (x.type === 'file' && x.files[0]) { toast('Adding your picture…'); await put({ cover: await sendPhoto(x.files[0], 'picture?cover') }); toast(''); }
    if (x.name === 'icon') await put({ icon: x.value });
    if (x.type === 'color') await put({ color: x.value });
  });
  draw();
}
