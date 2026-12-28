// The Skills page: every skill on this computer, marketplaces with more of them, and which folders to show.
import { $, S, api, compact, desktop, esc, go, guard, here, launch, refresh, reveal, select, toast } from './app.js';
import { markdown } from './chat.js';

export const HUES = ['#a99bff', '#ff9d6b', '#5fd0b4', '#ff86b3', '#f0c264', '#79b2ff', '#8fd98a', '#ff8f88'];
export const many = (n, word) => `${n.toLocaleString()} ${n === 1 ? word : `${word}s`}`;
const KIND = { claude: 'Claude', codex: 'Codex' };
let part = 'mine', group = null, find = '', shop = ''; // what the page shows, kept while the app is open

export function skillsPage(el) {
  el.innerHTML = `<div class="page" id="agents"><div class="row"><h1>Skills</h1><span class="seg" id="part"><button data-part="mine">My skills</button><button data-part="market">Marketplaces</button><button data-part="sync">Sync</button></span><button id="addSkill" class="btn push">Add a skill</button></div><div id="skills"></div></div>`;
  $('#part').onclick = (e) => { const b = e.target.closest('button'); if (b) { part = b.dataset.part; draw(); } };
  $('#addSkill').onclick = guard(addSkill);
  const again = () => { if (!el.isConnected) return removeEventListener('resize', again); if ($('#map') && !$('#map').hasAttribute('hidden')) drawMine(); };
  addEventListener('resize', again);
  draw();
}
const draw = () => guard(drawPart)(); // guard is not there yet while the files load, because they import each other
async function drawPart() {
  if (!$('#skills')) return;
  for (const b of $('#part').children) b.setAttribute('aria-pressed', b.dataset.part === part);
  await { mine: minePart, market: marketPart, sync: syncPart }[part]();
}
const changed = async () => { await refresh(); await draw(); };

// ---------- my skills ----------
function minePart() {
  $('#skills').innerHTML = `<div class="row"><input id="findSkill" type="search" placeholder="Find a skill" aria-label="Find a skill" value="${esc(find)}"><span class="dim" id="agentState"></span><button id="back" class="btn push">All groups</button></div><div class="groups" id="groups"></div><svg id="map" role="group" aria-label="Map of your skills"></svg><div id="team"></div>`;
  $('#findSkill').oninput = (e) => { find = e.target.value; drawMine(); };
  $('#groups').onclick = (e) => { const b = e.target.closest('button'); if (b) { go('build'); select(b.dataset.id); reveal(b.dataset.id); } };
  $('#back').onclick = () => { group = null; find = $('#findSkill').value = ''; drawMine(); };
  const open = (e) => {
    const g = e.target.closest('[data-dept]');
    if (!g || (e.type === 'keydown' && !['Enter', ' '].includes(e.key))) return;
    e.preventDefault();
    group = g.dataset.dept;
    drawMine();
  };
  $('#map').onclick = open;
  $('#map').onkeydown = open;
  $('#team').onclick = guard(async (e) => { const b = e.target.closest('[data-skill]'); if (b) await skillBox(b.dataset.skill); });
  drawGroups();
  drawMine();
}
export function drawGroups() {
  const working = S.sessions.filter((s) => s.status === 'Working').length;
  $('#agentState').textContent = `${many(S.skills.length, 'skill')}. ${S.sessions.length ? `${working} working, ${S.sessions.length - working} idle or ended.` : ''}`;
  const html = (S.workspaces.length ? S.workspaces : [{ id: '', name: 'Open now' }]).filter((w) => S.sessions.some((s) => s.workspace === w.id)).map((w) => `<div class="panel"><b>${esc(w.name)}</b>${S.sessions.filter((s) => s.workspace === w.id).map((s) => `<button data-id="${s.id}"><i class="dot ${s.kind}"></i><span class="clip">${esc(s.agent ? s.title : s.kind)}</span><span class="dim push">${esc(s.status)}</span></button>`).join('')}</div>`).join('');
  if ($('#groups').dataset.now !== html) { $('#groups').dataset.now = html; $('#groups').innerHTML = html; }
}
const card = (attr, s, foot) => `<button ${attr}><b>${esc(s.title)}</b><span class="dim">${esc(s.description)}</span><span class="foot">${foot}</span></button>`;
const uses = (s) => Object.keys(KIND).filter((k) => s.in[k] || (k === 'claude' && s.loose)).map((k) => `<span class="badge"><i class="dot ${k}"></i>${KIND[k]}</span>`).join('');
function drawMine() {
  const depts = [...new Set(S.skills.map((s) => s.group))], hue = (d) => HUES[depts.indexOf(d) % HUES.length], q = find.trim().toLowerCase();
  if (!depts.includes(group)) group = null;
  const cards = !!(q || group);
  $('#back').hidden = !cards;
  $('#map').toggleAttribute('hidden', cards || !depts.length);
  $('#team').hidden = !cards && !!depts.length;
  if (cards || !depts.length) {
    const team = S.skills.filter((s) => q ? `${s.title} ${s.name} ${s.description} ${s.group}`.toLowerCase().includes(q) : s.group === group).sort((a, b) => a.title.localeCompare(b.title, undefined, { numeric: true }));
    $('#team').style.setProperty('--hue', q ? HUES[0] : hue(group));
    $('#team').innerHTML = `<h2 class="depttitle"><i class="dot" style="background:var(--hue)"></i>${q ? 'Found' : esc(group ?? 'No skills yet')}<span class="dim small">${many(team.length, 'skill')}</span></h2>${team.length ? `<div class="team">${team.slice(0, 300).map((s) => card(`data-skill="${esc(s.id)}"`, s, uses(s))).join('')}</div>` : `<p class="dim">${q ? 'No skill has those words. Marketplaces has more.' : 'Add one, or choose what to show under Sync.'}</p>`}`;
    return;
  }
  const live = (s) => S.sessions.some((x) => x.agent === s.id && x.status !== 'Ended');
  // Big groups get a wider slice, so their skills have room, and small ones still have space for a name.
  const H = 640, W = Math.max(860, H * $('#map').clientWidth / Math.max(1, $('#map').clientHeight)), cx = W / 2, cy = H / 2, R = 240, inner = 104;
  const at = (r, a) => [cx + r * Math.cos(a), cy + r * Math.sin(a)].map((n) => +n.toFixed(1));
  const teams = depts.map((d) => S.skills.filter((a) => a.group === d)), sizes = teams.map((t) => Math.sqrt(t.length) + .8), all = sizes.reduce((a, b) => a + b, 0);
  let turn = -Math.PI / 2 - (sizes[0] ?? 0) / all * Math.PI;
  const slices = depts.map((d, i) => {
    const wedge = sizes[i] / all * 2 * Math.PI, mid = turn + wedge / 2, team = teams[i], half = Math.min(wedge * .47, Math.PI * .97), wide = 2 * half > Math.PI ? 1 : 0;
    turn += wedge;
    // Skills sit on up to four arcs, more of them on the longer outer arcs.
    const arcs = team.length < 5 ? [170] : team.length < 13 ? [146, 194] : team.length < 28 ? [130, 170, 210] : [120, 156, 192, 228];
    const sum = arcs.reduce((a, b) => a + b, 0), dots = [];
    arcs.forEach((r, k) => {
      const n = k === arcs.length - 1 ? team.length - dots.length : Math.round(team.length * r / sum);
      const span = Math.min(half * 2 * .84, (n - 1) * .27 + .001), size = n < 2 ? 7 : Math.max(2.5, Math.min(7, span * r / (n - 1) * .34));
      for (let j = 0; j < n; j++) dots.push([r, mid + (n === 1 ? 0 : (j / (n - 1) - .5) * span), size]);
    });
    const links = dots.map(([r, a]) => `M${at(46, mid + (a - mid) * .5)}Q${at(r * .62, mid + (a - mid) * .75)} ${at(r, a)}`).join('');
    const nodes = team.map((a, j) => { const [r, angle, size] = dots[j], [x, y] = at(r, angle); return `<g><title>${esc(a.title)}</title>${live(a) ? `<circle class="live" cx="${x}" cy="${y}" r="${size + 5}" fill="none" stroke="#fff" stroke-width="1.5"/>` : ''}<circle cx="${x}" cy="${y}" r="${size * 2.1}" fill="${hue(d)}" opacity=".14"/><circle cx="${x}" cy="${y}" r="${size}" fill="${hue(d)}"/></g>`; }).join('');
    const [lx, ly] = at(R + 24, mid), side = Math.cos(mid), anchor = side > .3 ? 'start' : side < -.3 ? 'end' : 'middle', down = ly + 5 + Math.sin(mid) * 12 - 8;
    const sector = `M${at(inner, mid - half)}L${at(R + 8, mid - half)}A${R + 8} ${R + 8} 0 ${wide} 1 ${at(R + 8, mid + half)}L${at(inner, mid + half)}A${inner} ${inner} 0 ${wide} 0 ${at(inner, mid - half)}`;
    return `<radialGradient id="g${i}" gradientUnits="userSpaceOnUse" cx="${cx}" cy="${cy}" r="${R + 8}"><stop offset=".42" stop-color="${hue(d)}" stop-opacity="0"/><stop offset="1" stop-color="${hue(d)}" stop-opacity=".2"/></radialGradient><radialGradient id="l${i}" gradientUnits="userSpaceOnUse" cx="${cx}" cy="${cy}" r="${R}"><stop offset=".2" stop-color="${hue(d)}" stop-opacity="0"/><stop offset=".8" stop-color="${hue(d)}"/></radialGradient>
      <g class="dept" role="button" tabindex="0" data-dept="${esc(d)}" aria-label="${esc(d)}, ${many(team.length, 'skill')}"><path d="M${at(40, mid - half)}L${at(R + 60, mid - half)}A${R + 60} ${R + 60} 0 ${wide} 1 ${at(R + 60, mid + half)}L${at(40, mid + half)}Z" fill="transparent"/><path class="sector" d="${sector}" fill="url(#g${i})"/><path d="M${at(R + 8, mid - half)}A${R + 8} ${R + 8} 0 ${wide} 1 ${at(R + 8, mid + half)}" fill="none" stroke="${hue(d)}" stroke-width="2" stroke-linecap="round" opacity=".75"/>
      <path class="links" d="${links}" fill="none" stroke="url(#l${i})"/>${nodes}<text x="${lx}" y="${down}" text-anchor="${anchor}" font-weight="600" style="font-size:16px">${esc(d)}</text><text class="sub" x="${lx}" y="${down + 17}" text-anchor="${anchor}" style="font-size:12px">${many(team.length, 'skill')}</text></g>`;
  }).join('');
  $('#map').setAttribute('viewBox', `0 0 ${W} ${H}`);
  $('#map').innerHTML = `<radialGradient id="halo"><stop offset=".3" stop-color="#ffe9dc" stop-opacity=".3"/><stop offset="1" stop-color="#ffe9dc" stop-opacity="0"/></radialGradient>
    <circle class="ring" cx="${cx}" cy="${cy}" r="${R + 8}"/><circle class="ring orbit" cx="${cx}" cy="${cy}" r="${inner - 12}" stroke-dasharray="2 9"/><circle class="ring" cx="${cx}" cy="${cy}" r="60"/>${slices}
    <circle cx="${cx}" cy="${cy}" r="88" fill="url(#halo)" pointer-events="none"/><circle cx="${cx}" cy="${cy}" r="35" fill="#000"/><image href="logo.png" x="${cx - 37}" y="${cy - 37}" width="74" height="74"/>`;
}

// ---------- windows ----------
export function box(html, wide = true) {
  $('dialog.skill')?.remove();
  const d = document.createElement('dialog');
  d.className = `skill ${wide ? 'wide-box' : ''}`;
  d.innerHTML = `<button class="shut" aria-label="Close">✕</button>${html}`;
  document.body.append(d);
  d.onclose = () => d.remove();
  $('.shut', d).onclick = () => d.close();
  d.showModal();
  return d;
}
const size = (n) => n < 1000 ? `${n} bytes` : `${compact(n / 1000)} KB`;
const fileList = (s) => `<details><summary>${many(s.files.length, 'file')}${s.scripts ? `, ${many(s.scripts, 'script')}` : ''}</summary><div class="files">${s.files.map((f) => `<div class="row"><span class="clip">${esc(f.path)}</span><span class="dim push">${size(f.size)}</span></div>`).join('')}</div></details>`;
const groupField = (now) => `<label class="field"><span class="dim">Group</span><input name="group" list="skillGroups" maxlength="40" value="${esc(now)}"><datalist id="skillGroups">${[...new Set(S.skills.filter((s) => s.place === 'aether').map((s) => s.group))].map((g) => `<option value="${esc(g)}">`).join('')}</datalist></label>`;
const fields = (s = {}) => `<label class="field"><span class="dim">Name</span><input name="title" required maxlength="80" value="${esc(s.title)}" placeholder="Newsletter writer"></label>
  <label class="field"><span class="dim">What it does and when to use it. Claude and Codex read this to decide.</span><textarea name="description" required maxlength="1024" rows="2" placeholder="Writes my weekly newsletter. Use when I ask for a newsletter or a recap.">${esc(s.description)}</textarea></label>
  <label class="field"><span class="dim">Instructions</span><textarea name="body" required rows="12" placeholder="How to do it, step by step.">${esc(s.body)}</textarea></label>`;
const read = (f) => Object.fromEntries(new FormData(f));

// One skill: what it says, where it works, and using, changing or deleting it.
async function skillBox(id) {
  const s = await api(`skill?id=${encodeURIComponent(id)}`), kinds = Object.keys(KIND).filter((k) => S.tools[k] && !(s.loose && k === 'codex'));
  const where = (k) => `<label class="check"><input type="checkbox" data-share="${k}" ${s.in[k] ? 'checked' : ''} ${s.in[k] === 'home' ? 'disabled' : ''}> Always there in ${KIND[k]}${s.in[k] === 'home' ? ' <span class="dim">(it lives there)</span>' : ''}</label>`;
  const d = box(`<h1>${esc(s.title)}</h1><p>${esc(s.description)}</p>
    ${kinds.length ? `<form id="use" class="row"><textarea name="prompt" rows="1" aria-label="Task" placeholder="What should it do?" style="flex:1;min-width:180px"></textarea>${S.workspaces.length ? `<select name="workspace" aria-label="Workspace">${S.workspaces.map((w) => `<option value="${w.id}" ${w.id === here ? 'selected' : ''}>${esc(w.name)}</option>`).join('')}</select>` : ''}${kinds.map((k) => `<button class="btn" value="${k}">Use with ${KIND[k]}</button>`).join('')}</form>` : '<p class="dim">Install Claude Code or Codex to use it from here.</p>'}
    ${s.loose ? '<p class="dim small">This is one of your own Claude Code agents. It works in Claude only.</p>' : `<div class="row">${Object.keys(KIND).map(where).join('')}</div>`}
    <div class="panel skilltext"><div class="block">${markdown(s.body)}</div></div>${fileList(s)}
    <p class="dim small clip" title="${esc(s.file)}">${esc(s.file)}</p>
    <div class="row"><button id="editSkill" class="btn">Edit</button><button id="noSkill" class="push">Delete</button></div>`);
  if ($('#use', d)) {
    $('#use', d).onsubmit = guard(async (e) => { e.preventDefault(); const v = read(e.target), kind = e.submitter?.value ?? kinds[0]; d.close(); await launch({ kind, agent: id, prompt: v.prompt.trim(), ...(v.workspace && { workspace: v.workspace }) }); });
    $('#use', d).prompt.onkeydown = (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); $('#use', d).requestSubmit(); } };
  }
  d.onchange = guard(async (e) => {
    const { share } = e.target.dataset;
    if (!share) return;
    try { await api('skill/share', { id, to: share, on: e.target.checked }); } catch (x) { e.target.checked = !e.target.checked; throw x; }
    toast(e.target.checked ? `${KIND[share]} can use it from the next time it starts.` : `It is no longer in ${KIND[share]}.`);
    await changed();
  });
  $('#editSkill', d).onclick = () => {
    const e = box(`<h1>Edit skill</h1><form class="stack">${fields(s)}${s.place === 'aether' ? groupField(s.group) : `<p class="dim small">This changes the original in ${esc(s.file)}.</p>`}<div class="row"><button class="btn push">Save</button></div></form>`);
    $('form', e).onsubmit = guard(async (x) => { x.preventDefault(); const r = await api('skill/save', { id, group: s.group, ...read(x.target) }); await changed(); await skillBox(r.id); });
  };
  $('#noSkill', d).onclick = () => {
    const also = Object.keys(KIND).filter((k) => s.in[k] === 'link' && !s.link).map((k) => KIND[k]).join(' and ');
    const e = box(`<h1>Delete “${esc(s.title)}”?</h1><p>${s.link ? 'This only removes the link in this folder. The original stays where it is.' : s.place === 'aether' ? 'It goes away from Aether OS.' : `This removes the original, so ${s.place.startsWith('claude') ? 'Claude' : s.place === 'codex' ? 'Codex' : 'other programs that use this folder'} will not have it any more.`}${also ? ` ${also} will not have it any more either.` : ''}</p><p class="dim small" style="overflow-wrap:anywhere">${esc(s.at)}</p>${s.link ? '' : '<p class="dim small">The files move to the folder “deleted-skills” in your Aether OS folder, in case you want them back.</p>'}<div class="row"><button id="keep" class="btn">Keep it</button><button id="really" class="btn push">Delete</button></div>`, false);
    $('#keep', e).onclick = () => e.close();
    $('#really', e).onclick = guard(async () => { await api('skill/remove', { id }); e.close(); toast(`“${s.title}” is deleted.`); await changed(); });
  };
}

async function addSkill() {
  const home = (await api('skill/places')).places[0].dirs[0];
  const d = box(`<h1>Add a skill</h1><div class="cols">
    <form id="askSkill" class="panel stack"><h2>Let Claude write it</h2><textarea name="text" rows="3" required maxlength="4000" aria-label="What should the skill do?" placeholder="Turn a video script into five short posts, in my tone"></textarea><button class="btn" ${S.tools.claude ? '' : 'disabled'}>Start Claude</button></form>
    <div class="panel stack"><h2>Upload</h2><p class="dim">A skill from Claude or anywhere else, as a .zip, .skill or .md file. In Claude, open the skill, press ⋯ and choose Download.</p><label class="btn pickfile" tabindex="0">Choose files<input type="file" multiple accept=".zip,.skill,.md" hidden></label></div>
    <div class="panel stack"><h2>From a marketplace</h2><p class="dim">Look through skills that others made and see what is inside before you add one.</p><button class="btn" data-to="market">Open marketplaces</button></div>
    <div class="panel stack"><h2>From a folder</h2><p class="dim">Show the skills of a folder on this computer. They stay where they are.</p><button class="btn" data-to="sync">Choose folders</button></div></div>
    <form id="write" class="stack"><h2>Write it yourself</h2>${fields()}${groupField(group && S.skills.some((s) => s.place === 'aether' && s.group === group) ? group : 'General')}<div class="row"><button class="btn push">Save skill</button></div></form>`);
  d.onclick = (e) => { const to = e.target.dataset.to; if (to) { d.close(); part = to; draw(); } };
  $('.pickfile', d).onkeydown = (e) => { if (['Enter', ' '].includes(e.key)) { e.preventDefault(); $('input', e.target).click(); } };
  $('[type=file]', d).onchange = guard(async (e) => {
    const added = [];
    try {
      for (const f of e.target.files) {
        const r = await fetch(`/api/skill/upload?${new URLSearchParams({ name: f.name, group: 'Uploaded' })}`, { method: 'POST', body: f }), x = await r.json();
        if (!r.ok) throw new Error(`${f.name}: ${x.error}`);
        added.push(...x.added);
      }
    } finally { e.target.value = ''; if (added.length) { part = 'mine'; await changed(); } }
    if (added.length === 1) return skillBox(added[0]);
    d.close();
    toast(`${many(added.length, 'skill')} added.`);
  });
  $('#askSkill', d).onsubmit = guard(async (e) => {
    e.preventDefault();
    const { text } = read(e.target);
    d.close();
    await launch({ kind: 'claude', cwd: S.home, prompt: `Write a new skill for me. Put it in its own new folder inside "${home}/General", named with lowercase letters and hyphens, as a SKILL.md file. It starts with a head between two --- lines with "name" (the same as the folder) and "description" (what it does and when to use it, in one or two sentences). Below that come clear, short instructions. Ask me if something important is not clear. What it should do: ${text}` });
  });
  $('#write', d).onsubmit = guard(async (e) => { e.preventDefault(); const r = await api('skill/save', read(e.target)); part = 'mine'; await changed(); await skillBox(r.id); });
}

// ---------- marketplaces ----------
async function marketPart() {
  const { markets } = await api('skill/places');
  if (!$('#skills') || part !== 'market') return;
  if (!markets.includes(shop)) shop = '';
  $('#skills').innerHTML = `<div class="row"><input id="findMarket" type="search" placeholder="Search all marketplaces" aria-label="Search all marketplaces"><form id="addMarket" class="row push"><input name="address" required placeholder="github.com/name/skills" aria-label="Address of a marketplace"><button class="btn">Connect</button></form></div>
    <div class="row chips"><button class="btn" data-shop="" aria-pressed="${!shop}">All</button>${markets.map((m) => `<span class="btn chip"><button data-shop="${esc(m)}" aria-pressed="${m === shop}">${esc(m)}</button><button data-leave="${esc(m)}" aria-label="Disconnect ${esc(m)}">✕</button></span>`).join('')}</div>
    <div id="goods"><p class="dim">Loading…</p></div>
    <p class="dim small">Any public GitHub repository with skills works as a marketplace. On skills.sh, copy the address of a skill and paste it above. Other people write these skills, so look at what is inside before you add one.</p>`;
  const found = [], problems = [];
  let left = markets.length;
  const show = () => {
    if (!$('#goods')) return;
    const q = $('#findMarket').value.trim().toLowerCase(), list = found.filter((s) => (!shop || s.repo === shop) && `${s.title} ${s.name} ${s.description}`.toLowerCase().includes(q)).sort((a, b) => a.title.localeCompare(b.title));
    $('#goods').innerHTML = `${problems.map((p) => `<p>${esc(p)}</p>`).join('')}${left ? '<p class="dim">Loading…</p>' : ''}${list.length ? `<div class="team" style="--hue:${HUES[5]}">${list.slice(0, 300).map((s) => card(`data-good="${found.indexOf(s)}"`, s, `<span class="dim">${esc(s.repo)}</span>${s.scripts ? `<span class="badge">${many(s.scripts, 'script')}</span>` : ''}${S.skills.some((x) => x.place === 'aether' && x.name === s.name) ? '<span class="badge">Added</span>' : ''}`)).join('')}</div>` : left || problems.length ? '' : '<p class="dim">Nothing here has those words.</p>'}`;
  };
  $('#findMarket').oninput = show;
  $('#goods').onclick = guard(async (e) => { const b = e.target.closest('[data-good]'); if (b) await goodBox(found[b.dataset.good]); });
  $('.chips').onclick = guard(async (e) => {
    const b = e.target.closest('button');
    if (b?.dataset.leave) { await api('market', { remove: b.dataset.leave }); return draw(); }
    if (!b) return;
    shop = b.dataset.shop;
    for (const x of $('.chips').querySelectorAll('[data-shop]')) x.setAttribute('aria-pressed', x === b);
    show();
  });
  $('#addMarket').onsubmit = guard(async (e) => {
    e.preventDefault();
    const b = $('button', e.target), before = markets.length;
    b.disabled = true;
    b.textContent = 'Looking…';
    try { const now = await api('market', { add: e.target.address.value }); if (now.length > before) shop = now.at(-1); await draw(); } finally { b.disabled = false; b.textContent = 'Connect'; }
  });
  for (const m of markets) api(`market?repo=${encodeURIComponent(m)}`).then((x) => found.push(...x.skills.map((s) => ({ ...s, repo: m }))), (e) => problems.push(e.message)).finally(() => { left--; show(); });
}
// What is inside, before anything is added.
async function goodBox({ repo, dir }) {
  const s = await api(`market/skill?${new URLSearchParams({ repo, dir })}`);
  const d = box(`<h1>${esc(s.title)}</h1><p>${esc(s.description)}</p><p class="dim small">From <a href="https://github.com/${esc(s.repo)}${s.sha ? `/tree/${esc(s.sha)}/${esc(s.dir)}` : ''}" target="_blank" rel="noopener noreferrer">${esc(s.repo)} on GitHub</a></p>
    ${s.scripts ? `<p class="warn">It brings ${many(s.scripts, 'script')} that Claude or Codex may run on this computer. Add it only if you trust ${esc(s.repo)}.</p>` : ''}
    <form class="row"><button class="btn">Add to my skills</button>${groupField('Marketplace')}</form>
    <div class="panel skilltext"><div class="block">${markdown(s.body)}</div></div>${fileList(s).replace('<details>', '<details open>')}`);
  $('form', d).onsubmit = guard(async (e) => { e.preventDefault(); const r = await api('market/add', { repo: s.repo, dir: s.dir, sha: s.sha, group: e.target.group.value }); await refresh(); await skillBox(r.id); draw(); });
}

// ---------- sync ----------
async function syncPart() {
  const { places } = await api('skill/places');
  if (!$('#skills') || part !== 'sync') return;
  $('#skills').innerHTML = `<div class="panel stack"><h2>Show skills from</h2>${places.map((p) => `<div class="row place"><label class="check"><input type="checkbox" data-place="${esc(p.id)}" ${p.on ? 'checked' : ''} ${p.fixed ? 'disabled' : ''}><span><b>${esc(p.name)}</b> <span class="dim">${p.found ? many(p.count, 'skill') : 'Nothing there yet'}</span><br><span class="dim small">${p.dirs.map(esc).join('<br>')}</span></span></label>${p.added ? `<button class="push" data-gone="${esc(p.id)}">Remove</button>` : ''}</div>`).join('')}
    <form id="addPlace" class="row"><input name="folder" required placeholder="Path of a folder, such as ~/Documents/skills" aria-label="Path of a folder" style="flex:1">${desktop?.pickFolder ? '<button type="button" id="pickPlace" class="btn">Choose…</button>' : ''}<button class="btn">Add folder</button></form></div>
    <p class="dim small">Skills stay in their own folder and are read from there, so a change on either side shows up on the other. Open a skill to have it in Claude and Codex as well. Removing a folder here leaves its files alone.</p>`;
  $('#skills').onchange = guard(async (e) => { const id = e.target.dataset?.place; if (id) { await api('skill/place', { id, on: e.target.checked }); await changed(); } });
  $('#skills').onclick = guard(async (e) => { const id = e.target.dataset?.gone; if (id) { await api('skill/place', { remove: id }); await changed(); } });
  const add = async (folder) => { await api('skill/place', { folder }); await changed(); };
  $('#addPlace').onsubmit = guard(async (e) => { e.preventDefault(); await add(e.target.folder.value); });
  if ($('#pickPlace')) $('#pickPlace').onclick = guard(async () => { const p = await desktop.pickFolder(); if (p) await add(p); });
}
