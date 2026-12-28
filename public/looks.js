// How an Aether tab in Build looks: themes, the panel that changes one tab, and what a look does to its card.
import { $, S, api, esc, guard, refresh, sure, toast } from './app.js';

const THEMES = {
  Aether: { a: '#1a1020', b: '#43243a', accent: '#f0b48f', mine: '#6a3d47' }, Midnight: { a: '#0a1020', b: '#1a2f5a', accent: '#7db4ff', mine: '#234580' }, Ocean: { a: '#04222b', b: '#0b4c55', accent: '#5fe0d0', mine: '#0f626a' },
  Forest: { a: '#0d1f17', b: '#1f4431', accent: '#a4e08a', mine: '#2c6143' }, Grape: { a: '#160a2b', b: '#3b1a6e', accent: '#c9a8ff', mine: '#55309c' }, Rose: { a: '#2a0f1f', b: '#5a2144', accent: '#ff9ec4', mine: '#84335f' },
  Sunset: { a: '#2b1026', b: '#7d3428', accent: '#ffc06b', mine: '#97452f' }, Hacker: { a: '#000500', b: '#04170b', accent: '#39ff7a', mine: '#0c3d1d', ink: '#b9ffcd', font: 'mono', style: 'plain', round: 4, glow: false }, Black: { a: '#0a0a0a', b: '#161616', accent: '#ffffff', mine: '#333333', glow: false },
  Glass: { a: '#17131b', b: '#17131b', accent: '#ffffff', mine: '#4a4350', solid: 35, blur: 26, glow: false }, Paper: { a: '#fbf7f0', b: '#efe5d6', accent: '#a4491f', mine: '#e8d6c0', font: 'serif', glow: false }, Snow: { a: '#ffffff', b: '#eaf0f9', accent: '#2563d9', mine: '#d6e4ff', glow: false },
};
const PLAIN = { ink: '', ground: 'colors', solid: 92, blur: 18, glow: true, font: 'system', style: 'bubbles', round: 16 }; // what a theme sets when it says nothing else
const FONTS = { system: ['Normal', 'inherit'], rounded: ['Rounded', 'ui-rounded, "SF Pro Rounded", "Arial Rounded MT Bold", "Segoe UI Variable Display", sans-serif'], serif: ['Book', '"New York", ui-serif, "Iowan Old Style", Georgia, serif'], mono: ['Typewriter', 'var(--mono)'] };
const TOOLS = { mic: 'Microphone, to dictate', attach: 'Attach files', model: 'Choose the model', read: 'Read an answer aloud', prompts: 'Quick prompts', slash: 'Skills with / and files with @', steps: 'Show each step it takes' };
export const MODELS = { claude: [['', 'Normal model'], ['opus', 'Opus'], ['sonnet', 'Sonnet'], ['haiku', 'Haiku'], ['fable', 'Fable']], codex: [['', 'Normal model']] };
// Codex tells which models it has, once per page.
let asked = null;
export const codexModels = () => asked ??= api('models').then((list) => { MODELS.codex.push(...list); }, () => {});
const EFFORT = [['', 'Normal'], ['low', 'Low, quick'], ['medium', 'Medium'], ['high', 'High'], ['xhigh', 'Very high'], ['max', 'Most, slow']];
const picture = (name) => name.endsWith('.jpg') ? `backgrounds/${name}` : `art/${name}.jpg`;
const ART = ['dusk', 'aurora', 'dunes', 'mist', 'ocean', 'graphite', 'constable', 'cole', 'poussin'];

// ---------- a look on a card ----------
const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const light = (hex) => { const [r, g, b] = rgb(hex).map((x) => { const c = x / 255; return c <= .03928 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4; }); return .2126 * r + .7152 * g + .0722 * b; };
export const contrast = (x, y) => { const [low, high] = [light(x), light(y)].sort((a, b) => a - b); return (high + .05) / (low + .05); };
export const readable = (hex) => contrast(hex, '#ffffff') >= contrast(hex, '#17120f') ? '#ffffff' : '#17120f';
const clear = (hex, part) => `rgb(${rgb(hex).join(' ')} / ${part})`;
export function wear(el, k) {
  // With two colours far apart, the text fits the average of both.
  const middle = `#${rgb(k.a).map((x, i) => Math.round((x + rgb(k.b)[i]) / 2).toString(16).padStart(2, '0')).join('')}`, ink = k.ink || readable(k.ground === 'colors' ? middle : k.a), part = k.solid / 100;
  const glow = k.glow ? `radial-gradient(90% 55% at 50% -8%, ${clear(k.accent, .3)}, transparent), ` : '';
  const vars = {
    '--ink': ink, '--ink-2': clear(ink, .72), '--line': clear(ink, .16), '--fill': clear(ink, .08), '--fill-2': clear(ink, .14), '--solid': k.a, '--accent': k.accent, '--on-accent': readable(k.accent), '--mine': k.mine, '--panel': k.ground === 'colors' ? clear(ink, .08) : clear(k.a, .62),  '--on-mine': readable(k.mine), '--round': `${k.round}px`,
    '--chat-font': FONTS[k.font][1], '--chat-size': k.size / 13,
    background: glow + (k.ground === 'colors' ? `linear-gradient(165deg, ${clear(k.a, part)}, ${clear(k.b, part)})` : `linear-gradient(${clear(k.a, k.shade / 100)}, ${clear(k.a, k.shade / 100)}), url("${picture(k.ground)}") center / cover`),
    'backdrop-filter': k.ground === 'colors' && k.solid < 100 && k.blur ? `blur(${k.blur}px)` : 'none', 'border-radius': `${Math.max(4, k.round)}px`, 'color-scheme': readable(k.a) === '#ffffff' ? 'dark' : 'light',
  };
  for (const [name, v] of Object.entries(vars)) el.style.setProperty(name, v);
  el.classList.add('aether');
  el.dataset.style = k.style;
  el.classList.toggle('wide', k.wide);
  el.classList.toggle('nosteps', !k.tools.steps);
}

// ---------- the panel ----------
let panel = null;
export const closeStyler = () => panel?.close();
// c: { id, kind, title, look, wear(look) } of a chat card. The card changes at once, and the server keeps it.
// start: the part that opens first.
export function styler(c, start = 'Theme') {
  if (panel) { const same = panel.id === c.id; panel.close(); if (same && start === 'Theme') return; }
  const el = document.createElement('aside'), before = [];
  let timer = null, title = c.title;
  el.id = 'styler';
  el.setAttribute('aria-label', 'Customize this tab');
  $('main').append(el);
  const opened = new Set([start]);
  const push = guard(async () => { timer = null; await api('look', { id: c.id, look: c.look, title }); await refresh(); });
  const later = () => { clearTimeout(timer); timer = setTimeout(push, 250); };
  const change = (part, again = true) => { before.push(c.look); c.wear({ ...c.look, ...part, ...(part.tools && { tools: { ...c.look.tools, ...part.tools } }), ...(part.ai && { ai: { ...c.look.ai, ...part.ai } }) }); later(); if (again) draw(); else $('#undoLook', el).disabled = false; };
  panel = { id: c.id, close() { if (timer) { clearTimeout(timer); push(); } el.remove(); panel = null; } };

  const options = (list, now) => list.map(([v, l]) => `<option value="${esc(v)}" ${v === now ? 'selected' : ''}>${esc(l)}</option>`).join('');
  const pickColor = (k, label, none) => `<label class="row">${label}${none && !c.look[k] ? '<span class="dim small">(picked for you)</span>' : ''}<input type="color" class="push" data-color="${k}" value="${c.look[k] || readable(c.look.a)}"></label>`;
  const slide = (k, label, low, high, unit = '') => `<label class="stack"><span class="row">${label}<span class="dim push">${c.look[k]}${unit}</span></span><input type="range" min="${low}" max="${high}" data-slide="${k}" data-unit="${unit}" value="${c.look[k]}"></label>`;
  const tick = (on, attr, label) => `<label class="check"><input type="checkbox" ${attr} ${on ? 'checked' : ''}> ${label}</label>`;
  const seg = (k, list) => `<div class="seg wideseg" role="group">${list.map(([v, l]) => `<button data-set="${k}" data-to="${v}" aria-pressed="${c.look[k] === v}">${l}</button>`).join('')}</div>`;
  const swatch = (k) => `style="background:linear-gradient(165deg, ${k.a}, ${k.b});color:${k.ink || readable(k.a)};font-family:${esc(FONTS[k.font ?? 'system'][1])}"`;
  const part = (name, html) => `<details data-part="${name}" ${opened.has(name) ? 'open' : ''}><summary>${name}</summary><div class="stack">${html}</div></details>`;
  function draw() {
    const k = c.look, top = el.scrollTop, hard = k.ink && Math.min(contrast(k.ink, k.a), k.ground === 'colors' ? contrast(k.ink, k.b) : 99) < 4;
    el.innerHTML = `<div class="row"><b>Customize this tab</b><span class="push row"><button id="undoLook" ${before.length ? '' : 'disabled'}>Undo</button><button id="shutLook" class="btn">Done</button></span></div>
      <form id="askLook" class="stack"><textarea name="text" rows="2" aria-label="Describe the look" placeholder="Say how you want it: “dark green, big text, and talk like a coach”"></textarea><button class="btn wide">Ask Aether</button></form>
      <label class="stack">Name of the tab<input id="tabTitle" maxlength="60" value="${esc(title)}"></label>
      ${part('Theme', `<div class="themes">${Object.entries(THEMES).map(([name, t]) => `<button data-theme="${name}" ${swatch(t)}><i style="background:${t.accent}"></i>${name}</button>`).join('')}</div>
        ${S.looks.saved.length ? `<span class="dim small">Yours</span><div class="themes">${S.looks.saved.map((x) => `<span class="own"><button data-saved="${esc(x.name)}" ${swatch(x.look)}><i style="background:${x.look.accent}"></i>${esc(x.name)}</button><button data-forget="${esc(x.name)}" aria-label="Delete ${esc(x.name)}">✕</button></span>`).join('')}</div>` : ''}`)}
      ${part('Colors', `${pickColor('a', 'Background, top')}${pickColor('b', 'Background, bottom')}${pickColor('accent', 'Buttons and highlights')}${pickColor('mine', 'Your messages')}${pickColor('ink', 'Text', true)}${k.ink ? '<button data-set="ink" data-to="">Pick a readable text color for me</button>' : ''}${hard ? '<p class="warn">This text is hard to read on that background.</p>' : ''}`)}
      ${part('Background', `<div class="grounds"><button data-set="ground" data-to="colors" aria-pressed="${k.ground === 'colors'}" style="background:linear-gradient(165deg, ${k.a}, ${k.b})">Colors</button>${[...ART, ...S.pictures].map((n) => `<button data-set="ground" data-to="${n}" aria-pressed="${k.ground === n}" aria-label="Picture ${n.replace('.jpg', '')}" style="background-image:url('${picture(n)}')"></button>`).join('')}</div><p class="dim small">Your own photos from Customize are here too.</p>
        ${k.ground === 'colors' ? slide('solid', 'How solid', 10, 100, '%') + slide('blur', 'Blur behind it', 0, 60) : slide('shade', 'Darken or tint the picture', 0, 95, '%')}${tick(k.glow, 'data-flag="glow"', 'Soft light at the top')}`)}
      ${part('Text', `<label class="stack">Font<select data-pick="font">${options(Object.entries(FONTS).map(([v, [l]]) => [v, l]), k.font)}</select></label>${slide('size', 'Size', 11, 22)}<label class="stack">Greeting in an empty chat<input data-text="hello" maxlength="120" value="${esc(k.hello)}" placeholder="The normal one"></label>`)}
      ${part('Messages', `${seg('style', [['bubbles', 'Bubbles'], ['cards', 'Cards'], ['plain', 'Plain']])}${tick(k.wide, 'data-flag="wide"', 'Use the whole width')}${slide('round', 'Round corners', 0, 28)}`)}
      ${part('Buttons', `${Object.entries(TOOLS).map(([t, l]) => tick(k.tools[t], `data-tool="${t}"`, l)).join('')}${tick(k.say, 'data-flag="say"', 'Read every answer aloud by itself')}`)}
      ${part('Quick prompts', `${k.prompts.map((p, i) => `<div class="stack prompt"><div class="row"><input data-prompt="${i} name" maxlength="40" value="${esc(p.name)}" aria-label="Name of the button" style="flex:1"><button data-noprompt="${i}" aria-label="Remove ${esc(p.name)}">✕</button></div><textarea data-prompt="${i} text" rows="2" aria-label="What it says">${esc(p.text)}</textarea>${tick(p.send, `data-prompt="${i} send"`, 'Send at once')}</div>`).join('')}${k.prompts.length < 12 ? '<button id="morePrompts" class="btn">Add a quick prompt</button>' : ''}`)}
      ${part(c.kind === 'claude' ? 'Claude' : 'Codex', `<label class="stack">Model<select data-ai="model">${options(MODELS[c.kind].some(([v]) => v === k.ai.model) ? MODELS[c.kind] : [...MODELS[c.kind], [k.ai.model, k.ai.model]], k.ai.model)}</select></label><label class="stack">Or type the name of another one<input data-ai="model" value="${MODELS[c.kind].some(([v]) => v === k.ai.model) ? '' : esc(k.ai.model)}" placeholder="${c.kind === 'claude' ? 'claude-…' : 'gpt-…'}"></label><label class="stack">How hard it thinks<select data-ai="effort">${options(EFFORT, k.ai.effort)}</select></label>
        <label class="stack">Personality and standing wishes<textarea data-ai="personality" rows="4" maxlength="3000" placeholder="Short answers. Explain things as if I am new to this.">${esc(k.ai.personality)}</textarea></label><p class="dim small">This starts with your next message. The conversation goes on.</p>`)}
      <form id="keepLook" class="row"><input name="name" maxlength="40" required placeholder="Name this look" aria-label="Name this look" style="flex:1;min-width:0"><button class="btn">Save</button></form>
      <div class="stack"><button id="baseLook" class="btn wide">Use it for every new Aether tab</button><button id="plainLook">Back to the normal look</button></div>`;
    el.scrollTop = top;
  }
  draw();
  if (start !== 'Theme') $(`[data-part="${start}"]`, el)?.scrollIntoView();
  el.addEventListener('toggle', (e) => { const n = e.target.dataset?.part; if (n) e.target.open ? opened.add(n) : opened.delete(n); }, true);
  // Sliders and colours change the card while they move. Undo goes back to where the move began.
  let from = null;
  el.oninput = (e) => {
    const { slide: s, color } = e.target.dataset, key = s ?? color;
    if (!key) return;
    from ??= c.look;
    c.wear({ ...c.look, [key]: s ? Number(e.target.value) : e.target.value });
    if (s) e.target.previousElementSibling.lastElementChild.textContent = `${e.target.value}${e.target.dataset.unit}`;
    later();
  };
  el.onchange = (e) => {
    const x = e.target, d = x.dataset;
    if (d.slide || d.color) { if (from) before.push(from); from = null; draw(); return; }
    if (x.id === 'tabTitle') { title = x.value.trim() || title; later(); return; }
    if (d.flag) change({ [d.flag]: x.checked });
    if (d.tool) change({ tools: { [d.tool]: x.checked } });
    if (d.pick) change({ [d.pick]: x.value });
    if (d.text) change({ [d.text]: x.value.trim() }, false);
    if (d.ai) change({ ai: { [d.ai]: x.value.trim() } }, d.ai === 'model');
    if (d.prompt) { const [i, what] = d.prompt.split(' '); change({ prompts: c.look.prompts.map((p, n) => n === Number(i) ? { ...p, [what]: what === 'send' ? x.checked : x.value } : p) }, false); }
  };
  el.onclick = guard(async (e) => {
    const b = e.target.closest('button'), d = b?.dataset;
    if (!b) return;
    if (d.theme) change({ ...PLAIN, ...THEMES[d.theme] });
    if (d.saved) { const { ai: _, ...look } = S.looks.saved.find((x) => x.name === d.saved).look; change(look); }
    if (d.set) change({ [d.set]: d.to });
    if (d.noprompt) change({ prompts: c.look.prompts.filter((_, i) => i !== Number(d.noprompt)) });
    if (b.id === 'morePrompts') change({ prompts: [...c.look.prompts, { name: 'New', text: 'Write what it should say here', send: false }] });
    if (b.id === 'undoLook') { c.wear(before.pop()); later(); draw(); }
    if (b.id === 'shutLook') panel.close();
    if (b.id === 'plainLook') change({ ...PLAIN, ...THEMES.Aether, size: 14, wide: false });
    if (b.id === 'baseLook') { S.looks = await api('look/base', { look: c.look, kind: c.kind }); toast('Every new Aether tab starts like this.'); }
    if (d.forget) sure(b, 'Sure?', guard(async () => { S.looks = await api('look/remove', { name: d.forget }); draw(); }));
  });
  el.onsubmit = guard(async (e) => {
    e.preventDefault();
    if (e.target.id === 'keepLook') { S.looks = await api('look/save', { name: e.target.elements.name.value, look: c.look }); opened.add('Theme'); draw(); toast('Saved. You find it under Theme in every Aether tab.'); return; }
    const b = $('button', e.target), text = e.target.text.value.trim();
    if (!text) return;
    b.disabled = true;
    b.textContent = 'Thinking…';
    try { if (timer) { clearTimeout(timer); await push(); } const s = await api('look/ask', { id: c.id, text }); before.push(c.look); c.wear(s.style); await refresh(); } finally { if (el.isConnected) draw(); }
  });
}
export const styling = (id) => panel?.id === id;
