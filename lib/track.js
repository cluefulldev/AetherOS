// Everything the person tracks: channels, games, money, projects, ideas and goals. No files and no network, except in pull().
import { PRESET } from './permissions.js';
import { localDay } from './usage.js';

export class Bad extends Error {}
export const need = (ok, message) => { if (!ok) throw new Bad(message); };
export const today = () => localDay(Date.now());
const text = (x, max = 200) => String(x ?? '').trim().slice(0, max);
const cents = (n) => Math.round(n * 100) / 100;
const back = (days) => { const d = new Date(); d.setDate(d.getDate() - days); return localDay(d); };

export const TABS = ['today', 'build', 'calendar', 'agents', 'memory', 'projects', 'socials', 'games', 'deals', 'money', 'computers', 'usage'];
export const LISTS = ['channels', 'games', 'money', 'projects', 'ideas', 'goals', 'deals'];
export const STAGES = ['talks', 'production', 'paid', 'declined'];
export const GONE = ['cole', 'constable', 'poussin']; // backgrounds the app no longer has
export const DEFAULTS = {
  setup: false, tour: false, name: '', background: 'dusk', blur: 15, tint: 66, tabs: TABS, hidden: [], names: {}, youtubeKey: '', elevenKey: '', apiBilling: false, notify: true, cards: 'terminal', permissions: null,
  ahead: { on: false, daily: false, at: '08:00', mail: false },
  voice: {
    on: true, engine: 'computer', kokoro: 'af_heart', eleven: '', voice: '', rate: 1, volume: 1, when: 'always', quiet: false, from: '22:00', to: '08:00',
    finished: { on: true, text: '{agent} is finished in {name}. You don\'t need to do anything.' },
    input: { on: true, text: '{agent} needs your input in {name}.' },
    goal: { on: true, text: 'You reached your goal: {name}!' },
    event: { on: true, text: '{name} starts in {minutes} minutes.' },
    live: { on: true, text: '{name} is live. Congratulations!' },
  },
};

// Takes only known settings with sensible values. Anything else keeps its old value.
export function cleanSettings(change, old) {
  const flag = (x, was) => typeof x === 'boolean' ? x : was;
  const between = (x, low, high, was) => Number.isFinite(x) ? Math.min(high, Math.max(low, x)) : was;
  const tabs = (list) => [...new Set(list)].filter((t) => TABS.includes(t));
  const time = (x, was) => /^([01]\d|2[0-3]):[0-5]\d$/.test(x) ? x : was;
  const v = change.voice ?? {}, w = old.voice, a = change.ahead ?? {}, b = old.ahead ?? DEFAULTS.ahead;
  const line = (k) => ({ on: flag(v[k]?.on, w[k].on), text: typeof v[k]?.text === 'string' ? text(v[k].text, 300) || DEFAULTS.voice[k].text : w[k].text });
  return {
    setup: flag(change.setup, old.setup), tour: flag(change.tour, old.tour), notify: flag(change.notify, old.notify), cards: ['terminal', 'aether'].includes(change.cards) ? change.cards : old.cards, apiBilling: flag(change.apiBilling, old.apiBilling),
    // null keeps what Claude and Codex are set to themselves.
    permissions: change.permissions === null ? null : change.permissions ? Object.fromEntries(Object.entries(old.permissions ?? PRESET).map(([k, was]) => [k, flag(change.permissions[k], was)])) : old.permissions,
    name: typeof change.name === 'string' ? text(change.name, 40) : old.name,
    background: GONE.includes(change.background) ? DEFAULTS.background : typeof change.background === 'string' && /^[\w-]{1,60}(\.jpg)?$/.test(change.background) ? change.background : old.background,
    blur: between(change.blur, 0, 60, old.blur), tint: between(change.tint, 0, 95, old.tint),
    // A tab added by an update shows up at the end.
    tabs: tabs([...(Array.isArray(change.tabs) ? change.tabs : old.tabs), ...TABS]),
    hidden: tabs(Array.isArray(change.hidden) ? change.hidden : old.hidden),
    // The person's own names for the built-in tabs. An empty one goes back to the normal name.
    names: Object.fromEntries(Object.entries({ ...old.names, ...change.names }).filter(([k, v]) => TABS.includes(k) && typeof v === 'string').map(([k, v]) => [k, text(v, 30)]).filter(([, v]) => v)),
    ahead: { on: flag(a.on, b.on), daily: flag(a.daily, b.daily), at: time(a.at, b.at), mail: flag(a.mail, b.mail) },
    youtubeKey: typeof change.youtubeKey === 'string' ? text(change.youtubeKey) : old.youtubeKey,
    elevenKey: typeof change.elevenKey === 'string' ? text(change.elevenKey) : old.elevenKey,
    voice: {
      engine: ['computer', 'kokoro', 'elevenlabs'].includes(v.engine) ? v.engine : w.engine, kokoro: /^[ab][fm]_[a-z]{2,20}$/.test(v.kokoro) ? v.kokoro : w.kokoro, eleven: typeof v.eleven === 'string' && /^\w{0,60}$/.test(v.eleven) ? v.eleven : w.eleven,
      on: flag(v.on, w.on), voice: typeof v.voice === 'string' ? text(v.voice) : w.voice, rate: between(v.rate, .5, 2, w.rate), volume: between(v.volume, 0, 1, w.volume),
      when: ['always', 'away'].includes(v.when) ? v.when : w.when, quiet: flag(v.quiet, w.quiet), from: time(v.from, w.from), to: time(v.to, w.to),
      finished: line('finished'), input: line('input'), goal: line('goal'), event: line('event'), live: line('live'),
    },
  };
}

// ---------- things to track ----------
export const PLATFORMS = ['youtube', 'instagram', 'tiktok', 'x', 'twitch', 'other'];
const isDay = (d) => /^\d{4}-\d\d-\d\d$/.test(d) && !Number.isNaN(Date.parse(d)) && new Date(d).toISOString().startsWith(d);
const count = (x, was) => {
  if (x === undefined || x === null || x === '') return was ?? 0;
  need(Number(x) >= 0 && Number(x) < 1e15, 'Numbers must be zero or more.');
  return Math.round(Number(x));
};
const link = (x) => {
  const s = text(x, 500);
  if (!s) return '';
  const full = /^https?:\/\//i.test(s) ? s : `https://${s}`;
  need(URL.canParse(full), 'That web address does not look right.');
  return full;
};
// One row per day, so a chart stays small however often the numbers change.
export function record(item, now, day = today()) {
  const rest = (item.history ?? []).filter((h) => h.day !== day);
  return { ...item, history: [...rest, { day, ...now }].slice(-3650) };
}
const last = (item) => item.history?.at(-1) ?? {};

export function robloxPlace(x) {
  const id = text(x, 500).match(/^\d+$|roblox\.com\/(?:[a-z-]+\/)?games\/(\d+)/i);
  need(id, 'Paste the link of the game\'s Roblox page. It looks like roblox.com/games/920587237.');
  return id[1] ?? id[0];
}
// The part of a link that names the creation, for the games that publish numbers.
const PLACES = {
  roblox: robloxPlace,
  fortnite: (x) => { const id = text(x, 500).match(/\b\d{4}-\d{4}-\d{4}\b/); need(id, 'Type the island code. It looks like 1234-5678-9012.'); return id[0]; },
  vrchat: (x) => { const id = text(x, 500).match(/wrld_[0-9a-f-]{36}/i); need(id, 'Paste the link of the world. It has a part that starts with wrld_.'); return id[0].toLowerCase(); },
  gmod: (x) => { const id = text(x, 500).match(/^\d+$|steamcommunity\.com\/\S*[?&]id=(\d+)/i); need(id, 'Paste the link of the Steam Workshop page. It ends in ?id= and a number.'); return id[1] ?? id[0]; },
};
export const GAMES = { roblox: 'Roblox', fortnite: 'Fortnite', vrchat: 'VRChat', gmod: 'Garry\'s Mod', sandbox: 'The Sandbox', hytale: 'Hytale', other: 'Other' };
const LIVE = { roblox: ['playing', 'visits'], fortnite: ['playing', 'visits'], vrchat: ['visits'], gmod: ['visits'] }; // the rest is typed in
export function youtubeFilter(x) {
  const s = text(x), id = s.match(/(?:channel\/|^)(UC[\w-]{22})/), handle = s.match(/^@?([\w.·-]+)$|youtube\.com\/@([^/?#]+)/i);
  return id ? ['id', id[1]] : handle ? ['forHandle', `@${decodeURIComponent(handle[1] ?? handle[2])}`] : null;
}

const SHAPES = {
  channels: (x, old) => {
    need(PLATFORMS.includes(x.platform), 'Unknown platform.');
    need(text(x.handle), 'Type the name of the channel or account.');
    need(x.platform !== 'youtube' || youtubeFilter(x.handle), 'Type the YouTube handle, such as @mychannel.');
    const item = { platform: x.platform, handle: text(x.handle), history: old?.history };
    return x.views === undefined && x.followers === undefined && old ? item : record(item, { views: count(x.views, last(item).views), followers: count(x.followers, last(item).followers) });
  },
  games: (x, old) => {
    const platform = Object.hasOwn(GAMES, x.platform) ? x.platform : 'other', live = LIVE[platform] ?? [];
    need(live.length || text(x.name), 'Type the name of the game.');
    const place = live.length ? PLACES[platform](x.place) : '';
    const same = old?.place === place && old.platform === platform;
    const item = {
      platform, place, name: text(x.name) || (same && old.name) || `${GAMES[platform]} game`,
      ...(same && { universe: old.universe, plays: old.plays, next: old.next }),
      status: ['no', 'ready', 'yes'].includes(x.status) ? x.status : 'no', history: same ? old.history : undefined,
    };
    const typed = (k) => live.includes(k) ? last(item)[k] ?? 0 : count(x[k], last(item)[k]);
    const changed = ['playing', 'visits'].some((k) => !live.includes(k) && x[k] !== undefined) || (!old && !live.length);
    return changed ? record(item, { ...last(item), playing: typed('playing'), visits: typed('visits') }) : item;
  },
  money: (x) => {
    need(Number(x.amount) > 0 && Number(x.amount) < 1e12, 'The amount must be more than zero.');
    need(isDay(x.day), 'Choose a date.');
    need(!x.until || isDay(x.until), 'Choose a date.');
    return { day: x.day, kind: x.kind === 'out' ? 'out' : 'in', amount: cents(Number(x.amount)), note: text(x.note), source: text(x.source, 60), monthly: x.monthly === true, ...(x.monthly === true && x.until && { until: x.until }) };
  },
  // Only what is sent changes, so two saves at once do not undo each other.
  projects: (change, old) => {
    const x = { ...old, ...change }, status = ['idea', 'building', 'live', 'paused'].includes(x.status) ? x.status : 'building';
    need(text(x.name), 'Type the name of the project.');
    const date = (d) => { need(!d || isDay(d), 'Choose a date.'); return d || ''; };
    return {
      name: text(x.name), folder: text(x.folder, 1000), url: link(x.url), status,
      icon: text(x.icon, 16), color: /^#[0-9a-f]{6}$/i.test(x.color) ? x.color : '', cover: /^[\w-]{1,60}(\.jpg)?$/.test(x.cover) ? x.cover : '',
      notes: String(x.notes ?? '').slice(0, 20_000),
      links: (Array.isArray(x.links) ? x.links : []).slice(0, 50).map((l) => ({ name: text(l?.name), url: link(l?.url) })).filter((l) => l.url),
      linked: [...new Set(Array.isArray(x.linked) ? x.linked.map((i) => text(i, 60)) : [])].slice(0, 50), // games and accounts it shows the numbers of
      // A project from before there were dates has none until the person sets one.
      start: date(x.start ?? (old ? '' : today())), due: date(x.due),
      launched: ['live', 'paused'].includes(status) ? date(x.launched || (status === 'live' && old && old.status !== 'live' ? today() : '')) : '',
      todos: (Array.isArray(x.todos) ? x.todos : []).slice(0, 500).map((t) => ({ text: text(t?.text, 500), done: t?.done === true })).filter((t) => t.text),
    };
  },
  ideas: (x, old) => {
    need(text(x.text, 5000), 'Type your idea first.');
    return { text: text(x.text, 5000), day: old?.day ?? today() };
  },
  // Only what changed has to arrive, so two windows can change the same deal.
  deals: (x, old) => {
    x = { ...old, ...x };
    const amount = Number(x.amount);
    need(text(x.brand), 'Every deal needs a brand.');
    need(Number.isFinite(amount) && amount >= 0, 'The amount must be zero or more.');
    need(STAGES.includes(x.stage), 'Unknown stage.');
    const paidOn = x.stage !== 'paid' ? undefined : old?.stage === 'paid' ? old.paidOn : today();
    return { brand: text(x.brand), contact: text(x.contact), channel: text(x.channel), amount, stage: x.stage, ...(paidOn && { paidOn }), ...(isDay(x.due) && { due: x.due }) };
  },
  goals: (x, old) => {
    need(METRICS[x.metric], 'Choose what to count.');
    need(Number(x.target) > 0 && Number(x.target) < 1e15, 'The target must be more than zero.');
    return { metric: x.metric, target: Number(x.target), ...(old?.metric === x.metric && old.target === Number(x.target) && { reached: old.reached }) };
  },
};
export function cleanItem(list, x, old) {
  need(LISTS.includes(list) && x && /^[\w-]{1,60}$/.test(x.id), 'Bad request.');
  return { id: x.id, ...SHAPES[list](x, old) };
}

// ---------- money ----------
// Every day an entry counts on. A monthly one repeats on its day, or on the last day of a shorter month.
export function daysOf(e, from, to) {
  if (!e.monthly) return e.day >= from && e.day <= to ? [e.day] : [];
  const out = [], [y, m, d] = e.day.split('-').map(Number), end = e.until && e.until < to ? e.until : to;
  for (let i = 0; ; i++) {
    const length = new Date(y, m + i, 0).getDate();
    const day = localDay(new Date(y, m - 1 + i, Math.min(d, length)));
    if (day > end) return out;
    if (day >= from) out.push(day);
  }
}
export function moneyBetween(data, from, to) {
  const sum = { in: 0, out: 0, sources: {} };
  const add = (kind, amount, source) => { sum[kind] += amount; if (kind === 'in') sum.sources[source] = cents((sum.sources[source] ?? 0) + amount); };
  for (const e of data.money) for (const _ of daysOf(e, from, to)) add(e.kind, e.amount, e.source);
  // Deals paid before the app noted dates count only in the all-time total.
  for (const d of data.deals) if (d.stage === 'paid' && (d.paidOn ?? '0000') >= from && (d.paidOn ?? '0000') <= to) add('in', d.amount, 'deals');
  return { in: cents(sum.in), out: cents(sum.out), profit: cents(sum.in - sum.out), sources: sum.sources };
}

// ---------- totals and goals ----------
const sum = (items, k) => items.reduce((n, i) => n + (last(i)[k] ?? 0), 0);
const METRICS = {
  followers: (d) => sum(d.channels, 'followers'), views: (d) => sum(d.channels, 'views'),
  playing: (d) => sum(d.games, 'playing'), visits: (d) => sum(d.games, 'visits'),
  income: (d, m) => m.in, profit: (d, m) => m.profit,
};
const change = (item, k) => {
  const h = item.history ?? [], start = h.findLast((x) => x.day <= back(7)) ?? h[0];
  return start ? h.at(-1)[k] - start[k] : 0;
};
// ai: day -> dollars, only when the person pays for Claude and Codex by use
export function overview(data, ai = {}) {
  const now = today(), first = new Date();
  first.setDate(1);
  const range = (from, to) => {
    const m = moneyBetween(data, from, to), cost = cents(Object.entries(ai).reduce((n, [d, c]) => d >= from && d <= to ? n + c : n, 0));
    return { ...m, ai: cost, out: cents(m.out + cost), profit: cents(m.profit - cost) };
  };
  const months = Array.from({ length: 6 }, (_, i) => {
    const start = localDay(new Date(first.getFullYear(), first.getMonth() - 5 + i, 1)), end = localDay(new Date(first.getFullYear(), first.getMonth() - 4 + i, 0));
    return { month: start.slice(0, 7), ...range(start, end < now ? end : now) };
  });
  const month = months.at(-1), values = Object.fromEntries(Object.entries(METRICS).map(([k, f]) => [k, f(data, month)]));
  return {
    month, months, all: range('0000', now), values,
    week: { followers: data.channels.reduce((n, c) => n + change(c, 'followers'), 0), views: data.channels.reduce((n, c) => n + change(c, 'views'), 0), visits: data.games.reduce((n, g) => n + change(g, 'visits'), 0) },
    changes: Object.fromEntries([...data.channels.map((c) => [c.id, change(c, 'views')]), ...data.games.map((g) => [g.id, change(g, 'visits')])]),
  };
}
// Marks goals that were just reached and returns them. A monthly goal can be reached again next month.
export function reachedGoals(data, values) {
  return data.goals.filter((g) => {
    const monthly = ['income', 'profit'].includes(g.metric);
    if (g.reached && monthly && g.reached.slice(0, 7) !== today().slice(0, 7)) delete g.reached;
    if (g.reached || values[g.metric] < g.target) return false;
    g.reached = today();
    return true;
  });
}

// ---------- numbers from games and YouTube ----------
async function get(url, who, options) {
  let r;
  try { r = await fetch(url, { signal: AbortSignal.timeout(10_000), headers: { 'user-agent': 'AetherOS/2.5.0' }, ...options }); } catch { throw new Error(`${who} did not answer. Check the internet connection.`); }
  const x = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`${who} answered: ${text(x.error?.message ?? x.errors?.[0]?.message ?? x.errorMessage ?? `error ${r.status}`, 160)}`);
  return x;
}
export async function robloxNumbers(game) {
  const universe = game.universe ?? (await get(`https://apis.roblox.com/universes/v1/places/${game.place}/universe`, 'Roblox')).universeId;
  if (!universe) throw new Error('Roblox does not know that game.');
  const [g] = (await get(`https://games.roblox.com/v1/games?universeIds=${universe}`, 'Roblox')).data ?? [];
  if (!g) throw new Error('Roblox does not show numbers for that game. It may be private.');
  return { universe, name: g.name, playing: g.playing, visits: g.visits };
}
const number = (x, who) => { if (!Number.isFinite(x)) throw new Error(`${who} did not send the number that was expected.`); return x; };
async function fortniteNumbers(game) {
  const island = `https://api.fortnite.com/ecosystem/v1/islands/${game.place}`, who = 'Fortnite';
  const [about, players, days] = await Promise.all([get(island, who), get(`${island}/metrics/minute/peak-ccu`, who), get(`${island}/metrics/day/plays`, who)]);
  return { name: text(about.title), ...fortniteSums(game, players.intervals, days.intervals) };
}
// Fortnite leaves out a number below 5 players, and shows plays for the last 7 days only, so the app adds up the days it has seen.
export function fortniteSums(game, players, days, now = Date.now()) {
  if (!Array.isArray(players) || !Array.isArray(days)) throw new Error('Fortnite did not send the numbers that were expected.');
  const recent = players.filter((x) => Number.isFinite(x.value) && now - Date.parse(x.timestamp) < 3_600_000).sort((a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp)).at(-1);
  const plays = { ...game.plays, ...Object.fromEntries(days.filter((x) => Number.isFinite(x.value)).map((x) => [String(x.timestamp).slice(0, 10), x.value])) };
  return { plays, playing: recent?.value ?? 0, visits: Object.values(plays).reduce((a, b) => a + b, 0) };
}
// Without a login VRChat always answers 0 for the players, and its rules forbid apps to ask for one.
async function vrchatNumbers(game) {
  const w = await get(`https://api.vrchat.cloud/api/1/worlds/${game.place}`, 'VRChat');
  return { name: text(w.name), visits: number(w.visits, 'VRChat') };
}
async function gmodNumbers(game) {
  const body = new URLSearchParams({ itemcount: 1, 'publishedfileids[0]': game.place });
  const [f] = (await get('https://api.steampowered.com/ISteamRemoteStorage/GetPublishedFileDetails/v1/', 'Steam', { method: 'POST', body })).response?.publishedfiledetails ?? [];
  if (f?.result !== 1) throw new Error('Steam does not show that Workshop page. It may be private.');
  return { name: text(f.title), visits: number(f.subscriptions, 'Steam') };
}
const NUMBERS = { roblox: robloxNumbers, fortnite: fortniteNumbers, vrchat: vrchatNumbers, gmod: gmodNumbers };
export async function youtubeNumbers(channel, key) {
  const [k, v] = youtubeFilter(channel.handle);
  const [c] = (await get(`https://youtube.googleapis.com/youtube/v3/channels?part=statistics&${k}=${encodeURIComponent(v)}&key=${encodeURIComponent(key)}`, 'YouTube')).items ?? [];
  if (!c) throw new Error('YouTube does not know that handle.');
  return { views: Number(c.statistics.viewCount ?? 0), followers: Number(c.statistics.subscriberCount ?? 0) };
}

// Fetches every automatic number. problems: item id -> what went wrong
export async function pull(data, key, problems) {
  const jobs = [
    ...data.games.filter((g) => NUMBERS[g.platform] && !(g.next > Date.now())).map((g) => ['games', g, () => NUMBERS[g.platform](g)]),
    ...(key ? data.channels.filter((c) => c.platform === 'youtube').map((c) => ['channels', c, () => youtubeNumbers(c, key)]) : []),
  ];
  await Promise.all(jobs.map(async ([list, item, numbers]) => {
    // VRChat asks apps to call rarely and not on a fixed beat.
    if (item.platform === 'vrchat') item.next = Date.now() + (60 + Math.random() * 30) * 60_000;
    try {
      const { universe, name, plays, ...now } = await numbers();
      const i = data[list].findIndex((x) => x.id === item.id); // it may have been changed or removed meanwhile
      if (i < 0 || data[list][i].place !== item.place || data[list][i].handle !== item.handle) return;
      const before = data[list][i], peak = Math.max(now.playing ?? 0, before.history?.findLast((h) => h.day === today())?.peak ?? 0);
      data[list][i] = record({ ...before, ...(name && { name }), ...(universe && { universe }), ...(plays && { plays }) }, list !== 'games' ? now : now.playing === undefined ? { playing: last(before).playing ?? 0, ...now } : { ...now, peak });
      problems.delete(item.id);
    } catch (e) { problems.set(item.id, e.message); }
  }));
}

// ---------- what Claude and Codex say when they stop ----------
// A last line that ends in a question means the person has to answer.
export const asks = (message) => /\?$/.test((message ?? '').trim().split('\n').at(-1).replace(/[\s*_`)"'”’]+$/, ''));
const WAITING = ['permission_prompt', 'elicitation_dialog', 'elicitation_url_dialog', 'agent_needs_input'];
// Claude Code calls this app through its hooks. Returns 'working', 'finished', 'input' or null.
export function claudeEvent(j) {
  if (j.hook_event_name === 'UserPromptSubmit') return 'working';
  if (j.hook_event_name === 'Notification') return WAITING.includes(j.notification_type) ? 'input' : null;
  if (j.hook_event_name !== 'Stop' || j.background_tasks?.length) return null;
  return asks(j.last_assistant_message) ? 'input' : 'finished';
}
// Codex writes its notifications into the terminal as "ESC ] 9 ; message BEL". They can be split across chunks.
export function codexEvents(rest, chunk) {
  const all = rest + chunk, events = [];
  let end = 0;
  for (const m of all.matchAll(/\x1b\]9;([^\x07\x1b]*)(?:\x07|\x1b\\)/g)) {
    end = m.index + m[0].length;
    if (!/^4;/.test(m[1])) events.push(/^(Approval requested|Codex wants to edit|Plan mode prompt:|Question:)/.test(m[1]) || asks(m[1]) ? 'input' : 'finished');
  }
  const open = all.indexOf('\x1b]9;', end);
  return { events, rest: open >= 0 ? all.slice(open, open + 2000) : all.slice(end).slice(-3).match(/\x1b(\](9)?)?$/)?.[0] ?? '' };
}
