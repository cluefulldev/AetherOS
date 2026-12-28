// The Memory page: what Claude and Codex remember, as notes to read, change and delete, and how the notes are connected.
import { $, api, desktop, esc, guard, launch, toast } from './app.js';
import { markdown } from './chat.js';
import { box, HUES, many } from './skills.js';

let M = null, find = ''; // the memory as the server last sent it
const GROUPS = ['Preferences', 'Projects', 'People', 'Decisions'];
const plain = (text) => text.replace(/^---\r?\n[\s\S]*?\n---\r?\n/, ''); // without the properties Obsidian can keep at the top
const hue = (group) => HUES[[...new Set([...GROUPS, ...M.notes.map((n) => n.group)])].indexOf(group) % HUES.length];

// The three switches, for this page and for first-time setup. done() runs after each change.
export async function memorySwitches(el, done = () => {}) {
  M = await api('memory');
  let choosing = false;
  const draw = () => {
    const g = M.graph, line = (k, on, title, text) => `<label class="check"><input type="checkbox" data-switch="${k}" ${on ? 'checked' : ''}><span><b>${title}</b><br><span class="dim small">${text}</span></span></label>`;
    el.innerHTML = `<div class="stack switches">${M.problem ? `<p class="warn">${esc(M.problem)}</p>` : ''}
      ${line('on', M.on, 'Remember things about me', 'New Claude and Codex chats that you open here know your notes and add to them. Claude normally asks before it changes one, Codex does not. What a chat reads goes to its AI, like everything else in the chat.')}
      ${line('vault', M.vault || choosing, 'Keep the notes in Obsidian', M.vault ? `They are in ${esc(M.folder)}. Aether tells the AI about this folder only, not about the rest of your vault.` : 'The notes move into a folder of your vault. Switch it off and they move back.')}
      ${M.vault ? `<div class="row under"><button class="btn" data-open>${M.vaults.includes(M.vault) ? 'Open in Obsidian' : 'Show the folder'}</button>${M.vaults.includes(M.vault) ? '' : `<span class="dim small">In <a href="https://obsidian.md/download" target="_blank" rel="noopener noreferrer">Obsidian</a>, choose “Open folder as vault” and pick ${esc(M.vault)}.</span>`}</div>` : ''}
      ${choosing ? `<div class="stack under"><div class="wrap">${M.vaults.map((v) => `<button class="btn" data-vault="${esc(v)}" title="${esc(v)}">${esc(v.split(/[/\\]/).pop())}</button>`).join('')}<button class="btn" data-make>Make a new vault for me</button></div>
        <form class="row"><input name="vault" required placeholder="Or the path of your vault" aria-label="Path of your vault" style="flex:1">${desktop?.pickFolder ? '<button type="button" class="btn" data-pick>Choose…</button>' : ''}<button class="btn">Use it</button></form></div>` : ''}
      ${line('graph', g.on, 'Map the connections with Graphify', 'Draws which notes belong together, from the links in them. It works on this computer and asks no AI.')}
      ${g.on && !g.installed ? '<div class="row under"><button class="btn" data-get>Get Graphify</button><span class="dim small">It is not on this computer yet. This installs it from its maker, in a terminal you can see (about 180 MB).</span></div>' : ''}
      ${g.problem ? `<p class="warn under">${esc(g.problem)}</p>` : ''}</div>`;
  };
  const change = async (c) => { try { M = await api('memory/set', c); choosing = false; } finally { draw(); } if ('vault' in c || c.make) toast('The notes have moved. Chats that are open now still look in the old place, so open them again.'); done(); };
  el.onchange = guard(async (e) => {
    const k = e.target.dataset.switch;
    if (!k) return;
    if (k !== 'vault') return change({ [k]: e.target.checked });
    if (M.vault) return change({ vault: '' });
    choosing = e.target.checked;
    draw();
  });
  el.onsubmit = guard((e) => { e.preventDefault(); return change({ vault: e.target.vault.value }); });
  el.onclick = guard(async (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.vault) await change({ vault: b.dataset.vault });
    if ('make' in b.dataset) await change({ make: true });
    if ('open' in b.dataset) await api('memory/open', {});
    if ('pick' in b.dataset) { const p = await desktop.pickFolder(); if (p) $('form', el).vault.value = p; }
    if ('get' in b.dataset) { b.closest('dialog')?.close(); await launch({ kind: 'shell', connect: 'graphify' }); toast('When it is done, go back to Memory.'); }
  });
  draw();
}

export async function memoryPage(el) {
  el.innerHTML = `<div class="page" id="memory"><div class="row"><h1>Memory</h1><input id="findNote" type="search" placeholder="Find a note" aria-label="Find a note" value="${esc(find)}" class="push"><button id="newNote" class="btn">New note</button></div>
    <div class="panel" id="switches"></div><div id="notes"></div><svg id="web" role="group" aria-label="How your notes are connected" hidden></svg></div>`;
  $('#findNote').oninput = (e) => { find = e.target.value; draw(); };
  $('#newNote').onclick = () => noteForm();
  const open = (e) => { const n = e.target.closest('[data-note]'); if (n && (e.type === 'click' || ['Enter', ' '].includes(e.key))) { e.preventDefault(); noteBox(n.dataset.note); } };
  $('#notes').onclick = open;
  $('#web').onclick = open;
  $('#web').onkeydown = open;
  const boxes = $('#switches');
  await memorySwitches(boxes, draw);
  if (!el.isConnected) return;
  draw();
  // The AI adds notes while this page is open.
  const again = async () => {
    if (!el.isConnected) return;
    if (!document.hidden) try {
      const was = JSON.stringify(M), had = JSON.stringify(M.graph.installed + M.graph.problem + M.problem);
      M = await api('memory');
      if (el.isConnected && JSON.stringify(M) !== was) { draw(); if (JSON.stringify(M.graph.installed + M.graph.problem + M.problem) !== had && !$('form', boxes)) memorySwitches(boxes, draw); }
    } catch { /* the main loop already tells the person */ }
    setTimeout(again, M.graph.busy ? 1000 : 5000);
  };
  setTimeout(again, 1000);
}
const changed = async () => { M = await api('memory'); draw(); };

function draw() {
  if (!$('#notes')) return;
  const q = find.trim().toLowerCase(), list = M.notes.filter((n) => `${n.title} ${n.group} ${n.text}`.toLowerCase().includes(q));
  const groups = [...new Set([...GROUPS, ...list.map((n) => n.group).sort()])].filter((g) => list.some((n) => n.group === g));
  $('#notes').innerHTML = groups.map((g) => {
    const mine = list.filter((n) => n.group === g);
    return `<section style="--hue:${hue(g)}"><h2><i class="dot" style="background:var(--hue)"></i> ${esc(g)} <span class="dim">${mine.length}</span></h2><div class="team">${mine.map((n) => `<button data-note="${esc(n.id)}"><b>${esc(n.title)}</b><span class="dim">${esc(plain(n.text).replace(/[#*`>[\]]/g, '').slice(0, 200))}</span><span class="foot dim">${new Date(n.at).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}</span></button>`).join('')}</div></section>`;
  }).join('') || `<p class="dim">${q ? 'No note has those words.' : M.on ? 'Nothing yet. Write a note, or tell Claude or Codex something about you in a new chat.' : 'Nothing is remembered yet. Switch it on above, or write the first note yourself.'}</p>`;
  drawWeb();
}

// ---------- the map ----------
// Notes push each other away and links pull them together, until it settles.
function spread(count, links) {
  const at = Array.from({ length: count }, (_, i) => [Math.cos(i * 2.4) * 45 * Math.sqrt(i + .5), Math.sin(i * 2.4) * 45 * Math.sqrt(i + .5)]);
  for (let t = 0; t < 200; t++) {
    const go = at.map(([x, y]) => [-x * .02, -y * .03]);
    const pull = (a, b, by) => { const dx = at[b][0] - at[a][0], dy = at[b][1] - at[a][1], d = Math.max(1, Math.hypot(dx, dy)), f = by(d) / d; go[a][0] += dx * f; go[a][1] += dy * f; go[b][0] -= dx * f; go[b][1] -= dy * f; };
    for (let a = 0; a < count; a++) for (let b = a + 1; b < count; b++) pull(a, b, (d) => -2600 / d / Math.max(12, d) * 6);
    for (const [a, b] of links) pull(a, b, (d) => (d - 90) * .06);
    const most = 14 * (1 - t / 200);
    go.forEach(([x, y], i) => { const k = Math.min(1, most / Math.max(.01, Math.hypot(x, y))); at[i][0] += x * k; at[i][1] += y * k; });
  }
  return at;
}
function drawWeb() {
  const svg = $('#web'), { links } = M.graph;
  svg.toggleAttribute('hidden', !M.graph.on || !links.length);
  if (!M.graph.on || !links.length) return;
  const now = JSON.stringify([links, M.notes.map((n) => n.id)]);
  if (svg.dataset.now === now) return;
  svg.dataset.now = now;
  // shortcut: the 200 most connected notes, a bigger map needs a faster layout
  const ties = (n) => links.filter((l) => l.includes(n.id)).length, notes = M.notes.map((n) => ({ ...n, ties: ties(n) })).sort((a, b) => b.ties - a.ties).slice(0, 200), index = new Map(notes.map((n, i) => [n.id, i]));
  const lines = links.map((l) => l.map((id) => index.get(id))).filter((l) => l.every((i) => i !== undefined)), at = spread(notes.length, lines);
  const xs = at.map((p) => p[0]), ys = at.map((p) => p[1]), left = Math.min(...xs) - 80, top = Math.min(...ys) - 30, W = Math.max(760, Math.max(...xs) + 80 - left), H = Math.max(...ys) + 45 - top;
  svg.setAttribute('viewBox', `${left - (W - (Math.max(...xs) + 80 - left)) / 2} ${top} ${W} ${H}`);
  svg.innerHTML = lines.map(([a, b]) => `<line x1="${at[a][0]}" y1="${at[a][1]}" x2="${at[b][0]}" y2="${at[b][1]}"/>`).join('')
    + notes.map((n, i) => { const [x, y] = at[i], r = 5 + Math.min(7, n.ties * 1.5); return `<g role="button" tabindex="0" data-note="${esc(n.id)}" aria-label="${esc(n.title)}, ${many(n.ties, 'connection')}"><circle cx="${x}" cy="${y}" r="${r * 2}" fill="${hue(n.group)}" opacity=".15"/><circle cx="${x}" cy="${y}" r="${r}" fill="${hue(n.group)}"/><text x="${x}" y="${y + r * 2 + 11}" text-anchor="middle">${esc(n.title.length > 24 ? `${n.title.slice(0, 23)}…` : n.title)}</text></g>`; }).join('');
}

// ---------- one note ----------
function noteBox(id) {
  const n = M.notes.find((x) => x.id === id);
  if (!n) return toast('That note no longer exists.');
  // [[Title]] leads to that note, as in Obsidian.
  const text = markdown(plain(n.text)).replace(/\[\[([^\]|#]+)(?:#[^\]|]*)?(?:\|([^\]]+))?\]\]/g, (_, to, label) => `<button class="tie" data-to="${to}">${label ?? to}</button>`);
  const d = box(`<h1>${esc(n.title)}</h1><div class="panel skilltext"><div class="block">${text}</div></div><p class="dim small">${esc(n.group)}, changed ${new Date(n.at).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}</p>
    <div class="row"><button id="editNote" class="btn">Edit</button><button id="noNote" class="push">Delete</button></div>`);
  $('.block', d).onclick = (e) => {
    const to = e.target.closest('[data-to]')?.dataset.to.trim().toLowerCase(), hit = to && M.notes.find((x) => [x.title, x.id.slice(0, -3)].some((k) => k.toLowerCase() === to));
    if (hit) noteBox(hit.id); else if (to) toast('There is no note with that title yet.');
  };
  $('#editNote', d).onclick = () => noteForm(n);
  $('#noNote', d).onclick = () => {
    const e = box(`<h1>Delete “${esc(n.title)}”?</h1><p>New chats will not know it any more. This cannot be undone.</p><div class="row"><button id="keep" class="btn">Keep it</button><button id="really" class="btn push">Delete</button></div>`, false);
    $('#keep', e).onclick = () => e.close();
    $('#really', e).onclick = guard(async () => { await api('memory/remove', { id }); e.close(); await changed(); });
  };
}
function noteForm(n) {
  const d = box(`<h1>${n ? 'Edit note' : 'New note'}</h1><form class="stack"><label class="field"><span class="dim">Title</span><input name="title" required maxlength="80" value="${esc(n?.title)}" placeholder="How I like my emails"></label>
    <label class="field"><span class="dim">Group</span><input name="group" list="noteGroups" maxlength="80" value="${esc(n?.group ?? GROUPS[0])}"><datalist id="noteGroups">${[...new Set([...GROUPS, ...M.notes.map((x) => x.group)])].map((g) => `<option value="${esc(g)}">`).join('')}</datalist></label>
    <label class="field"><span class="dim">Note. Link to another one with [[its title]].</span><textarea name="text" required rows="10" maxlength="100000" placeholder="Short and friendly, and never more than five sentences.">${esc(n?.text)}</textarea></label><div class="row"><button class="btn push">Save</button></div></form>`);
  $('form', d).onsubmit = guard(async (e) => { e.preventDefault(); const { id } = await api('memory/save', { id: n?.id, seen: n?.at, ...Object.fromEntries(new FormData(e.target)) }); await changed(); noteBox(id); });
}
