// The pages that track things, the Customize page, first-time setup and the voice.
import { aheadBox } from './ahead.js';
import { agenda } from './calendar.js';
import { connections, deleteTab } from './aether.js';
import { accounts } from './connect.js';
import { memorySwitches } from './memory.js';
import { tour } from './tour.js';
import { $, S, api, compact, desktop, esc, exact, go, guard, held, launch, refresh, reveal, select, setTab, short, store, sure, toast, drawNav } from './app.js';

let T; // everything tracked, as the server last sent it
const uid = () => crypto.randomUUID();
const save = async (list, item) => { T = await api('item', { list, item }); };
const remove = async (list, id) => { T = await api('remove', { list, id }); };
const fields = (form) => Object.fromEntries(new FormData(form));
const options = (list, now) => Object.entries(list).map(([k, v]) => `<option value="${esc(k)}" ${k === now ? 'selected' : ''}>${esc(v)}</option>`).join('');
const latest = (x) => x.history?.at(-1) ?? {};
const signed = (n) => `${n >= 0 ? '+' : '−'}${compact(Math.abs(n))}`;
const day = (d) => new Date(`${d}T12:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
const tile = (label, value, note = '', to = '') => `<${to ? `button data-to="${to}"` : 'div'} class="panel tile"><span class="dim">${label}</span><b>${value}</b><span class="dim">${note}</span></${to ? 'button' : 'div'}>`;
const PLATFORMS = { youtube: 'YouTube', instagram: 'Instagram', tiktok: 'TikTok', x: 'X', twitch: 'Twitch', other: 'Other' };
const shown = (tab) => !S.settings.hidden.includes(tab);

// Loads, draws, and keeps the page fresh once a minute unless something is being typed or chosen in it.
async function live(el, draw) {
  T = await api('track');
  if (!el.isConnected) return;
  draw();
  const t = setInterval(async () => {
    if (!el.isConnected) return clearInterval(t);
    if (document.hidden || held(el) || (el.contains(document.activeElement) && document.activeElement.matches('input, select, textarea'))) return;
    try { T = await api('track'); if (el.isConnected) draw(); } catch { /* the main loop already tells the person */ }
  }, 60_000);
}
// A small line of daily numbers with its first and last values readable on hover.
function spark(history, k, label) {
  const h = (history ?? []).slice(-60).filter((x) => x[k] !== undefined);
  if (h.length < 2) return '<p class="dim small">The chart starts tomorrow, with one point a day.</p>';
  const low = Math.min(...h.map((x) => x[k])), high = Math.max(...h.map((x) => x[k])), y = (v) => 44 - (high === low ? .5 : (v - low) / (high - low)) * 38, step = 300 / (h.length - 1);
  return `<svg class="spark" viewBox="0 0 300 48" preserveAspectRatio="none" role="img" aria-label="${label}: ${compact(h[0][k])} on ${day(h[0].day)}, ${compact(h.at(-1)[k])} on ${day(h.at(-1).day)}">
    <path d="${h.map((x, i) => `${i ? 'L' : 'M'}${(i * step).toFixed(1)} ${y(x[k]).toFixed(1)}`).join('')}" fill="none" stroke="var(--codex)" stroke-width="2" vector-effect="non-scaling-stroke"/>
    ${h.map((x, i) => `<rect x="${(i - .5) * step}" width="${step}" height="48" fill="transparent"><title>${day(x.day)}: ${x[k].toLocaleString()}</title></rect>`).join('')}</svg>
    <div class="row dim small"><span>${day(h[0].day)}</span><span class="push">${label}</span><span class="push">${day(h.at(-1).day)}</span></div>`;
}
const earned = (id) => T.all.sources[id] ?? 0;
const earn = (id) => `<form class="row" data-earn="${id}"><input name="amount" type="number" min="0.01" step="any" required placeholder="Money made ($)" aria-label="Money made in dollars"><button class="btn">Add</button></form>`;
const addEarned = async (form) => { await save('money', { id: uid(), kind: 'in', day: T.today, amount: form.amount.value, source: form.dataset.earn }); toast('Added to today. The Money section has the full list.'); };
const goTo = (e) => { const b = e.target.closest('[data-to]'); if (b) go(b.dataset.to); return !!b; };

// ---------- Today ----------
const METRICS = { followers: 'Followers', views: 'Views', playing: 'Players right now', visits: 'Game visits', income: 'Income this month', profit: 'Profit this month' };
const DOLLARS = ['income', 'profit'];
export function todayPage(el) {
  const hour = new Date().getHours();
  el.innerHTML = `<div class="page"><div><div class="row"><h1>Good ${hour < 12 ? 'morning' : hour < 18 ? 'afternoon' : 'evening'}, ${esc(S.settings.name || S.user)}</h1><span class="dim">${new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })}</span><label class="push" title="Reminders, a brief of your day and draft replies"><input type="checkbox" id="thinkAhead"> Think ahead</label></div><div id="ahead"></div></div>
    <div class="cols"><div class="panel"><h2>Right now</h2><div id="now"></div></div>${shown('calendar') ? '<div class="panel"><h2>Today’s events</h2><div id="agenda"></div></div>' : ''}<div class="panel"><h2>What finished</h2><div id="recent"></div></div></div>
    <div class="tiles" id="tiles"></div>
    <div class="cols"><div class="panel"><h2>Goals</h2><div id="goals"></div><form id="goal" class="row"><select name="metric" aria-label="What to count">${options(METRICS)}</select><input name="target" type="number" min="1" step="any" required placeholder="Target" aria-label="Target" style="flex:1"><button class="btn">Add goal</button></form></div>
    <div class="panel"><h2>Ideas</h2><form id="idea" class="row"><input name="text" required maxlength="5000" autocomplete="off" placeholder="Jot down an idea" aria-label="Idea" style="flex:1"><button class="btn">Save</button></form><div id="ideas"></div></div></div></div>`;
  const ahead = aheadBox($('#ahead'), $('#thinkAhead'));
  const draw = () => {
    drawNow();
    ahead();
    if ($('#agenda')) agenda($('#agenda')).catch(() => {});
    $('#recent').innerHTML = T.recent.filter((r) => r.type !== 'input').slice(0, 6).map((r) => `<div class="row line"><span class="clip">${r.type === 'goal' ? `Goal reached: ${esc(r.name)}` : `${esc(r.agent)} in ${esc(r.name)}`}</span><span class="dim push">${new Date(r.at).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}</span></div>`).join('') || '<p class="dim">Finished Claude and Codex work shows up here.</p>';
    const v = T.values;
    $('#tiles').innerHTML = [
      shown('socials') && tile('Views', compact(v.views), `${signed(T.week.views)} this week`, 'socials'), shown('socials') && tile('Followers', compact(v.followers), `${signed(T.week.followers)} this week`, 'socials'),
      shown('games') && tile('Playing now', compact(v.playing), `${signed(T.week.visits)} visits this week`, 'games'),
      shown('money') && tile('Income this month', exact(T.month.in), '', 'money'), shown('money') && tile('Profit this month', exact(T.month.profit), `after ${exact(T.month.out)} spent`, 'money'),
    ].filter(Boolean).join('');
    $('#goals').innerHTML = T.goals.map((g) => {
      const now = v[g.metric], part = Math.min(1, Math.max(0, now / g.target)), show = DOLLARS.includes(g.metric) ? exact : compact;
      return `<div class="line"><div class="row"><span>${METRICS[g.metric]}</span><span class="push">${show(now)} of ${show(g.target)}${g.reached ? ' · reached' : ''}</span><button data-drop="${g.id}" aria-label="Remove goal ${METRICS[g.metric]}">✕</button></div><div class="meter"><i style="width:${part * 100}%"></i></div></div>`;
    }).join('') || '<p class="dim">Set a target, such as 10,000 followers. The voice tells you when you reach it.</p>';
    $('#ideas').innerHTML = `${T.ideas.slice(-3).reverse().map((i) => `<p class="line clip">${esc(i.text)}</p>`).join('')}${T.ideas.length ? '<button data-to="projects" class="dim">Open the idea inbox</button>' : ''}`;
  };
  $('#goal').onsubmit = guard(async (e) => { e.preventDefault(); await save('goals', { id: uid(), ...fields(e.target) }); e.target.reset(); draw(); });
  $('#idea').onsubmit = guard(async (e) => { e.preventDefault(); await save('ideas', { id: uid(), ...fields(e.target) }); e.target.reset(); draw(); });
  el.firstChild.onclick = guard(async (e) => {
    const b = e.target.closest('button');
    if (!b || goTo(e)) return;
    if (b.dataset.drop) sure(b, 'Remove?', guard(async () => { await remove('goals', b.dataset.drop); draw(); }));
    if (b.dataset.id) { go('build'); select(b.dataset.id); reveal(b.dataset.id); }
    if (b.dataset.start) go('build');
  });
  return live(el.firstChild, draw);
}
// Also called every two seconds by the main loop.
export function drawNow() {
  const order = { 'Needs you': 0, Finished: 1, Working: 2, Idle: 3, Ended: 4 };
  const html = S.sessions.toSorted((a, b) => order[a.status] - order[b.status]).map((s) => `<button class="sess wide" data-id="${s.id}"><i class="dot ${s.kind}"></i><span class="clip">${esc(s.kind)} · ${esc(s.title)}</span><span class="push ${s.status === 'Needs you' ? 'needs' : 'dim'}">${s.status}</span></button>`).join('')
    || '<p class="dim">Nothing is running.</p><button class="btn" data-start="1">Open the canvas</button>';
  if ($('#now').dataset.now !== html && !held($('#now'))) { $('#now').dataset.now = html; $('#now').innerHTML = html; }
}

// ---------- Socials ----------
const numbersForm = (x, ...inputs) => `<form class="row" data-numbers="${x.id}">${inputs.map(([k, label]) => `<input name="${k}" type="number" min="0" step="1" placeholder="${label}" aria-label="${label}">`).join('')}<button class="btn">Update</button></form>`;
const problem = (id) => T.problems[id] ? `<p class="needs small">${esc(T.problems[id])}</p>` : '';
export function socialsPage(el) {
  el.innerHTML = `<div class="page"><div class="row"><h1>Socials</h1><button id="again" class="btn push">Update now</button></div><div class="tiles" id="tiles"></div>
    <form id="add" class="row panel"><select name="platform" aria-label="Platform">${options(PLATFORMS)}</select><input name="handle" required maxlength="200" placeholder="@yourname" aria-label="Channel or account" style="flex:1"><button class="btn">Add account</button></form><div class="cols" id="cards"></div></div>`;
  const draw = () => {
    const made = T.channels.reduce((n, c) => n + earned(c.id), 0);
    $('#tiles').innerHTML = tile('Views', compact(T.values.views), `${signed(T.week.views)} this week`) + tile('Followers', compact(T.values.followers), `${signed(T.week.followers)} this week`) + tile('Money made', exact(made), 'from these accounts');
    $('#cards').innerHTML = T.channels.map((c) => {
      const now = latest(c), auto = c.platform === 'youtube' && S.settings.youtubeKey;
      return `<section class="panel stack"><div class="row"><b class="clip">${esc(c.handle)}</b><span class="badge">${PLATFORMS[c.platform]}</span><button class="push" data-drop="${c.id}" aria-label="Remove ${esc(c.handle)}">✕</button></div>
        <div class="trio"><div><span class="dim">Views</span><b>${compact(now.views ?? 0)}</b><span class="dim small">${signed(T.changes[c.id] ?? 0)} this week</span></div><div><span class="dim">Followers</span><b>${compact(now.followers ?? 0)}</b></div><div><span class="dim">Money made</span><b>${exact(earned(c.id))}</b></div></div>
        ${spark(c.history, 'views', 'Views')}${problem(c.id)}
        ${auto ? '<p class="dim small">Updates by itself every five minutes.</p>' : numbersForm(c, ['views', 'Views'], ['followers', 'Followers'])}
        ${c.platform === 'youtube' && !auto ? '<button class="dim small" data-to="settings">Make YouTube update by itself</button>' : ''}${earn(c.id)}</section>`;
    }).join('') || '<p class="dim">Add your first account above. YouTube can update by itself. For Instagram, TikTok and the others you type the numbers in, and the app keeps the history.</p>';
  };
  return tracker(el, 'channels', draw);
}

// ---------- Games ----------
const MAKING = { no: 'Not making money yet', ready: 'Ready to monetize', yes: 'Making money' };
// ask: what links the person's own creation. total: what the game counts. live: the numbers that update by themselves.
const GAMES = {
  roblox: { name: 'Roblox', ask: 'Link: roblox.com/games/…', total: 'Visits', live: ['playing', 'visits'], note: 'Players and visits update every five minutes.', page: (id) => `https://www.roblox.com/games/${id}` },
  fortnite: { name: 'Fortnite', ask: 'Island code: 1234-5678-9012', total: 'Plays', live: ['playing', 'visits'], note: 'Players and plays update every five minutes. Fortnite shows numbers from 5 players up, and plays count from the week before you connected.' },
  vrchat: { name: 'VRChat', ask: 'World link: vrchat.com/home/world/wrld_…', total: 'Visits', live: ['visits'], note: 'Visits update about once an hour. VRChat only shows the player count to people who are signed in, so type that in.', page: (id) => `https://vrchat.com/home/world/${id}` },
  gmod: { name: 'Garry’s Mod', ask: 'Steam Workshop link: …/filedetails/?id=…', total: 'Subscribers', live: ['visits'], note: 'Subscribers update every five minutes. Steam has no player count for a Workshop item, so type that in.', page: (id) => `https://steamcommunity.com/sharedfiles/filedetails/?id=${id}` },
  sandbox: { name: 'The Sandbox', ask: 'Name of your experience', total: 'Visits', live: [], note: 'The Sandbox has no public numbers. Type them in and the app keeps the history.' },
  hytale: { name: 'Hytale', ask: 'Name of your server or mod', total: 'Visits', live: [], note: 'Hytale has no public numbers. Type them in and the app keeps the history.' },
  other: { name: 'Another game', ask: 'Name of the game', total: 'Visits', live: [], note: 'Type the numbers in and the app keeps the history.' },
};
const names = (list) => Object.fromEntries(Object.entries(list).map(([k, v]) => [k, v.name]));
const newGame = (platform, handle) => save('games', { id: uid(), platform, ...(GAMES[platform].live.length ? { place: handle } : { name: handle }) });
export function gamesPage(el) {
  el.innerHTML = `<div class="page"><div class="row"><h1>Games</h1><button id="again" class="btn push">Update now</button></div><div class="tiles" id="tiles"></div>
    <form id="add" class="row panel"><select name="platform" aria-label="Platform">${options(names(GAMES))}</select><input name="handle" required maxlength="500" aria-label="Game link or name" style="flex:1"><button class="btn">Add game</button></form><div class="cols" id="cards"></div></div>`;
  const hint = () => { $('#add').handle.placeholder = GAMES[$('#add').platform.value].ask; };
  $('#add').platform.onchange = hint;
  hint();
  const draw = () => {
    const made = T.games.reduce((n, g) => n + earned(g.id), 0);
    $('#tiles').innerHTML = tile('Playing now', T.values.playing.toLocaleString()) + tile('Visits and plays', compact(T.values.visits), `${signed(T.week.visits)} this week`) + tile('Making money', `${T.games.filter((g) => g.status === 'yes').length} of ${T.games.length}`) + tile('Money made', exact(made), 'from these games');
    $('#cards').innerHTML = T.games.map((g) => {
      const now = latest(g), about = GAMES[g.platform], counted = about.live.includes('playing');
      return `<section class="panel stack"><div class="row"><b class="clip">${esc(g.name)}</b><span class="badge">${about.name}</span><button class="push" data-drop="${g.id}" aria-label="Remove ${esc(g.name)}">✕</button></div>
        <div class="trio"><div><span class="dim">Playing now</span><b>${(now.playing ?? 0).toLocaleString()}</b>${counted ? `<span class="dim small">most today: ${(now.peak ?? 0).toLocaleString()}</span>` : ''}</div><div><span class="dim">${about.total}</span><b>${compact(now.visits ?? 0)}</b><span class="dim small">${signed(T.changes[g.id] ?? 0)} this week</span></div><div><span class="dim">Money made</span><b>${exact(earned(g.id))}</b></div></div>
        ${spark(g.history, counted ? 'peak' : about.live.length ? 'visits' : 'playing', counted ? 'Most players each day' : about.live.length ? about.total : 'Players')}${problem(g.id)}
        <select data-status-of="${g.id}" aria-label="Is ${esc(g.name)} making money?">${options(MAKING, g.status)}</select>
        <div class="row"><span class="dim small">${about.note}</span>${about.page ? `<a class="push small" style="flex:none" target="_blank" rel="noopener" href="${esc(about.page(g.place))}">Open on ${g.platform === 'gmod' ? 'Steam' : about.name}</a>` : ''}</div>
        ${counted ? '' : numbersForm(g, ['playing', 'Players now'], ...(about.live.length ? [] : [['visits', 'Total visits']]))}${earn(g.id)}</section>`;
    }).join('') + Object.entries(GAMES).filter(([k]) => k !== 'other' && !T.games.some((g) => g.platform === k)).map(([k, about]) => `<section class="panel stack" style="align-self:start"><div class="row"><b>${about.name}</b><span class="badge">Not connected</span></div>
        <p class="dim small" style="margin:0">${about.note}</p><form class="row" data-connect="${k}"><input name="handle" required maxlength="500" placeholder="${about.ask}" aria-label="${about.name}: ${about.ask}" style="flex:1;min-width:0"><button class="btn">Connect</button></form></section>`).join('');
  };
  return tracker(el, 'games', draw);
}
// Socials and Games work the same way: add, update, earn and remove.
function tracker(el, list, draw) {
  $('#again').onclick = guard(async (e) => { const b = e.currentTarget; b.disabled = true; try { T = await api('refresh', {}); draw(); } finally { b.disabled = false; } });
  $('#add').onsubmit = guard(async (e) => {
    e.preventDefault();
    const { platform, handle } = fields(e.target);
    await (list === 'games' ? newGame(platform, handle) : save(list, { id: uid(), platform, handle }));
    e.target.handle.value = '';
    draw();
  });
  $('#cards').onsubmit = guard(async (e) => {
    e.preventDefault();
    if (e.target.dataset.earn) await addEarned(e.target);
    else if (e.target.dataset.connect) await newGame(e.target.dataset.connect, e.target.handle.value);
    else await save(list, { ...T[list].find((x) => x.id === e.target.dataset.numbers), ...fields(e.target) });
    draw();
  });
  $('#cards').onchange = guard(async (e) => { const id = e.target.dataset.statusOf; if (id) { await save(list, { ...T[list].find((x) => x.id === id), status: e.target.value }); draw(); } });
  $('#cards').onclick = (e) => { const b = e.target.closest('[data-drop]'); if (b) sure(b, 'Remove?', guard(async () => { await remove(list, b.dataset.drop); draw(); })); else goTo(e); };
  return live(el.firstChild, draw);
}

// ---------- Money ----------
const sources = () => ({ '': 'Nothing in particular', ...Object.fromEntries([...T.channels.map((c) => [c.id, `${c.handle} (${PLATFORMS[c.platform]})`]), ...T.games.map((g) => [g.id, g.name]), ...T.projects.map((p) => [p.id, p.name])]) });
export function moneyPage(el) {
  el.innerHTML = `<div class="page"><h1>Money</h1><div class="tiles" id="tiles"></div><div class="panel"><div class="row"><h2 style="margin:0">Last six months</h2><span class="push"><i class="key" style="background:var(--codex)"></i>Income</span><span><i class="key" style="background:var(--claude)"></i>Spending</span></div><div id="months"></div></div>
    <div class="panel" style="margin-top:12px"><form id="add" class="wrap"><select name="kind" aria-label="Kind"><option value="in">Income</option><option value="out">Spending</option></select><input name="amount" type="number" min="0.01" step="any" required placeholder="Amount ($)" aria-label="Amount in dollars"><input name="note" maxlength="200" placeholder="What for, such as Claude subscription" aria-label="What for" style="flex:1 1 200px"><select name="source" aria-label="Belongs to"></select><input name="day" type="date" required aria-label="Date"><label><input type="checkbox" name="monthly"> Every month</label><button class="btn">Add</button></form><div id="list"></div>
    <label class="line"><input type="checkbox" id="ai" ${S.settings.apiBilling ? 'checked' : ''}> Count my Claude and Codex usage as spending. Turn this on only if you pay for each use. With a subscription, add its price as monthly spending instead.</label><p id="noPrice" class="dim small"></p></div></div>`;
  const draw = () => {
    const m = T.month;
    $('#tiles').innerHTML = tile('Income this month', exact(m.in)) + tile('Spending this month', exact(m.out), m.ai ? `${exact(m.ai)} of it AI usage` : '') + tile('Profit this month', exact(m.profit)) + tile('Profit all time', exact(T.all.profit), `${exact(T.all.in)} in, ${exact(T.all.out)} out`);
    const high = Math.max(1, ...T.months.flatMap((x) => [x.in, x.out]));
    $('#months').innerHTML = `<div class="months">${T.months.map((x) => { const name = new Date(`${x.month}-15`).toLocaleDateString(undefined, { month: 'short' }); return `<div title="${name}: ${exact(x.in)} in, ${exact(x.out)} out, ${exact(x.profit)} profit"><div class="bars"><i style="height:${x.in / high * 100}%;background:var(--codex)"></i><i style="height:${x.out / high * 100}%;background:var(--claude)"></i></div><span>${name}</span><b>${exact(x.profit)}</b></div>`; }).join('')}</div><p class="dim small">The number under each month is the profit.</p>`;
    $('#noPrice').textContent = T.unpriced.length ? `Your real AI spending is higher: there is no price for ${T.unpriced.join(', ')}, so its use is not counted. You can add prices, see Usage in the manual.` : '';
    const names = sources(), form = $('#add');
    if (document.activeElement !== form.source) form.source.innerHTML = options(names, form.source.value);
    form.day.value ||= T.today;
    const deals = T.all.sources.deals;
    $('#list').innerHTML = T.money.length || deals ? `<table><thead><tr><th>Date</th><th>What for</th><th>Belongs to</th><th class="num">Amount</th><th></th></tr></thead><tbody>
      ${deals ? `<tr><td></td><td>Paid brand deals</td><td>Brand Deals</td><td class="num">${exact(deals)}</td><td></td></tr>` : ''}${T.money.toSorted((a, b) => b.day.localeCompare(a.day)).map((e) => `<tr data-id="${e.id}"><td>${day(e.day)}${e.monthly ? `<span class="dim small">, every month${e.until ? ` until ${day(e.until)}` : ''}</span>` : ''}</td><td>${esc(e.note)}</td><td>${e.source ? esc(names[e.source] ?? 'Removed') : ''}</td><td class="num">${e.kind === 'out' ? '−' : ''}${exact(e.amount)}</td><td class="num">${e.monthly && !e.until ? '<button data-stop>Stop</button>' : ''}<button data-drop aria-label="Remove ${esc(e.note || 'entry')}">✕</button></td></tr>`).join('')}</tbody></table>`
      : '<p class="dim">Add what you earn and what you pay for. Money you add on a game or social account shows up here too, and so do paid brand deals.</p>';
  };
  $('#add').onsubmit = guard(async (e) => { e.preventDefault(); const f = fields(e.target); await save('money', { id: uid(), ...f, monthly: f.monthly === 'on' }); e.target.reset(); draw(); });
  $('#ai').onchange = guard(async (e) => { await set({ apiBilling: e.target.checked }); T = await api('track'); draw(); });
  $('#list').onclick = (e) => {
    const b = e.target.closest('button'), id = b?.closest('tr').dataset.id;
    if (b?.dataset.stop !== undefined) sure(b, 'Stop today?', guard(async () => { await save('money', { ...T.money.find((x) => x.id === id), until: T.today }); draw(); }));
    if (b?.dataset.drop !== undefined) sure(b, 'Remove?', guard(async () => { await remove('money', id); draw(); }));
  };
  return live(el.firstChild, draw);
}

// ---------- Projects and ideas ----------
const STATES = { idea: 'Idea', building: 'Building', live: 'Live', paused: 'Paused' };
export function projectsPage(el) {
  const folders = Object.fromEntries([['', 'No folder yet'], [S.home, 'Home'], ...S.workspaces.filter((w) => w.folder).map((w) => [w.folder, w.name]), ...(desktop ? [['pick', 'Choose a folder…']] : [])]);
  el.innerHTML = `<div class="page"><h1>Projects</h1><div class="panel" style="margin:16px 0 12px"><h2>Idea inbox</h2><form id="idea" class="row"><input name="text" required maxlength="5000" autocomplete="off" placeholder="An idea for an app, a video or a game" aria-label="Idea" style="flex:1"><button class="btn">Save</button></form><div id="ideas"></div></div>
    <form id="add" class="wrap panel"><input name="name" required maxlength="200" placeholder="Project name" aria-label="Project name" style="flex:1 1 160px"><input name="url" maxlength="500" placeholder="Web address, if it has one" aria-label="Web address" style="flex:1 1 180px"><select name="folder" aria-label="Folder">${options(folders)}</select><button class="btn">Add project</button></form><div class="cols" id="cards"></div></div>`;
  let up = {};
  const project = (id) => T.projects.find((p) => p.id === id);
  const draw = () => {
    $('#ideas').innerHTML = T.ideas.toReversed().map((i) => `<div class="row line" data-id="${i.id}"><span style="flex:1">${esc(i.text)}</span><span class="dim small">${day(i.day)}</span><button class="btn" data-claude ${S.tools.claude ? '' : 'disabled title="Claude Code is not installed"'}>Start Claude</button><button class="btn" data-project>Make it a project</button><button data-drop aria-label="Remove idea">✕</button></div>`).join('') || `<p class="dim">Save ideas here the moment you have them.${desktop ? ' ⌘I works on every page.' : ''}</p>`;
    $('#cards').innerHTML = T.projects.map((p) => `<section class="panel stack" data-id="${p.id}"><div class="row"><b class="clip">${esc(p.name)}</b><select data-state class="push" aria-label="State of ${esc(p.name)}">${options(STATES, p.status)}</select><button data-drop aria-label="Remove ${esc(p.name)}">✕</button></div>
      ${p.url ? `<div class="row small"><i class="dot ${p.id in up ? up[p.id] ? 'up' : 'down' : ''}"></i><span class="dim">${p.id in up ? up[p.id] ? 'Online' : 'Not answering' : 'Checking'}</span><a class="clip push" target="_blank" rel="noopener" href="${esc(p.url)}">${esc(p.url.replace(/^https?:\/\/|\/$/g, ''))}</a></div>` : ''}
      <div>${p.todos.map((t, i) => `<div class="row"><label class="row" style="flex:1"><input type="checkbox" data-todo="${i}" ${t.done ? 'checked' : ''}><span class="${t.done ? 'dim done' : ''}">${esc(t.text)}</span></label><button data-untodo="${i}" aria-label="Remove ${esc(t.text)}">✕</button></div>`).join('')}</div>
      <form class="row"><input name="todo" required maxlength="500" autocomplete="off" placeholder="What is left to do?" aria-label="New step for ${esc(p.name)}" style="flex:1"><button class="btn">Add</button></form>
      ${p.folder ? `<div class="row"><button class="btn" data-open="claude" ${S.tools.claude ? '' : 'disabled'}>Claude</button><button class="btn" data-open="codex" ${S.tools.codex ? '' : 'disabled'}>Codex</button><button class="btn" data-open="shell">Shell</button><span class="dim small clip push">${esc(short(p.folder))}</span></div>` : ''}</section>`).join('') || '<p class="dim">Add each app, game or site you are building.</p>';
  };
  const check = async () => { up = await api('live'); if (el.firstChild?.isConnected && $('#cards') && !$('#cards').contains(document.activeElement)) draw(); };
  $('#idea').onsubmit = guard(async (e) => { e.preventDefault(); await save('ideas', { id: uid(), ...fields(e.target) }); e.target.reset(); draw(); });
  $('#add').onsubmit = guard(async (e) => { e.preventDefault(); await save('projects', { id: uid(), ...fields(e.target) }); e.target.reset(); draw(); check(); });
  $('#add').folder.onchange = guard(async (e) => {
    if (e.target.value !== 'pick') return;
    const p = await desktop.pickFolder();
    if (p) e.target.add(new Option(short(p), p), 0);
    e.target.value = p ?? '';
  });
  $('#ideas').onclick = guard(async (e) => {
    const b = e.target.closest('button'), idea = T.ideas.find((i) => i.id === b?.closest('[data-id]').dataset.id);
    if (!b) return;
    if (b.dataset.claude !== undefined) await launch({ kind: 'claude', prompt: idea.text });
    if (b.dataset.project !== undefined) { await save('projects', { id: uid(), name: idea.text.slice(0, 80), status: 'idea', todos: idea.text.length > 80 ? [{ text: idea.text.slice(0, 500) }] : [] }); await remove('ideas', idea.id); draw(); }
    if (b.dataset.drop !== undefined) sure(b, 'Remove?', guard(async () => { await remove('ideas', idea.id); draw(); }));
  });
  $('#cards').onsubmit = guard(async (e) => { e.preventDefault(); const p = project(e.target.closest('[data-id]').dataset.id); await save('projects', { ...p, todos: [...p.todos, { text: e.target.todo.value }] }); draw(); $(`[data-id="${p.id}"] [name=todo]`).focus(); });
  $('#cards').onchange = guard(async (e) => {
    const p = project(e.target.closest('[data-id]').dataset.id), n = e.target.dataset.todo;
    if (n === undefined && e.target.dataset.state === undefined) return; // Enter in the text box also counts as a change
    if (n !== undefined) await save('projects', { ...p, todos: p.todos.map((t, i) => i === Number(n) ? { ...t, done: e.target.checked } : t) });
    if (e.target.dataset.state !== undefined) await save('projects', { ...p, status: e.target.value });
    draw();
  });
  $('#cards').onclick = guard(async (e) => {
    const b = e.target.closest('button'), p = project(b?.closest('[data-id]')?.dataset.id);
    if (!p) return;
    if (b.dataset.open) await launch({ kind: b.dataset.open, cwd: p.folder });
    if (b.dataset.untodo !== undefined) { await save('projects', { ...p, todos: p.todos.filter((_, i) => i !== Number(b.dataset.untodo)) }); draw(); }
    if (b.dataset.drop !== undefined) sure(b, 'Remove?', guard(async () => { await remove('projects', p.id); draw(); }));
  });
  return live(el.firstChild, draw).then(() => { if (T.projects.some((p) => p.url)) check().catch(() => {}); });
}
export function jotIdea() {
  const d = document.createElement('dialog');
  d.innerHTML = '<form method="dialog" class="stack"><h2>New idea</h2><textarea name="text" rows="4" maxlength="5000" aria-label="Idea" placeholder="What did you think of?"></textarea><div class="row"><button class="push" value="no" formnovalidate>Cancel</button><button class="btn" value="yes">Save</button></div></form>';
  document.body.append(d);
  const f = $('form', d);
  f.text.onkeydown = (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); d.close('yes'); } };
  d.onclose = guard(async () => { const text = f.text.value.trim(); d.remove(); if (d.returnValue === 'yes' && text) { await save('ideas', { id: uid(), text }); toast('Saved in your idea inbox.'); if (['today', 'projects'].includes(location.hash.slice(1))) go(location.hash.slice(1)); } });
  d.showModal();
}

// ---------- look ----------
const BACKGROUNDS = { ...(window.desktop && { glass: 'My desktop' }), dusk: 'Dusk', dunes: 'Dunes', mist: 'Mist', aurora: 'Aurora', ocean: 'Ocean', graphite: 'Graphite' };
const picture = (name) => name.endsWith('.jpg') ? `backgrounds/${name}` : `art/${name}.jpg`;
// S can be replaced while this waits, so it is looked up again afterwards.
export const set = async (change) => { const saved = await api('settings', change); S.settings = saved; };
let art = { name: '', image: null };
// The blur is drawn once into a canvas. Blurring live would cost graphics power on every terminal update.
export async function look() {
  const { blur, tint } = S.settings;
  let name = S.settings.background;
  if (name === 'glass' && !desktop) name = 'dusk';
  document.body.classList.toggle('glass', name === 'glass');
  document.body.style.setProperty('--tint', tint / 100);
  if (name === 'glass') return;
  if (art.name !== name) {
    const image = new Image();
    image.src = picture(name);
    try { await image.decode(); } catch { if (name !== 'dusk') { S.settings.background = 'dusk'; return look(); } return; }
    art = { name, image };
    document.body.style.setProperty('--art', `url("${picture(name)}")`);
  }
  const { image } = art, canvas = $('#backdrop canvas'), g = canvas.getContext('2d'), filters = 'filter' in g;
  const w = canvas.width = Math.min(image.naturalWidth, filters ? blur > 4 ? 1440 : 2880 : blur ? 1440 / blur : 2880), h = canvas.height = Math.max(1, Math.round(w * image.naturalHeight / image.naturalWidth));
  const px = blur * w / 1440;
  if (filters) g.filter = blur ? `blur(${px}px)` : 'none'; // Safari has no canvas filter, so there a tiny picture is stretched instead
  const edge = filters ? px * 2 : 0; // drawn past the edges, where a blur would fade out
  g.drawImage(image, -edge, -edge, w + 2 * edge, h + 2 * edge);
}
async function addPhoto(file) {
  let body = file;
  try {
    const b = await createImageBitmap(file), k = Math.min(1, 3840 / Math.max(b.width, b.height)), c = new OffscreenCanvas(Math.round(b.width * k), Math.round(b.height * k));
    c.getContext('2d').drawImage(b, 0, 0, c.width, c.height);
    body = await c.convertToBlob({ type: 'image/jpeg', quality: .92 });
  } catch { /* a format this page cannot read, such as HEIC: the server tries */ }
  const r = await fetch('/api/picture', { method: 'POST', body }), x = await r.json();
  if (!r.ok) throw new Error(x.error);
  S.pictures.push(x.name);
  await set({ background: x.name });
  await look();
}
const gallery = () => `${Object.entries(BACKGROUNDS).map(([k, v]) => `<button data-bg="${k}" aria-pressed="${S.settings.background === k}" ${k === 'glass' ? '' : `style="background-image:url(${picture(k)})"`}><span>${v}</span></button>`).join('')}${S.pictures.map((p) => `<div class="mine"><button data-bg="${p}" aria-label="Your photo" aria-pressed="${S.settings.background === p}" style="background-image:url(${picture(p)})"></button><button data-unbg="${p}" aria-label="Remove photo">✕</button></div>`).join('')}<label class="add" tabindex="0"><input type="file" accept="image/*,.heic" hidden>Add your photo</label>`;
function galleryWorks(box) {
  const draw = () => { box.innerHTML = gallery(); };
  box.onclick = guard(async (e) => {
    const b = e.target.closest('button');
    if (b?.dataset.bg) { await set({ background: b.dataset.bg }); await look(); draw(); box.dispatchEvent(new Event('picked')); }
    if (b?.dataset.unbg) sure(b, 'Remove?', guard(async () => { S.pictures = await api('picture/remove', { name: b.dataset.unbg }); if (S.settings.background === b.dataset.unbg) { S.settings.background = 'dusk'; await look(); } draw(); }));
  });
  box.onkeydown = (e) => { if (e.target.matches('.add') && ['Enter', ' '].includes(e.key)) { e.preventDefault(); $('input', box).click(); } };
  const take = guard(async (file) => { if (!file) return; toast('Adding your photo…'); await addPhoto(file); toast(''); draw(); box.dispatchEvent(new Event('picked')); });
  box.onchange = (e) => take(e.target.files[0]);
  box.ondragover = (e) => e.preventDefault();
  box.ondrop = (e) => { e.preventDefault(); take(e.dataTransfer.files[0]); };
  draw();
}

// ---------- voice ----------
const EXAMPLE = { finished: { agent: 'Claude', name: 'my website' }, input: { agent: 'Claude', name: 'my website' }, goal: { name: '10,000 followers' }, event: { name: 'Team call', minutes: '10' } };
// Only voices on this computer. Chrome's online voices would send the text to Google.
const voices = () => speechSynthesis.getVoices().filter((v) => v.localService);
const natural = () => S.settings.voice.engine !== 'computer';
let queue = Promise.resolve(), round = 0, playing = null;
export function speak(type, words = EXAMPLE[type]) {
  const text = S.settings.voice[type].text.replace(/\{(\w+)\}/g, (all, k) => words[k] ?? '');
  if (!natural()) return computerSays(text);
  const mine = round;
  // Whatever goes wrong with the chosen voice, the computer's own voice still says it.
  queue = queue.then(() => mine === round && play(text, mine)).catch((e) => { if (mine !== round) return; toast(`${e.message} The computer voice took over.`); computerSays(text); });
}
// An answer from a chat, without its formatting. A second press stops it.
const loud = () => playing || speechSynthesis.speaking;
export function readAloud(markdown) {
  if (loud()) return hush();
  const text = markdown.replace(/^ {0,3}```[\s\S]*?(^ {0,3}```.*$|(?![\s\S]))/gm, ' (code) ').replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').replace(/^[#>\s|*-]+|[*`_|]/gm, '').trim();
  const mine = round;
  // Long texts go sentence by sentence, because the voices take up to 600 letters at once.
  for (const bit of text.match(/[^.!?\n]{1,480}[.!?\n]*\s*/g) ?? []) {
    if (!bit.trim()) continue;
    if (!natural()) computerSays(bit.trim());
    else queue = queue.then(() => mine === round && play(bit.trim(), mine)).catch((e) => { if (mine !== round) return; toast(`${e.message} The computer voice took over.`); computerSays(bit.trim()); });
  }
}
function hush() {
  round++;
  speechSynthesis.cancel();
  playing?.();
}
async function play(text, mine) {
  let r;
  try { r = await fetch('/api/say', { method: 'POST', body: JSON.stringify({ text }), signal: AbortSignal.timeout(25_000) }); } catch { throw new Error('The voice took too long.'); }
  if (!r.ok) throw new Error((await r.json()).error);
  const url = URL.createObjectURL(await r.blob()), sound = new Audio(url), v = S.settings.voice;
  if (mine !== round) return;
  sound.playbackRate = v.rate;
  sound.volume = v.volume;
  try {
    await new Promise((done, no) => {
      playing = () => { sound.pause(); done(); };
      sound.onended = done;
      sound.onerror = () => no(new Error('That sound does not play here.'));
      sound.play().catch(no);
    });
  } finally { playing = null; URL.revokeObjectURL(url); }
}
function computerSays(text) {
  const v = S.settings.voice, say = new SpeechSynthesisUtterance(text);
  const mine = voices();
  say.voice = mine.find((x) => x.name === v.voice) ?? mine.find((x) => x.default) ?? mine.find((x) => x.lang.startsWith(navigator.language.slice(0, 2))) ?? null;
  say.rate = v.rate;
  say.volume = v.volume;
  speechSynthesis.speak(say);
}
export function quietNow(v, now = new Date().toTimeString().slice(0, 5)) {
  return v.quiet && (v.from <= v.to ? now >= v.from && now < v.to : now >= v.from || now < v.to);
}
export function listen() {
  let speaker = !navigator.locks; // with two windows open, only one speaks
  navigator.locks?.request('voice', () => { speaker = true; return new Promise(() => {}); });
  const connect = () => {
    const ws = new WebSocket(`ws://${location.host}/alerts`);
    ws.onmessage = (e) => {
      const a = JSON.parse(e.data), v = S.settings.voice;
      if (a.type === 'goal') toast(`Goal reached: ${a.name}`);
      if (speaker && v.on && v[a.type].on && !quietNow(v) && (v.when === 'always' || !document.hasFocus())) speak(a.type, a);
    };
    ws.onclose = () => setTimeout(connect, 3000);
  };
  connect();
}

// ---------- permissions ----------
const MAY = {
  edit: ['Create and change files', 'In the folder of its tab. Anywhere else it asks.'], commands: ['Run commands', 'Such as tests, installs and scripts. Commands that only look at files never ask.'], web: ['Read the web', 'Search and open pages.'],
  send: ['Send or publish', 'Emails, messages, posts, git push.'], delete: ['Delete', 'Files, emails, events and so on.'], buy: ['Buy or pay', 'Anything that costs money.'],
};
// Returns a function that saves what the form shows.
function permissions(box, own = !S.settings.permissions) {
  const now = S.settings.permissions ?? S.preset;
  box.innerHTML = `<form>${Object.entries(MAY).map(([k, [name, help]]) => `<label class="row line"><span style="flex:1">${name}<br><span class="dim small">${help}</span></span><select name="${k}">${options({ go: 'Go ahead', ask: 'Ask first' }, now[k] ? 'go' : 'ask')}</select></label>`).join('')}
    <label class="line"><input type="checkbox" name="own" ${own ? 'checked' : ''}> Leave it to the settings Claude and Codex already have</label></form>
    <p class="warn small" data-note="commands">A script can also delete or send things, and Aether cannot see that beforehand. Ask first is safer.</p><p class="dim small">Codex follows only the first choice. In an Aether tab it cannot ask, so with “Ask first” it only reads there.</p>`;
  const f = $('form', box), show = () => { for (const s of f.querySelectorAll('select')) s.disabled = f.own.checked; $('[data-note]', box).hidden = f.own.checked || f.commands.value !== 'go'; };
  const save = () => set({ permissions: f.own.checked ? null : Object.fromEntries(Object.keys(MAY).map((k) => [k, f[k].value === 'go'])) });
  f.onsubmit = (e) => e.preventDefault();
  f.onchange = guard(() => { show(); return save(); });
  show();
  return save;
}

// ---------- Customize ----------
const SAYS = { finished: ['When work is finished', 'You can use {agent} and {name}.'], input: ['When it needs you', 'You can use {agent} and {name}.'], goal: ['When you reach a goal', 'You can use {name}.'], event: ['Before an event starts', 'You can use {name} and {minutes}.'] };
const voicePicker = () => `<select data-v="voice" aria-label="Voice"><option value="">Automatic</option>${voices().map((x) => `<option ${x.name === S.settings.voice.voice ? 'selected' : ''} value="${esc(x.name)}">${esc(x.name)} (${esc(x.lang)})</option>`).join('')}</select>`;
const KOKORO = { af_heart: 'Heart', af_bella: 'Bella', af_nicole: 'Nicole (whispers)', af_aoede: 'Aoede', af_kore: 'Kore', af_sarah: 'Sarah', am_michael: 'Michael', am_fenrir: 'Fenrir', am_puck: 'Puck', bf_emma: 'Emma', bf_isabella: 'Isabella', bm_george: 'George', bm_fable: 'Fable' };
const FROM = { a: 'American', b: 'British' };
const mb = (n) => `${Math.round(n / 1e6)} MB`;
// Computer voice, Kokoro or ElevenLabs. Opening one that is not set up yet shows how, and changes nothing until it works.
function engines(box) {
  let open = S.settings.voice.engine, timer;
  const use = async (engine, more = {}) => { await set({ voice: { engine, ...more } }); hush(); speak('finished'); };
  const draw = guard(async () => {
    clearTimeout(timer);
    const now = S.settings.voice.engine, shown = open;
    let html = '';
    if (shown === 'computer') html = `<div class="wrap line">${voicePicker()}</div>${S.mac ? '<p class="dim small">More natural voices are in System Settings, Accessibility, Spoken Content.</p>' : ''}`;
    if (shown === 'kokoro') {
      const k = await api('kokoro');
      if (k.ready) html = `<div class="wrap line"><select data-kokoro aria-label="Kokoro voice">${Object.entries(FROM).map(([c, from]) => `<optgroup label="${from}">${options(Object.fromEntries(k.voices.filter((v) => v[0] === c).map((v) => [v, KOKORO[v] ?? v])), S.settings.voice.kokoro)}</optgroup>`).join('')}</select><button data-unkokoro>Delete the download</button></div><p class="dim small">Runs on this computer, free and offline. It speaks English.</p>`;
      else if (k.busy) {
        html = `<div class="line"><progress max="${k.total}" value="${k.done}" aria-label="Download"></progress></div><div class="row"><span class="dim">${mb(k.done)} of ${mb(k.total)}. It switches over by itself.</span><button data-stop>Stop</button></div>`;
        timer = setTimeout(async () => {
          if (!box.isConnected || open !== 'kokoro') return;
          const after = await api('kokoro').catch(() => null);
          if (after?.ready) { await use('kokoro'); toast('Kokoro is ready.'); }
          draw();
        }, 700);
      } else html = `<p>A natural voice that runs on this computer, free and offline.</p><div class="row"><button class="btn" data-get>${k.done || k.problem ? 'Go on with the download' : `Download (${mb(k.total)})`}</button></div>${k.problem ? `<p class="warn">${esc(k.problem)}</p>` : ''}`;
    }
    if (shown === 'elevenlabs') {
      const form = (text) => `<p>${text}</p><form class="row" data-eleven><input name="key" type="password" autocomplete="off" required aria-label="ElevenLabs API key" placeholder="Paste your ElevenLabs key" style="flex:1"><button class="btn">Connect</button></form><p class="dim small">Make one under <a target="_blank" rel="noopener" href="https://elevenlabs.io/app/settings/api-keys">API keys on ElevenLabs</a>, with access to Voices (read) and Text to Speech. It stays on this computer. What Aether says, such as a folder name, goes to ElevenLabs and uses your credits. A sentence it has said before is free.</p>`;
      if (!S.settings.elevenKey) html = form('Use your own ElevenLabs voices, custom ones too.');
      else try {
        const list = await api('eleven'), v = S.settings.voice.eleven;
        const group = (own, label) => { const some = list.filter((x) => x.own === own); return some.length ? `<optgroup label="${label}">${some.map((x) => `<option value="${esc(x.id)}" ${x.id === v ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</optgroup>` : ''; };
        html = `<div class="wrap line"><select data-voice11 aria-label="ElevenLabs voice">${list.some((x) => x.id === v) ? '' : '<option value="">Choose a voice</option>'}${group(true, 'Your voices')}${group(false, 'From ElevenLabs')}</select><button data-un11>Disconnect</button></div><p class="dim small">What Aether says, such as a folder name, goes to ElevenLabs and uses your credits. A sentence it has said before is free.</p>`;
      } catch (e) { html = `<p class="warn">${esc(e.message)}</p>${form('Paste a new key, or try again later.')}`; }
    }
    if (open !== shown || !box.isConnected) return;
    box.innerHTML = `<div class="seg" role="group" aria-label="Which voice">${Object.entries({ computer: 'Computer voice', kokoro: 'Kokoro', elevenlabs: 'ElevenLabs' }).map(([k, n]) => `<button data-engine="${k}" aria-pressed="${k === shown}">${n}${k === now ? ' ✓' : ''}</button>`).join('')}</div>${html}`;
  });
  box.onclick = guard(async (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.engine) {
      open = b.dataset.engine;
      if (open !== S.settings.voice.engine && (open === 'computer' || (open === 'kokoro' && (await api('kokoro')).ready) || (open === 'elevenlabs' && S.settings.elevenKey && S.settings.voice.eleven))) await use(open);
      return draw();
    }
    if ('get' in b.dataset) { await api('kokoro/get', {}); return draw(); }
    if ('stop' in b.dataset) { await api('kokoro/stop', {}); await new Promise((r) => setTimeout(r, 200)); return draw(); }
    if ('unkokoro' in b.dataset) return sure(b, 'Delete it?', guard(async () => { hush(); await api('kokoro/remove', {}); if (S.settings.voice.engine === 'kokoro') await set({ voice: { engine: 'computer' } }); draw(); }));
    if ('un11' in b.dataset) { hush(); await set({ elevenKey: '', voice: { eleven: '', ...(S.settings.voice.engine === 'elevenlabs' && { engine: 'computer' }) } }); return draw(); }
  });
  box.addEventListener('change', guard(async (e) => {
    if ('kokoro' in e.target.dataset) { await use('kokoro', { kokoro: e.target.value }); draw(); }
    if ('voice11' in e.target.dataset && e.target.value) { await use('elevenlabs', { eleven: e.target.value }); draw(); }
  }));
  box.onsubmit = guard(async (e) => { e.preventDefault(); await set({ elevenKey: e.target.key.value }); draw(); });
  draw();
}
export function settingsPage(el) {
  const s = S.settings, v = s.voice;
  el.innerHTML = `<div class="page"><div class="row"><h1>Customize</h1><button id="intro" class="btn push">Take the tour</button><button id="setup" class="btn">Run the setup again</button></div>
    <section class="panel"><h2>Background</h2><div class="gallery"></div><div class="sliders"><label>Blur <input id="blur" type="range" min="0" max="60" value="${s.blur}"><span></span></label><label>Darkness <input id="tint" type="range" min="0" max="95" value="${s.tint}"><span></span></label><button id="reset" class="btn">Back to normal</button></div><p class="dim small" id="glassNote">With “My desktop”, macOS decides the blur.</p></section>
    <section class="panel"><h2>Voice</h2><label class="line"><input type="checkbox" data-v="on" ${v.on ? 'checked' : ''}> Speak when Claude or Codex stops</label>
      <div id="engine" class="line"></div>
      <div class="wrap line"><label>Speed <input data-v="rate" type="range" min=".5" max="2" step=".1" value="${v.rate}"></label><label>Volume <input data-v="volume" type="range" min="0" max="1" step=".05" value="${v.volume}"></label>
      <select data-v="when" aria-label="When to speak">${options({ always: 'Always', away: 'Only when I am in another app' }, v.when)}</select></div>
      ${Object.entries(SAYS).map(([k, [label, help]]) => `<div class="says"><label><input type="checkbox" data-say="${k}" ${v[k].on ? 'checked' : ''}> ${label}</label><input data-text="${k}" maxlength="300" value="${esc(v[k].text)}" aria-label="${label}: what to say" title="${help}"><button class="btn" data-test="${k}">Test</button></div>`).join('')}
      <div class="wrap line"><label><input type="checkbox" data-v="quiet" ${v.quiet ? 'checked' : ''}> Quiet from</label><input type="time" data-v="from" value="${v.from}" aria-label="Quiet from"><span>to</span><input type="time" data-v="to" value="${v.to}" aria-label="Quiet until"></div>
      <p class="dim small">{agent} becomes Claude or Codex, and {name} becomes the workspace, the goal or the event. This works for Claude and Codex opened from this app.</p>
      ${desktop ? `<label class="line"><input type="checkbox" id="notify" ${s.notify ? 'checked' : ''}> Also show a Mac notification when I am in another app</label>` : ''}</section>
    <section class="panel"><h2>Connections</h2><div id="connections"><p class="dim">Checking…</p></div></section>
    <section class="panel"><h2>Permissions</h2><p>What Claude and Codex may do on their own when you open them here.</p><div id="permissions"></div><p class="dim small">Aether tabs follow a change from the next message on. Terminals that are open keep what they started with.</p></section>
    <section class="panel"><h2>Name and sections</h2><label class="row line">Your name <input id="name" maxlength="40" value="${esc(s.name)}" placeholder="${esc(S.user)}"></label><div id="tabList"></div></section>
    <section class="panel"><h2>YouTube</h2><p>${s.youtubeKey ? 'Connected. Views and subscribers update by themselves.' : 'With a free key from Google, your YouTube numbers update by themselves.'}</p>
      <form id="key" class="row"><input name="key" type="password" autocomplete="off" required aria-label="YouTube API key" placeholder="${s.youtubeKey ? 'Paste a new key to replace it' : 'Paste your key'}" style="flex:1"><button class="btn">Save</button>${s.youtubeKey ? '<button type="button" id="unkey">Disconnect</button>' : ''}</form>
      <details><summary>How to get a key</summary><ol><li>Open <a target="_blank" rel="noopener" href="https://console.cloud.google.com/apis/library/youtube.googleapis.com">YouTube Data API in the Google Cloud console</a>, make a project if it asks, and choose Enable.</li><li>Open <a target="_blank" rel="noopener" href="https://console.cloud.google.com/apis/credentials">Credentials</a>, then Create credentials, API key.</li><li>Paste the key above. It stays on this computer and is sent only to Google.</li></ol></details>
      <p class="dim small">Instagram and TikTok give numbers only to apps they have reviewed, so you type those in in the Socials section.</p></section></div>`;
  galleryWorks($('.gallery'));
  const show = () => { $('#blur').nextElementSibling.textContent = $('#blur').value; $('#tint').nextElementSibling.textContent = `${$('#tint').value}%`; const glass = S.settings.background === 'glass'; $('#blur').disabled = glass; $('#glassNote').hidden = !glass; };
  $('.gallery').addEventListener('picked', show);
  for (const k of ['blur', 'tint']) {
    $(`#${k}`).oninput = (e) => { S.settings[k] = Number(e.target.value); show(); look(); };
    $(`#${k}`).onchange = guard((e) => set({ [k]: Number(e.target.value) }));
  }
  $('#reset').onclick = guard(async () => { await set({ blur: 15, tint: 66 }); $('#blur').value = 15; $('#tint').value = 66; show(); await look(); });
  show();
  $('#setup').onclick = setup;
  $('#intro').onclick = tour;
  if ($('#notify')) $('#notify').onchange = guard((e) => set({ notify: e.target.checked }));
  $('#name').onchange = guard(async (e) => { await set({ name: e.target.value }); drawNav(); });
  el.firstChild.addEventListener('change', guard(async (e) => {
    const { v: k, say, text } = e.target.dataset, x = e.target;
    if (k) await set({ voice: { [k]: x.type === 'checkbox' ? x.checked : x.type === 'range' ? Number(x.value) : x.value } });
    if (say) await set({ voice: { [say]: { on: x.checked } } });
    if (text) { await set({ voice: { [text]: { text: x.value } } }); x.value = S.settings.voice[text].text; }
  }));
  el.firstChild.addEventListener('click', guard(async (e) => {
    const k = e.target.dataset.test;
    if (!k) return;
    await set({ voice: { [k]: { text: $(`[data-text=${k}]`).value } } });
    hush();
    speak(k);
  }));
  $('#key').onsubmit = guard(async (e) => { e.preventDefault(); await set({ youtubeKey: e.target.key.value }); toast('Saved.'); go('settings'); });
  if ($('#unkey')) $('#unkey').onclick = guard(async () => { await set({ youtubeKey: '' }); go('settings'); });
  tabChooser($('#tabList'), true);
  engines($('#engine'));
  guard(connections)($('#connections'));
  permissions($('#permissions'));
  if (!voices().length) speechSynthesis.addEventListener('voiceschanged', () => { const old = $('[data-v=voice]'); if (old) old.outerHTML = voicePicker(); }, { once: true });
}
function tabChooser(box, order) {
  const draw = () => {
    const { tabs, hidden } = S.settings;
    box.innerHTML = tabs.map((t, i) => `<div class="row" data-tab="${t}"><label ${order ? '' : 'style="flex:1"'}><input type="checkbox" aria-label="Show ${esc(setTab[t])}" ${hidden.includes(t) ? '' : 'checked'}> ${order ? '' : esc(setTab[t])}</label>${order ? `<input data-name maxlength="30" value="${esc(S.settings.names[t] ?? setTab[t])}" placeholder="${esc(setTab[t])}" aria-label="Name of the ${esc(setTab[t])} section" style="flex:1;min-width:0"><button data-move="-1" aria-label="Move ${esc(setTab[t])} up" ${i ? '' : 'disabled'}>↑</button><button data-move="1" aria-label="Move ${esc(setTab[t])} down" ${i < tabs.length - 1 ? '' : 'disabled'}>↓</button>` : ''}</div>`).join('') + (order && S.myTabs.length ? `<h2>Sections you made</h2>${S.myTabs.map((t) => `<div class="row" data-own="${t.id}"><input data-name maxlength="40" value="${esc(t.name)}" aria-label="Name of your ${esc(t.name)} section" style="flex:1;min-width:0"><button data-delete aria-label="Delete ${esc(t.name)}">Delete</button></div>`).join('')}` : '');
  };
  const change = async (c) => { await set(c); drawNav(); draw(); };
  box.onchange = guard(async (e) => {
    const own = e.target.closest('[data-own]')?.dataset.own;
    if (own) { try { await api('tab/name', { id: own, name: e.target.value }); } finally { await refresh(); draw(); } return; }
    const t = e.target.closest('[data-tab]').dataset.tab, h = S.settings.hidden; if (e.target.dataset.name !== undefined) { const v = e.target.value.trim(); return change({ names: { [t]: v === setTab[t] ? '' : v } }); }
    return change({ hidden: e.target.checked ? h.filter((x) => x !== t) : [...h, t] });
  });
  box.onclick = guard(async (e) => {
    if ('delete' in e.target.dataset) return sure(e.target, 'Delete it?', guard(async () => { await deleteTab(e.target.closest('[data-own]').dataset.own); draw(); }));
    const by = Number(e.target.dataset.move);
    if (!by) return;
    const tabs = [...S.settings.tabs], i = tabs.indexOf(e.target.closest('[data-tab]').dataset.tab);
    [tabs[i], tabs[i + by]] = [tabs[i + by], tabs[i]];
    await change({ tabs });
  });
  draw();
}

// ---------- first-time setup ----------
export function setup() {
  const d = document.createElement('dialog');
  d.className = 'setup';
  let step = 0;
  const steps = [
    ['Make it yours', (box) => {
      box.innerHTML = `<p class="brand"><img src="logo.png" alt="" width="84" height="84">Aether <span>OS</span></p><label class="stack">What should it call you?<input id="who" maxlength="40" value="${esc(S.settings.name)}" placeholder="${esc(S.user)}"></label><p>Pick a background. You can use your own photo.</p><div class="gallery"></div>`;
      $('#who').onchange = guard(async (e) => { await set({ name: e.target.value }); drawNav(); });
      galleryWorks($('.gallery', box));
    }],
    ['Connect your AI', (box) => {
      box.innerHTML = '<p>Aether OS works with your own Claude or ChatGPT account. If Claude Code or Codex is on this computer already, it is used from the start.</p><div><p class="dim">Checking…</p></div><p class="dim">You can do this later under Customize.</p>';
      accounts(box.children[1]);
    }],
    ['Choose what it may do', (box) => {
      box.innerHTML = `<p>Claude and Codex can do some things on their own and ask you before others. You can change this later under Customize.</p><div></div>${S.mac ? '<p class="dim small">macOS asks you itself before Aether uses the microphone, your calendar or a protected folder.</p>' : ''}`;
      return permissions(box.children[1], S.settings.setup && !S.settings.permissions);
    }],
    ['Let it remember', (box) => { box.innerHTML = '<p>Claude and Codex can keep notes about what matters to you, so you do not have to explain it again in every chat. You can read, change and delete the notes under Memory.</p><div></div>'; memorySwitches(box.lastChild); }],
    ['Choose your sections', (box) => { box.innerHTML = '<p>Turn off what you do not need. You can change this later under Customize.</p><div class="two"></div>'; tabChooser($('.two', box), false); }],
    ['Add what you track', (box) => {
      box.innerHTML = `<p>All of this is optional.</p><form class="row" data-list="channels"><select name="platform" aria-label="Platform">${options(PLATFORMS)}</select><input name="handle" required maxlength="200" placeholder="@yourname" aria-label="Channel or account" style="flex:1"><button class="btn">Add</button></form>
        <form class="row" data-list="games"><select name="platform" aria-label="Game">${options(names(GAMES))}</select><input name="handle" required maxlength="500" placeholder="${GAMES.roblox.ask}" aria-label="Game link or name" style="flex:1"><button class="btn">Add</button></form><div id="added"></div>`;
      const draw = () => { $('#added').innerHTML = T ? [...T.channels.map((c) => `${c.handle} on ${PLATFORMS[c.platform]}`), ...T.games.map((g) => g.name)].map((x) => `<p class="line">✓ ${esc(x)}</p>`).join('') : ''; };
      box.onsubmit = guard(async (e) => { e.preventDefault(); const f = fields(e.target); await (e.target.dataset.list === 'games' ? newGame(f.platform, f.handle) : save('channels', { id: uid(), ...f })); e.target.handle.value = ''; draw(); });
      $('[data-list=games]', box).platform.onchange = (e) => { e.target.form.handle.placeholder = GAMES[e.target.value].ask; };
      guard(async () => { T = await api('track'); if ($('#added')) draw(); })();
    }],
    ['Let it talk to you', (box) => {
      box.innerHTML = `<p>The app can say out loud when Claude or Codex is finished or needs you.</p><label class="line"><input type="checkbox" id="talkOn" ${S.settings.voice.on ? 'checked' : ''}> Speak to me</label><div class="row"><button class="btn" data-test="finished">Hear “finished”</button><button class="btn" data-test="input">Hear “needs you”</button></div><p class="dim">Change the words, the voice and quiet hours under Customize.</p>`;
      $('#talkOn').onchange = guard((e) => set({ voice: { on: e.target.checked } }));
      box.onclick = (e) => { if (e.target.dataset.test) { hush(); speak(e.target.dataset.test); } };
    }],
  ];
  const draw = () => {
    d.innerHTML = `<div class="stack"><div class="row"><h1>${steps[step][0]}</h1><span class="dim push">${step + 1} of ${steps.length}</span></div><div id="step" class="stack"></div><div class="row"><button id="skip">Skip</button><button id="prev" class="push" ${step ? '' : 'hidden'}>Back</button><button id="next" class="btn ${step ? '' : 'push'}">${step === steps.length - 1 ? 'Start' : 'Next'}</button></div></div>`;
    $('#skip').onclick = () => d.close();
    $('#prev').onclick = () => { step--; draw(); };
    $('#next').onclick = guard(async (e) => { const b = e.currentTarget; b.disabled = true; try { await done?.(); } finally { b.disabled = false; } if (step === steps.length - 1) return d.close(); step++; draw(); });
    const done = steps[step][1]($('#step')); // what a step still has to save
  };
  d.onclose = guard(async () => { d.remove(); await set({ setup: true }); go(location.hash.slice(1)); if (!S.settings.tour) tour(); });
  document.body.append(d);
  draw();
  d.showModal();
}
