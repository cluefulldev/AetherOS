// An Aether chat card: the same Claude or Codex as in a terminal, drawn as a clean conversation.
import { $, S, api, desktop, esc, guard, toast } from './app.js';
import { connectAccount } from './connect.js';
import { listenTo } from './ears.js';
import { MODELS, codexModels } from './looks.js';
import { readAloud } from './pages.js';

// Simple Markdown. Everything is escaped before any formatting, so an answer can never add its own HTML.
const inline = (s) => s.split(/(`[^`]+`)/).map((part) => /^`[^`]+`$/.test(part) ? `<code>${part.slice(1, -1)}</code>` : part
  .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>')
  .replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/(^|[\s(])\*([^\s*][^*]*)\*/g, '$1<i>$2</i>')).join('');
export function markdown(text) {
  const out = [];
  esc(text).split(/^ {0,3}```.*$/m).forEach((part, i) => {
    if (i % 2) { out.push(`<pre>${part.replace(/^\n|\n$/g, '')}</pre>`); return; }
    for (const block of part.split(/\n\s*\n/)) {
      let list = '';
      const close = () => { if (list) out.push(`</${list}>`); list = ''; }, words = [];
      const flush = () => { if (words.length) out.push(`<p>${inline(words.join('\n'))}</p>`); words.length = 0; };
      const lines = block.split('\n').filter((l) => l.trim());
      if (lines.length > 1 && lines.every((l) => l.trim().startsWith('|')) && /^[\s|:-]+$/.test(lines[1])) {
        const cells = (l, tag) => `<tr>${l.trim().replace(/^\||\|$/g, '').split('|').map((c) => `<${tag}>${inline(c.trim())}</${tag}>`).join('')}</tr>`;
        out.push(`<table>${lines.map((l, n) => n === 1 ? '' : cells(l, n ? 'td' : 'th')).join('')}</table>`);
        continue;
      }
      for (const l of lines) {
        const head = l.match(/^#{1,6}\s+(.*)/), item = l.match(/^\s*(?:[-*]|(\d+)[.)])\s+(.*)/);
        if (head) { flush(); close(); out.push(`<h3>${inline(head[1])}</h3>`); }
        else if (item) { const kind = item[1] ? 'ol' : 'ul'; flush(); if (list !== kind) { close(); list = kind; out.push(item[1] ? `<ol start="${item[1]}">` : '<ul>'); } out.push(`<li>${inline(item[2])}</li>`); }
        else { close(); words.push(l); }
      }
      flush();
      close();
    }
  });
  return out.join('');
}

const NAMES = { claude: 'Claude', codex: 'Codex' };
const TOOLS = { Bash: 'Run', Write: 'Create', Edit: 'Edit', MultiEdit: 'Edit', NotebookEdit: 'Edit', WebFetch: 'Read the page', WebSearch: 'Search the web' };
const answered = (i) => `<span class="dim">${esc(i.answered)}</span>`;
function questions(i) {
  return `<form data-id="${esc(i.id)}">${i.questions.map((q, n) => `<fieldset><legend>${esc(q.question)}</legend>${q.options.map((o) => `<label title="${esc(o.description)}"><input type="${q.multiSelect ? 'checkbox' : 'radio'}" name="${n}" value="${esc(o.label)}"> ${esc(o.label)}</label>`).join('')}<input name="own${n}" autocomplete="off" placeholder="Or type your own answer" aria-label="Your own answer"></fieldset>`).join('')}<button class="btn">Answer</button></form>`;
}
function draw(i, kind) {
  if (i.role === 'ai') return markdown(i.text);
  if (i.role === 'tool') return `<span>${esc(TOOLS[i.tool] ?? i.tool)}</span> <code class="clip">${esc(i.text)}</code><span class="dim">${{ running: '…', failed: 'failed' }[i.state] ?? ''}</span>`;
  // The program's own advice is a terminal command, so offer the terminal here.
  if (i.role === 'error' && /not logged in|\/login|codex login|401 Unauthorized/i.test(i.text)) return `<p>${esc(NAMES[kind])} is not connected yet.</p><button class="btn" data-signin>Connect account</button>`;
  if (i.role === 'you') return esc(i.text.replace(ATTACHED, (_, start, paths) => start + paths.split('\n').map((p) => p.split(/[\\/]/).pop()).join('\n'))); // names are enough, the AI got the whole path
  if (i.role !== 'ask') return esc(i.text);
  if (i.questions) return i.answered ? `${esc(i.questions[0].question)}<div>${answered(i)}</div>` : questions(i);
  return `<div>${i.plan ? `<b>${NAMES[kind]} has a plan</b>${markdown(i.plan)}` : `<b>${NAMES[kind]} wants to ${esc({ Bash: 'run a command', Write: 'create a file', Edit: 'change a file', WebFetch: 'open a web page' }[i.tool] ?? `use ${i.tool}`)}</b><pre>${esc(i.text)}${i.detail ? `\n\n${esc(i.detail)}` : ''}</pre>`}</div>
    ${i.answered ? answered(i) : `<div class="wrap" data-id="${esc(i.id)}"><button class="btn" data-allow>Allow</button>${i.canAlways && !i.plan ? '<button class="btn" data-allow="always">Allow in this chat</button>' : ''}<button data-deny>Don’t allow</button></div>`}`;
}

const ATTACHED = /((?:This file is|These files are) attached:\n)((?:.+\n?)+)$/;
const ICON = {
  mic: '<svg viewBox="0 0 24 24"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/></svg>', attach: '<svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>',
  slash: '<svg viewBox="0 0 24 24"><path d="M15 4L9 20"/></svg>',
  send: '<svg viewBox="0 0 24 24"><path d="M12 19V5M6 11l6-6 6 6"/></svg>', stop: '<svg viewBox="0 0 24 24"><rect x="7" y="7" width="10" height="10" rx="2" fill="currentColor"/></svg>',
};
// What Claude Code can do itself in a chat like this one.
const COMMANDS = [['compact', 'Sum up the conversation to make room'], ['context', 'Show what fills the memory of this chat'], ['usage', 'Show how much of the plan is used'], ['init', 'Write a CLAUDE.md that explains this folder'], ['code-review', 'Look for mistakes in the latest changes'], ['security-review', 'Look for security problems in the latest changes'], ['simplify', 'Make the latest changes simpler']];
// Returns the few things the canvas also asks of a terminal, so a chat card works everywhere a terminal does.
export function chatView(el, s, send, customize) {
  const NAME = NAMES[s.kind];
  el.innerHTML = `<div class="talkback" tabindex="0" aria-label="Conversation"><div class="hello"><img src="logo.png" alt="" width="64" height="64"><p></p></div></div>
    <div class="chips" data-prompts></div><form class="say"><div class="menu" role="listbox" id="menu-${s.id}" aria-label="Skills and commands" hidden></div><div class="chips" data-files hidden></div><textarea rows="1" role="combobox" aria-expanded="false" aria-controls="menu-${s.id}" aria-autocomplete="list" aria-label="Message ${NAME}" placeholder="Message ${NAME}, or type / for skills"></textarea>
      <div class="row tray"><label class="tool" data-tool="attach" title="Attach pictures, PDFs and other files" tabindex="0" role="button">${ICON.attach}<input type="file" multiple hidden aria-label="Attach files"></label><button type="button" class="tool" data-tool="slash" title="Skills and commands. You can also type /" aria-label="Skills and commands">${ICON.slash}</button><select data-tool="model" aria-label="Model" title="Model"></select>
        <button type="button" class="tool push" data-tool="mic" title="Dictate" aria-label="Dictate" aria-pressed="false">${ICON.mic}</button><button class="go" aria-label="Send">${ICON.send}</button></div></form>`;
  const list = $('.talkback', el), form = $('.say', el), box = $('textarea', el), parts = new Map(), said = new Map(), model = $('select', form), mic = $('[data-tool=mic]', form);
  let busy = false, files = [], skill = null, look = s.style, first = true, deaf = null;
  const grow = () => { box.style.height = 'auto'; box.style.height = `${Math.min(box.scrollHeight + 2, 160)}px`; };
  const button = () => { const stop = busy && !box.value.trim() && !files.length && !skill, b = $('.go', form); b.innerHTML = stop ? ICON.stop : ICON.send; b.setAttribute('aria-label', stop ? 'Stop' : 'Send'); };
  const say = (text, id) => send({ say: text, ...(id && { skill: id }) });
  const type = (text) => { box.value = text; box.oninput(); };
  // ----- the list for / and @ -----
  const menu = $('.menu', form);
  let picks = [], at = 0, turn = 0;
  const shut = () => { turn++; menu.hidden = true; picks = []; box.setAttribute('aria-expanded', 'false'); box.removeAttribute('aria-activedescendant'); };
  const mark = () => { for (const [i, b] of [...menu.querySelectorAll('[role=option]')].entries()) { b.setAttribute('aria-selected', i === at); if (i === at) { b.scrollIntoView({ block: 'nearest' }); box.setAttribute('aria-activedescendant', b.id); } } };
  const offerAll = (groups) => {
    picks = groups.flatMap(([, x]) => x);
    if (!picks.length) return shut();
    at = 0;
    let n = 0;
    menu.innerHTML = groups.filter(([, x]) => x.length).map(([name, x]) => `<div class="dim small">${name}</div>${x.map((p) => `<button type="button" role="option" tabindex="-1" id="menu-${s.id}-${n}" data-n="${n++}"><b>${esc(p.name)}</b><span class="dim clip">${esc(p.hint ?? '')}</span></button>`).join('')}`).join('');
    menu.hidden = false;
    box.setAttribute('aria-expanded', 'true');
    mark();
  };
  const mine = () => S.skills.filter((k) => s.kind === 'claude' || !k.loose);
  const offer = async () => {
    const before = box.value.slice(0, box.selectionStart), slash = look.tools.slash && !skill && /^\/([^\s/]*)$/.exec(before), file = look.tools.slash && /(^|\s)@([^\s@]*)$/.exec(before), now = ++turn;
    if (slash) {
      const q = slash[1].toLowerCase(), has = (...t) => t.some((x) => x.toLowerCase().includes(q)), first = (l) => l.sort((a, b) => b.name.slice(1).toLowerCase().startsWith(q) - a.name.slice(1).toLowerCase().startsWith(q));
      return offerAll([
        ['Your skills', first(mine().filter((k) => has(k.name, k.title, k.description)).map((k) => ({ name: `/${k.name}`, hint: k.description, do: () => { skill = k; type(''); chips(); } }))).slice(0, 30)],
        ['Quick prompts', look.prompts.filter((p) => has(p.name)).map((p) => ({ name: `/${p.name}`, hint: p.text, do: () => { type(''); if (p.send && !busy) say(p.text); else type(p.text); } }))],
        ['This tab', [{ name: '/model', hint: 'Choose the model', do: () => { type(''); customize(NAME); } }, { name: '/customize', hint: 'Change how this tab looks and works', do: () => { type(''); customize(); } }].filter((x) => has(x.name))],
        ...(s.kind === 'claude' ? [['Claude', COMMANDS.filter(([c]) => has(c)).map(([c, hint]) => ({ name: `/${c}`, hint, do: () => type(`/${c} `) }))]] : []),
      ]);
    }
    if (!file) return shut();
    const found = await api(`files?${new URLSearchParams({ id: s.id, q: file[2] })}`).catch(() => []);
    if (now !== turn) return; // something else was typed meanwhile
    offerAll([['Files in this folder', found.map((f) => ({ name: f.split('/').pop(), hint: f, do: () => { box.setRangeText(`@${/\s/.test(f) ? `"${f}"` : f} `, box.selectionStart - file[2].length - 1, box.selectionStart, 'end'); box.oninput(); } }))]]);
  };
  const choose = (n) => { const p = picks[n]; shut(); p?.do(); if (!document.querySelector('#styler')?.contains(document.activeElement)) box.focus(); };
  menu.onmousedown = (e) => e.preventDefault(); // the message keeps the cursor
  menu.onclick = (e) => { const b = e.target.closest('[data-n]'); if (b) choose(Number(b.dataset.n)); };
  box.onblur = shut;
  $('button[data-tool=slash]', form).onclick = () => { if (!menu.hidden) return shut(); box.focus(); if (!box.value.trim()) { type('/'); } else toast('Type / at the start of an empty message for skills, or @ for a file.'); };
  // ----- files -----
  const chips = () => { const c = $('[data-files]', form); c.hidden = !files.length && !skill; c.innerHTML = (skill ? `<span class="chip skillchip" title="${esc(skill.description)}">/${esc(skill.name)}<button type="button" data-noskill aria-label="Do not use ${esc(skill.title)}">✕</button></span>` : '') + files.map((f, i) => `<span class="chip">${esc(f.name)}<button type="button" data-nofile="${i}" aria-label="Remove ${esc(f.name)}">✕</button></span>`).join(''); button(); };
  const take = guard(async (chosen) => {
    for (const f of chosen) {
      // A file from this chat's own folder is used in place. Any other gets a copy (up to 60 MB), because Claude may read those without asking.
      const place = desktop?.pathOf(f);
      if (place && (place.startsWith(`${s.cwd}/`) || f.size >= 6e7)) { files.push({ name: f.name, path: place }); continue; }
      const r = await fetch(`/api/attach?name=${encodeURIComponent(f.name || 'picture.png')}`, { method: 'POST', body: f }), x = await r.json();
      if (!r.ok) throw new Error(x.error);
      files.push({ name: f.name || 'picture.png', path: x.path });
    }
    chips();
    box.focus();
  });
  const attach = $('[data-tool=attach]', form);
  attach.onchange = (e) => { take([...e.target.files]); e.target.value = ''; };
  attach.onkeydown = (e) => { if (['Enter', ' '].includes(e.key)) { e.preventDefault(); $('input', attach).click(); } };
  box.onpaste = (e) => { const f = [...e.clipboardData.files]; if (f.length) { e.preventDefault(); take(f); } };
  if (!desktop) { el.ondragover = (e) => e.preventDefault(); el.ondrop = (e) => { e.preventDefault(); take([...e.dataTransfer.files]); }; }
  // ----- dictation: words go where the text ended -----
  const deafen = () => { deaf?.(); deaf = null; mic.setAttribute('aria-pressed', 'false'); };
  mic.onclick = guard(async () => {
    if (deaf) return deafen();
    const before = box.value.trimEnd();
    mic.setAttribute('aria-pressed', 'true');
    deaf = () => {};
    try {
      const stop = await listenTo((text) => type(before ? `${before} ${text}` : text), (problem) => { deaf = null; mic.setAttribute('aria-pressed', 'false'); if (problem) toast(problem); });
      if (deaf) deaf = stop; else stop();
    } catch (e) { deaf = null; mic.setAttribute('aria-pressed', 'false'); throw e; }
  });
  // ----- writing -----
  box.oninput = () => { grow(); button(); if (document.activeElement === box) offer(); };
  box.onkeydown = (e) => {
    if (!menu.hidden && !e.isComposing) {
      const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
      if (step) { e.preventDefault(); at = (at + step + picks.length) % picks.length; return mark(); }
      if (e.key === 'Tab' || (e.key === 'Enter' && !e.shiftKey)) { e.preventDefault(); return choose(at); }
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); return shut(); }
    }
    if (e.key === 'Backspace' && skill && !box.value) { skill = null; chips(); }
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); if (box.value.trim() || files.length || skill) form.requestSubmit(); }
  };
  form.onsubmit = (e) => {
    e.preventDefault();
    const text = [box.value.trim(), files.length ? `${files.length === 1 ? 'This file is' : 'These files are'} attached:\n${files.map((f) => f.path).join('\n')}` : ''].filter(Boolean).join('\n\n');
    if (deaf) deafen();
    // A skill typed in full works too, without choosing it from the list.
    const typed = look.tools.slash && !skill && /^\/(\S+)/.exec(text)?.[1], k = skill ?? mine().find((x) => x.name === typed);
    if (k) say(skill ? `/${k.name} ${text}`.trim() : text, k.id); else if (text) say(text); else if (busy) send({ stop: true });
    files = [];
    skill = null;
    chips();
    type('');
  };
  form.onclick = (e) => { if (e.target.closest('[data-noskill]')) { skill = null; chips(); } const i = e.target.closest('[data-nofile]')?.dataset.nofile; if (i !== undefined) { files.splice(i, 1); chips(); } };
  model.onchange = guard(async () => { if (model.value === '…') { model.value = look.ai.model; return customize(NAME); } const x = await api('look', { id: s.id, look: { ai: { model: model.value } } }); view.look = look = x.style; toast('Your next message goes to that model.'); });
  $('[data-prompts]', el).onclick = (e) => { const p = look.prompts[e.target.closest('button')?.dataset.prompt]; if (!p) return; if (p.send && !busy) say(p.text); else { type(p.text); box.focus(); } };
  list.onclick = (e) => {
    if (e.target.closest('[data-signin]')) connectAccount(s.kind);
    const read = e.target.closest('[data-read]');
    if (read) readAloud(said.get(read.dataset.read));
    const b = e.target.closest('[data-allow], [data-deny]');
    if (b) send({ answer: { id: b.parentElement.dataset.id, allow: 'allow' in b.dataset, always: b.dataset.allow === 'always' } });
  };
  list.onsubmit = (e) => {
    e.preventDefault();
    const f = e.target, data = new FormData(f), answers = {};
    for (const [n, set] of [...f.querySelectorAll('fieldset')].entries()) {
      const own = data.get(`own${n}`).trim(), picked = own || data.getAll(String(n)).join(', ');
      if (!picked) return set.querySelector('input').focus();
      answers[$('legend', set).textContent] = picked;
    }
    send({ answer: { id: f.dataset.id, allow: true, answers } });
  };
  const view = {
    look,
    wear(next) {
      view.look = look = next;
      for (const x of form.querySelectorAll('[data-tool]')) x.hidden = !look.tools[x.dataset.tool];
      const all = MODELS[s.kind].some(([v]) => v === look.ai.model) ? MODELS[s.kind] : [...MODELS[s.kind], [look.ai.model, look.ai.model]];
      model.replaceChildren(...[...all, ['…', 'Another…']].map(([v, l]) => new Option(l, v)));
      model.value = look.ai.model;
      list.classList.toggle('noread', !look.tools.read);
      const p = $('[data-prompts]', el);
      p.hidden = !look.tools.prompts || !look.prompts.length;
      p.innerHTML = look.prompts.map((x, i) => `<button type="button" class="chip" data-prompt="${i}" title="${esc(x.text)}">${esc(x.name)}</button>`).join('');
      if ($('.hello p', list)) $('.hello p', list).textContent = look.hello || `Ask ${NAME} for anything in ${s.title}.`;
      grow();
    },
    show(news) {
      const low = list.scrollHeight - list.scrollTop - list.clientHeight < 60, was = busy;
      busy = news.busy;
      for (const i of news.items) {
        $('.hello', list)?.remove();
        if (!parts.has(i.id)) { const d = document.createElement('div'); parts.set(i.id, d); list.append(d); }
        const d = parts.get(i.id);
        d.className = `said ${i.role}`;
        d.innerHTML = draw(i, s.kind);
        if (i.role === 'ai') { said.set(i.id, i.text); d.insertAdjacentHTML('beforeend', `<button class="read" data-read="${esc(i.id)}" aria-label="Read this aloud" title="Read aloud, or stop">▶ Read</button>`); }
      }
      list.classList.toggle('busy', busy);
      button();
      if (low) list.scrollTop = list.scrollHeight;
      if (look.say && was && !busy && !first) { const last = [...parts].reverse().find(([id]) => said.has(id))?.[0]; if (last) readAloud(said.get(last)); }
      first = false;
    },
    reset() { parts.clear(); for (const d of list.querySelectorAll('.said')) d.remove(); },
    say,
    term: {
      element: el, options: { set fontSize(n) { el.style.setProperty('--zoomed', `${n}px`); } },
      focus: () => box.focus(), dispose() { deafen(); }, clear() {}, paste(text) { box.setRangeText(text, box.selectionStart, box.selectionEnd, 'end'); box.oninput(); },
    },
    fit: { fit: grow },
  };
  if (s.kind === 'codex') codexModels().then(() => view.wear(look));
  return view;
}
