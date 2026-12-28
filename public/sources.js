// Sources: where rows come from (Notion, Google Sheets, CSV files, web addresses), and what Brand Deals takes from them. Also its outreach log.
import { $, S, api, esc, refresh, sure } from './app.js';

const TO = { deals: 'Brand deals', log: 'Outreach log' }, STAGES = { talks: 'In talks', production: 'In production', paid: 'Paid', declined: 'Declined' };
const KINDS = { claude: ['Gmail, Drive and more', 'The connectors of your Claude account'], notion: ['Notion', 'Any of your databases'], sheet: ['Google Sheet', 'Shared by link, or private'], file: ['CSV file', 'From Excel, Numbers or anywhere'], link: ['Web address or API', 'Anything that answers with data'] };
export const options = (list, now) => Object.entries(list).map(([k, v]) => `<option value="${esc(k)}" ${k === String(now ?? '') ? 'selected' : ''}>${esc(v)}</option>`).join('');
const pad = (n) => String(n).padStart(2, '0'), today = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
export const day = (d) => d ? new Date(`${d}T12:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) : '';
export const pageLink = (r) => r.url ? `<a target="_blank" rel="noopener" href="${esc(r.url)}" aria-label="Open ${esc(r.brand ?? r.who)} in Notion">Notion ↗</a>` : `<span class="dim">${esc(r.from)}</span>`;
const count = (n) => `${n.toLocaleString()} ${n === 1 ? 'row' : 'rows'}`;
export const preview = (columns, rows, show = (r, c) => r[c.key]) => `<div class="scroll preview"><table><thead><tr>${columns.map((c) => `<th>${esc(c.name)}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${columns.map((c) => `<td>${esc(String(show(r, c) ?? '').slice(0, 80))}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
// The person puts this in their own private sheet. It answers only to someone who knows the secret word.
const script = (secret) => `const TAB = 1; // which tab of the sheet to show, 1 is the first one
function doGet(e) {
  const answer = (x) => ContentService.createTextOutput(JSON.stringify(x)).setMimeType(ContentService.MimeType.JSON);
  if (e.parameter.key !== '${secret}') return answer({ error: 'This script has another secret word.' });
  const book = SpreadsheetApp.getActiveSpreadsheet(), zone = book.getSpreadsheetTimeZone();
  return answer(book.getSheets()[TAB - 1].getDataRange().getValues()
    .map((row) => row.map((x) => x instanceof Date ? Utilities.formatDate(x, zone, 'yyyy-MM-dd') : x)));
}`;

// deals: also choose what goes on Brand Deals. pick(id): a widget wants one source, so choosing one ends it.
export function sourcesBox({ deals = false, pick, done = () => {} } = {}) {
  const d = document.createElement('dialog');
  d.className = 'skill wide-box';
  d.id = 'sources';
  document.body.append(d);
  d.onclose = () => { d.remove(); done(); };
  // Errors show in the box, because a message on the page would be behind it.
  const tell = (fn) => async (e) => {
    if (e?.type === 'submit') e.preventDefault();
    const b = e?.submitter ?? e?.currentTarget, p = $('.warn', d);
    if (p) p.textContent = '';
    if (b instanceof HTMLButtonElement) b.disabled = true;
    try { await fn(e); } catch (x) { const w = $('#oops', d); if (w) { w.textContent = x.message; w.scrollIntoView({ block: 'nearest' }); } } finally { if (b instanceof HTMLButtonElement) b.disabled = false; }
  };
  const show = (html) => { d.onclick = null; d.innerHTML = `<button class="shut" aria-label="Close">✕</button>${html}<p class="warn" role="alert" id="oops"></p>`; $('.shut', d).onclick = () => d.close(); const b = $('#back', d); if (b) b.onclick = tell(home); };
  const send = async (way, body = {}) => { const x = await api(`sources/${way}`, body); if (x.uses) S.sources = x; await refresh(); return x; };
  const BACK = '<button type="button" id="back">‹ Back</button>';
  const chosen = async (s) => { if (pick) { d.close(); return pick(s.id); } if (deals) return use(s.id); return one(s.id); };

  function home() {
    const { list, uses, notion } = S.sources;
    const used = (s) => uses.filter((u) => u.source === s.id);
    show(`<h1>${pick ? 'Choose a source' : 'Sources'}</h1><p class="dim">${deals ? 'Your deals and your outreach log can come from anywhere. Set a source up once, then say what it is for.' : 'Set a source up once, then use it on Brand Deals and in any widget.'} Aether only reads them, every five minutes, and connectors every fifteen.</p>
      ${list.map((s) => `<div class="panel stack src"><div class="row"><b class="clip">${esc(s.name)}</b><span class="dim small">${KINDS[s.kind][0]}, ${count(s.count)}${s.cut ? ' (the rest is left out)' : ''}${s.kind !== 'file' && s.at ? `, read at ${new Date(s.at).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}` : ''}</span><span class="push row">${pick ? `<button class="btn" data-pick="${s.id}">Use this</button>` : ''}<button data-one="${s.id}">Open</button></span></div>
        ${s.problem ? `<p class="warn">${esc(s.problem)}</p>` : ''}
        ${deals ? Object.entries(TO).map(([to, name]) => { const u = used(s).find((x) => x.to === to); return `<div class="row"><span class="dim">${name}</span>${u ? `<span>Shown</span><span class="push row"><button data-use="${s.id} ${to}">Change</button><button data-unuse="${u.id}">Stop</button></span>` : `<button class="push" data-use="${s.id} ${to}">Use it here</button>`}</div>${u?.problem ? `<p class="warn">${esc(u.problem)}</p>` : ''}`; }).join('') : ''}</div>`).join('')}
      <h2>${list.length ? 'Add another source' : 'Add your first source'}</h2><div class="kinds">${Object.entries(KINDS).map(([k, [name, hint]]) => `<button data-kind="${k}"><b>${name}</b><span class="dim small">${hint}</span></button>`).join('')}</div>
      <div class="row">${list.some((s) => s.kind !== 'file') ? '<button id="syncNow">Read them again now</button>' : ''}${notion.on ? `<button id="unNotion" class="push">Disconnect Notion (${esc(notion.name)})</button>` : ''}</div>`);
    d.onclick = tell(async (e) => {
      const b = e.target.closest('button'), x = b?.dataset;
      if (!b) return;
      if (x.pick) await chosen({ id: x.pick });
      if (x.one) await one(x.one);
      if (x.use) await use(...x.use.split(' '));
      if (x.unuse) { await send('unuse', { id: x.unuse }); home(); }
      if (x.kind) await ({ claude: connectors, notion: notionList, sheet, file, link: address })[x.kind]();
      if (b.id === 'syncNow') { b.textContent = 'Reading…'; await send('sync'); home(); }
      if (b.id === 'unNotion') sure(b, 'Disconnect and forget its rows?', tell(async () => { await send('unnotion'); home(); }));
    });
  }

  // ---------- adding one ----------
  const nameField = (s) => `<label class="stack">Name<input name="name" maxlength="60" value="${esc(s?.name)}" placeholder="What you want to call it"></label>`;
  const readFields = (r, s) => r?.own || (s && !r) ? `<label class="stack">Extra settings, if it needs any<textarea name="ask" rows="3" placeholder='{"query": "invoice"}'>${esc(s?.ask)}</textarea></label><p class="dim small">As JSON, the way the connector’s own documentation names them.</p>`
    : `${r?.ask ? `<label class="stack">${esc(r.ask)}<input name="ask" required maxlength="4000" value="${esc(s?.ask ?? r.start)}" placeholder="${esc(r.hint)}"></label>` : ''}${r?.id === 'mail' || s?.read === 'mail' ? '<p class="dim small">The same words as in Gmail’s own search, such as from:, subject:, label: or newer_than:7d.</p>' : ''}${r?.more ? `<label class="stack">${esc(r.more)}<input name="more" maxlength="100" value="${esc(s?.more)}"></label>` : ''}`;
  async function connectors() {
    show(`<h1>Gmail, Drive and more</h1><p>These are the connectors of your own Claude account. The Claude Code on this computer reads them for Aether. No AI is asked, so it uses none of your plan, and Aether can only read.</p><p id="look" class="dim">Asking Claude Code. This takes a few seconds…</p>${BACK}`);
    const list = await api('sources/claude'), on = list.filter((s) => s.state === 'connected' && s.reads.length), p = $('#look', d);
    if (!p) return;
    const LINK = '<a target="_blank" rel="noopener" href="https://claude.ai/customize/connectors">Open your connectors on claude.ai</a>', again = list.filter((s) => s.state === 'needs-auth').map((s) => s.name);
    const hint = `${again.length ? `<p class="warn">${esc(again.join(', '))}: sign in again first.</p>` : ''}<p class="dim small">Something missing? ${LINK}, connect it there, and come back.</p>`;
    if (!on.length) { p.outerHTML = `<p>There is nothing to read yet. Claude Code must be signed in with your Claude account, not with an API key, and Gmail or Google Drive must be connected there.</p>${hint}`; return; }
    p.outerHTML = `<form class="stack"><label class="stack">Connector<select name="from">${on.map((s) => `<option value="${esc(s.from)}">${esc(s.name)}</option>`).join('')}</select></label><label class="stack">What to read<select name="read"></select></label><div id="ask" class="stack"></div>${nameField()}<div class="row"><button class="btn push">Connect</button></div></form>${hint}`;
    const f = $('form', d), reads = () => on.find((s) => s.from === f.from.value).reads;
    const ask = () => { $('#ask', f).innerHTML = readFields(reads().find((r) => r.id === f.read.value)); };
    const fill = () => { const all = reads(), group = (own, name) => { const l = all.filter((r) => !!r.own === own); return l.length ? `<optgroup label="${name}">${l.map((r) => `<option value="${esc(r.id)}">${esc(r.name)}</option>`).join('')}</optgroup>` : ''; }; f.read.innerHTML = group(false, 'Ready to use') + group(true, 'Everything else it can read'); ask(); };
    f.from.onchange = fill;
    f.read.onchange = ask;
    fill();
    f.onsubmit = tell(async () => chosen(await send('save', { kind: 'claude', from: f.from.value, read: f.read.value, ask: f.ask?.value, more: f.more?.value, name: f.elements.name.value })));
  }
  function notionKey() {
    show(`<h1>Connect Notion</h1><p>Aether reads the databases you choose and shows them here. It never changes anything in Notion.</p>
      <ol class="how"><li>Open <a target="_blank" rel="noopener" href="https://app.notion.com/developers/connections">Notion’s connections page</a>, choose Internal connections, then Create a new connection. Call it Aether.</li>
        <li>Under Configuration, leave only “Read content” on, and copy the token.</li><li>Under Content access, choose Edit access and pick your databases.</li></ol>
      <form class="stack"><div class="row"><input name="key" type="password" autocomplete="off" required aria-label="Notion token" placeholder="Paste the token, it starts with ntn_" style="flex:1"><button class="btn">Connect</button></div></form>
      <p class="dim small">You must be an owner of the Notion workspace for this. The token stays on this computer and goes only to Notion.</p>${BACK}`);
    $('form', d).onsubmit = tell(async (e) => { await send('notion', { key: e.target.key.value }); await notionList(); });
  }
  async function notionList() {
    if (!S.sources.notion.on) return notionKey();
    show(`<h1>Notion</h1><form class="row"><select name="id" required aria-label="Database" style="flex:1;min-width:0"><option value="">Looking…</option></select><button class="btn">Next</button></form>${BACK}`);
    const f = $('form', d);
    f.onsubmit = tell(async () => chosen(await send('save', { kind: 'notion', from: f.elements.id.value })));
    const list = await api('sources/notion');
    if (!f.isConnected) return;
    f.elements.id.innerHTML = list.length ? list.map((s) => `<option value="${esc(s.id)}">${esc(s.name)}</option>`).join('') : '<option value="">None yet</option>';
    if (!list.length) throw new Error('Notion shows Aether no database yet. On the connections page, open Content access and pick one, then try again.');
  }
  function sheet() {
    const secret = crypto.randomUUID().replaceAll('-', '');
    show(`<h1>Google Sheet</h1><form class="stack"><label class="stack">Who can open the sheet?<select name="how">${options({ link: 'Anyone with the link', mine: 'Only me, and it stays that way' })}</select></label>
        <div data-how="link"><p>In the sheet, choose Share, and under General access choose “Anyone with the link”. Then copy the address at the top of your browser, while the tab you want is open.</p><p class="dim small">Whoever gets that link can read the sheet too. Nobody finds it without the link.</p></div>
        <div data-how="mine" class="stack" hidden><ol class="how"><li>In the sheet, choose Extensions, then Apps Script. Replace what is there with this, and save.</li></ol>
          <div class="row"><pre class="script">${esc(script(secret))}</pre></div><div><button type="button" id="copy">Copy the script</button></div>
          <ol class="how" start="2"><li>Choose Deploy, New deployment, then the gear and “Web app”. Set “Execute as” to Me and “Who has access” to Anyone, then Deploy.</li><li>Google asks if your script may read the sheet. It is your own script, so if a warning shows, choose Advanced and go on.</li><li>Copy the web app address, it ends in /exec, and paste it here.</li></ol>
          <p class="dim small">The script answers only to someone with the secret word inside it. Aether keeps that word on this computer.</p></div>
        <label class="stack">Address<input name="from" type="url" required placeholder="https://docs.google.com/spreadsheets/d/…"></label>${nameField()}<div class="row">${BACK}<button class="btn push">Connect</button></div></form>`);
    const f = $('form', d);
    f.how.onchange = () => { for (const x of d.querySelectorAll('[data-how]')) x.hidden = x.dataset.how !== f.how.value; f.from.placeholder = f.how.value === 'mine' ? 'https://script.google.com/macros/s/…/exec' : 'https://docs.google.com/spreadsheets/d/…'; };
    $('#copy', d).onclick = tell(async (e) => { await navigator.clipboard.writeText(script(secret)); e.target.textContent = 'Copied'; });
    f.onsubmit = tell(async () => chosen(await send('save', { kind: 'sheet', from: f.from.value, name: f.elements.name.value, ...(f.how.value === 'mine' && { auth: { type: 'query', name: 'key' }, key: secret }) })));
  }
  const fileField = '<label class="stack">File<input type="file" name="csv" required accept=".csv,.tsv,.txt,.json,text/csv"></label>';
  const fromFile = async (f) => { const x = f.csv.files[0]; return { from: x.name, text: await x.text() }; };
  function file() {
    show(`<h1>CSV file</h1><p>Excel, Numbers, Google Sheets and most apps can save or export a CSV. The first line must hold the names of the columns.</p><form class="stack">${fileField}${nameField()}<div class="row">${BACK}<button class="btn push">Add</button></div></form><p class="dim small">Aether keeps a copy on this computer. When the file changes, choose it again here.</p>`);
    const f = $('form', d);
    f.onsubmit = tell(async () => chosen(await send('save', { kind: 'file', name: f.elements.name.value, ...await fromFile(f) })));
  }
  const keyFields = (s) => `<label class="stack">Does it need a key?<select name="auth">${options({ none: 'No key', bearer: 'Yes, a “Bearer” key', header: 'Yes, in a header', query: 'Yes, in the address' }, s?.auth?.type)}</select></label>
    <div class="two" id="keys"><label class="stack" data-named>Name of the header or part<input name="named" maxlength="60" pattern="[A-Za-z0-9_\\-]+" value="${esc(s?.auth?.name)}" placeholder="x-api-key"></label><label class="stack">Key<input name="key" type="password" autocomplete="off" placeholder="${s?.saved ? 'Saved. Paste a new one to change it' : 'Paste the key'}"></label></div>`;
  const wireKeys = (f, saved) => { const set = () => { const k = f.auth.value; $('#keys', d).hidden = k === 'none'; $('[data-named]', d).hidden = f.named.disabled = !['header', 'query'].includes(k); f.named.required = !f.named.disabled; f.key.required = k !== 'none' && !saved; }; f.auth.onchange = set; set(); };
  const fromKeys = (f) => ({ auth: { type: f.auth.value, name: f.named.value.trim() }, key: f.key.value });
  function address() {
    show(`<h1>Web address or API</h1><p>Paste an address that answers with JSON or CSV. The API pages of a service list them, often under “List” or “Get”.</p>
      <form class="stack"><label class="stack">Address<input name="from" type="url" required placeholder="https://api.example.com/v1/orders"></label>${keyFields()}${nameField()}<div class="row">${BACK}<button class="btn push">Connect</button></div></form><p class="dim small">The key stays on this computer and goes only to that address. Aether reads one answer, not further pages.</p>`);
    const f = $('form', d);
    wireKeys(f);
    f.onsubmit = tell(async () => chosen(await send('save', { kind: 'link', from: f.from.value, name: f.elements.name.value, ...fromKeys(f) })));
  }

  // ---------- one source ----------
  async function one(id) {
    const s = await api(`sources/one?${new URLSearchParams({ id })}`), TYPES = { number: 'number', money: 'amount', date: 'date' };
    show(`<h1>${esc(s.name)}</h1><p class="dim">${KINDS[s.kind][0]}${s.kind === 'notion' ? '' : `, ${esc(s.from)}`}. ${count(s.count)}, ${s.columns.length} columns.${s.where.length ? ` Used in ${esc(s.where.join(', '))}.` : ''}</p>${s.problem ? `<p class="warn">${esc(s.problem)}</p>` : ''}
      ${preview(s.columns.map((c) => ({ ...c, name: `${c.name}${TYPES[c.type] ? ` (${TYPES[c.type]})` : ''}` })), s.rows)}
      <form class="stack">${s.kind === 'notion' ? '' : nameField(s)}${s.lists?.length > 1 ? `<label class="stack">Which list in the answer<select name="list">${options(Object.fromEntries(s.lists.map((l) => [l.path, `${l.path || 'The whole answer'} (${count(l.count)})`])), s.list)}</select></label>` : ''}
        ${s.kind === 'link' || s.kind === 'sheet' ? `<label class="stack">Another address<input name="from" type="url" placeholder="Leave it empty to keep the one from ${esc(s.from)}"></label>` : ''}${s.kind === 'link' ? keyFields(s) : ''}${s.kind === 'claude' ? readFields(s.form, s) : ''}${s.kind === 'file' ? fileField.replace('required ', '').replace('>File<', '>A newer file<') : ''}
        <div class="row">${BACK}<button type="button" id="drop">Remove this source</button>${s.kind === 'notion' ? '' : '<button class="btn push">Save</button>'}</div></form>`);
    const f = $('form', d);
    if (s.kind === 'link') wireKeys(f, s.saved);
    f.onsubmit = tell(async () => { await send('save', { id, name: f.elements.name?.value, from: f.from?.value || undefined, list: f.list?.value, ask: f.ask?.value, more: f.more?.value, ...(s.kind === 'link' && fromKeys(f)), ...(f.csv?.files.length && await fromFile(f)) }); await one(id); });
    $('#drop', d).onclick = (e) => sure(e.currentTarget, s.where.length ? 'Its widgets will be empty. Remove?' : 'Remove?', tell(async () => { await send('remove', { id }); home(); }));
  }

  // ---------- Brand Deals: which column is what ----------
  async function use(id, to) {
    if (!to) to = S.sources.uses.some((u) => u.source === id && u.to === 'log') ? 'deals' : null;
    const s = await api(`sources/match?${new URLSearchParams({ id, to: to ?? 'deals' })}`);
    if (!to) { to = s.match.amount ? 'deals' : 'log'; return use(id, to); }
    const { stages } = s;
    show(`<h1>${esc(s.name)}</h1><form class="stack"><label class="row">Show it as<select name="to">${options(TO, to)}</select></label><p>Which column is what? Aether made a guess. Leave out what you do not need.</p>
      <div class="two">${s.fields.map((f) => `<label class="stack">${f.name}<select name="${f.id}" ${f.must ? 'required' : ''}><option value="">${f.must ? 'Choose a column' : 'Leave it out'}</option>${s.columns.map((c) => `<option value="${esc(c.key)}" ${c.key === s.match[f.id] ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select></label>`).join('')}</div>
        <div id="stages"></div>${to === 'deals' ? '<p class="dim small">Paid deals count as income in Money. “Paid on” puts them in the right month, without it they count only in the total of all time.</p>' : ''}
        <div class="row">${BACK}<button class="btn push">Show it in Aether</button></div></form>`);
    const f = $('form', d), choices = () => {
      const c = to === 'deals' && s.columns.find((x) => x.key === f.stage.value);
      $('#stages', d).innerHTML = c && c.choices.length ? `<h2>Stages</h2><div class="two">${c.choices.map((v) => `<label class="row"><span class="clip" style="flex:1">${esc(v)}</span><select data-stage="${esc(v)}">${options(STAGES, stages[v])}</select></label>`).join('')}</div>` : '';
    };
    choices();
    f.onchange = tell(async (e) => { if (e.target.name === 'to') return use(id, e.target.value); if (e.target.name === 'stage') choices(); });
    f.onsubmit = tell(async () => {
      const { to: _, ...match } = Object.fromEntries(new FormData(f));
      await send('use', { source: id, to, match, stages: Object.fromEntries([...f.querySelectorAll('[data-stage]')].map((x) => [x.dataset.stage, x.value])) });
      d.close();
    });
  }
  home();
  d.showModal();
}

// The outreach log. People to follow up with today or earlier come first.
export function outreach(el, makeDeal) {
  if (!S.sources.uses.some((u) => u.to === 'log')) { el.hidden = true; return; }
  const now = today(), late = (r) => !!r.follow && r.follow <= now, rows = S.sources.log.toSorted((a, b) => late(b) - late(a) || (late(a) ? a.follow.localeCompare(b.follow) : b.day.localeCompare(a.day))), n = rows.filter(late).length;
  el.hidden = false;
  el.innerHTML = `<div class="row"><h2>Outreach</h2><span class="${n ? 'needs' : 'dim'}">${n ? `${n} to follow up` : 'Nobody to follow up with today'}</span></div><input aria-label="Filter outreach" placeholder="Filter: a name, status or note" style="width:100%"><div class="scroll"></div>`;
  const draw = () => {
    const words = $('input', el).value.toLowerCase().split(/\s+/).filter(Boolean), shown = rows.filter((r) => words.every((w) => `${r.who} ${r.channel} ${r.status} ${r.notes}`.toLowerCase().includes(w)));
    // shortcut: the first 200 lines are drawn, add pages if someone scrolls further than that
    $('.scroll', el).innerHTML = shown.length ? `<table><thead><tr><th>Who</th><th>Status</th><th>How</th><th>Last contact</th><th>Follow up</th><th>Notes</th><th></th><th></th></tr></thead><tbody>${shown.slice(0, 200).map((r) => `<tr><td>${esc(r.who)}</td><td>${esc(r.status)}</td><td>${esc(r.channel)}</td><td>${day(r.day)}</td><td class="${late(r) ? 'needs' : ''}">${day(r.follow)}</td><td class="dim note">${esc(r.notes)}</td><td><button data-deal="${esc(r.id)}">Make it a deal</button></td><td>${pageLink(r)}</td></tr>`).join('')}</tbody></table>${shown.length > 200 ? `<p class="dim small">And ${shown.length - 200} more. Use the filter to find them.</p>` : ''}` : `<p class="dim">${rows.length ? 'Nothing matches that filter.' : 'The log is empty.'}</p>`;
  };
  $('input', el).oninput = draw;
  $('.scroll', el).onclick = (e) => { const b = e.target.closest('[data-deal]'); if (b) makeDeal(rows.find((r) => r.id === b.dataset.deal)); };
  draw();
}
