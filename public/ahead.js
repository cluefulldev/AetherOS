// The top of Today when “Think ahead” is on: the brief, what needs attention, and replies to look over.
import { $, S, api, compact, esc, exact, guard } from './app.js';
import { set } from './pages.js';

const clock = (t) => new Date(t).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
const COUNTS = { followers: 'followers', views: 'views', playing: 'players', visits: 'game visits', income: 'income this month', profit: 'profit this month' };
function due(day) {
  const n = Math.round((new Date(`${day}T12:00`) - new Date().setHours(12, 0, 0, 0)) / 86_400_000);
  return n < -1 ? `${-n} days ago` : n === -1 ? 'yesterday' : n === 0 ? 'today' : n === 1 ? 'tomorrow' : `in ${n} days`;
}
const SAY = {
  event: (r) => [r.name, `in ${Math.max(1, Math.round((r.at - Date.now()) / 60_000))} min`],
  deal: (r) => [`${r.name}: deadline`, due(r.day)],
  follow: (r) => [`Follow up with ${r.name}`, due(r.day)],
  goal: (r) => { const show = ['income', 'profit'].includes(r.metric) ? exact : compact; return [`Almost there: ${show(r.now)} of ${show(r.target)} ${COUNTS[r.metric]}`, `${Math.floor(r.now / r.target * 100)}%`]; },
};
const tick = (key, name) => `<button data-done="${esc(key)}" aria-label="Done: ${esc(name)}" title="Done, do not show this again">✓</button>`;
const reminder = (r) => { const [what, when] = SAY[r.kind](r); return `<div class="row line">${r.to === 'today' ? `<span class="clip">${esc(what)}</span>` : `<button class="clip" data-to="${r.to}">${esc(what)}</button>`}<span class="push ${r.kind === 'event' || (r.day && !when.startsWith('in ')) ? 'needs' : 'dim'}" style="flex:none">${when}</span>${tick(r.key, what)}</div>`; };
const sender = (from) => from.replace(/\s*<[^>]*>$/, '').replaceAll('"', '') || from;
const letter = (m) => `<div class="line"><div class="row"><span class="clip"><b>${esc(sender(m.from))}</b> ${esc(m.subject)}</span>${m.url ? `<a class="push small" style="flex:none" target="_blank" rel="noopener" href="${esc(m.url)}">Open</a>` : '<span class="push"></span>'}${tick(m.key, m.subject)}</div>${m.why ? `<p class="dim small">${esc(m.why)}</p>` : ''}
  ${m.draft ? `<details><summary>Draft reply</summary><textarea rows="6" aria-label="Draft reply to ${esc(sender(m.from))}">${esc(m.draft)}</textarea>${m.url ? `<a class="btn" data-copy target="_blank" rel="noopener" href="${esc(m.url)}">Copy and open the email</a>` : '<button class="btn" data-copy>Copy</button>'} <span class="dim small">Nothing is sent until you send it.</span></details>` : ''}</div>`;

export function aheadBox(box, toggle) {
  let A = { on: false }, timer;
  box.innerHTML = `<div class="cols"><section class="panel"><h2>Brief</h2><div data-brief></div><details class="line"><summary>When and what</summary><div class="wrap line"><label><input type="checkbox" data-a="daily"> Write one by itself every day at</label><input type="time" data-a="at" aria-label="Time of the brief" required></div><label class="line"><input type="checkbox" data-a="mail"> Read my unread emails too, and draft replies</label>
      <p class="dim small">A brief sends your events, deals, goals, projects and open work to your own Claude or Codex, and uses a little of your plan each time. With emails on, up to 15 unread ones from the last three days go to Claude, through the Gmail connector of your Claude account. The reminders use no AI.</p>
      <p class="dim small line">Aether does this only while it is open. <a target="_blank" rel="noopener" href="https://claude.ai/duet">Claude Duet</a> is a separate service from Anthropic that also works while your computer is off. It needs a paid Claude plan, is not in every country, and shares nothing with Aether.</p></details></section>
    <section class="panel"><h2>Needs you</h2><div data-soon></div><div data-mail></div></section></div>`;
  // Each part is replaced only when it changed, so an edited draft and an open list stay as they are.
  const put = (part, html) => { const d = $(`[data-${part}]`, box); if (d.dataset.now !== html) { d.dataset.now = html; d.innerHTML = html; } };
  const draw = () => {
    toggle.checked = S.settings.ahead.on;
    box.hidden = !A.on;
    if (!A.on) return;
    const b = A.brief, sorted = (k) => b?.mail.filter((m) => m.sort === k) ?? [], fold = (k, name) => sorted(k).length ? `<details class="line"><summary>${name} (${sorted(k).length})</summary>${sorted(k).map(letter).join('')}</details>` : '';
    for (const x of box.querySelectorAll('[data-a]')) if (x !== document.activeElement) x.type === 'checkbox' ? x.checked = S.settings.ahead[x.dataset.a] : x.value = S.settings.ahead[x.dataset.a];
    const written = b && `${new Date(b.at).toDateString() === new Date().toDateString() ? 'Today' : new Date(b.at).toLocaleDateString(undefined, { weekday: 'long' })} at ${clock(b.at)}, by ${b.by}.`;
    put('brief', `${b ? `<p>${esc(b.text)}</p>${b.first.length ? `<ol>${b.first.map((f) => `<li>${esc(f)}</li>`).join('')}</ol>` : ''}${b.note ? `<p class="warn small">${esc(b.note)}</p>` : ''}` : '<p class="dim">A few sentences about your day, and what to do first.</p>'}${A.problem ? `<p class="warn">${esc(A.problem)}</p>` : ''}
      <div class="row line"><button class="btn" data-write ${A.busy ? 'disabled' : ''}>${A.busy ? esc(A.busy) : b ? 'Write a new one' : 'Write my brief'}</button><span class="dim small">${written ?? ''} ${A.count ? `${A.count} ${A.count === 1 ? 'brief' : 'briefs'} today` : 'None today'}</span></div>`);
    put('soon', A.items.map(reminder).join('') + (A.more ? `<p class="dim small">And ${A.more} more.</p>` : '') || (sorted('answer').length ? '' : '<p class="dim">Nothing right now. Events, deadlines, follow-ups and goals you are close to show up here.</p>'));
    put('mail', `${sorted('answer').map(letter).join('')}${fold('read', 'Good to know')}${fold('skip', 'Can be skipped')}`);
  };
  const load = guard(async (answer = api('ahead')) => {
    A = await answer;
    if (!box.isConnected) return;
    draw();
    clearTimeout(timer);
    if (A.busy) timer = setTimeout(load, 2000);
  });
  toggle.onchange = guard(async () => { try { await set({ ahead: { on: toggle.checked } }); } finally { await load(); } });
  box.addEventListener('change', guard(async (e) => { const k = e.target.dataset.a; if (k) { await set({ ahead: { [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value } }); draw(); } }));
  box.addEventListener('click', guard(async (e) => {
    const b = e.target.closest('button, a');
    if (!b) return;
    if ('write' in b.dataset) { b.disabled = true; await load(api('ahead/write', {})); }
    if (b.dataset.done) await load(api('ahead/done', { key: b.dataset.done }));
    if ('copy' in b.dataset) { await navigator.clipboard.writeText($('textarea', b.closest('details')).value); b.textContent = 'Copied'; }
  }));
  toggle.checked = S.settings.ahead.on;
  box.hidden = true;
  return load;
}
