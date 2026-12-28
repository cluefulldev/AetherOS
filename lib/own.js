// Aether's own numbers, in simple shapes that a widget can show. No files and no network.
// fields: what a widget can pick. rows: there is one line for each day, game and so on.
export const OWN = {
  totals: { name: 'All my totals', fields: { followers: 'Followers', views: 'Views', playing: 'Playing now', visits: 'Game visits', income: 'Income this month', spending: 'Spending this month', profit: 'Profit this month', profitAll: 'Profit all time', open: 'To-dos left', deals: 'Open brand deals', running: 'Claude, Codex and terminals open' } },
  moneyMonths: { name: 'Money by month', rows: true, x: 'month', fields: { month: 'Month', income: 'Income', spending: 'Spending', profit: 'Profit' } },
  socialDays: { name: 'Followers and views by day', rows: true, x: 'day', fields: { day: 'Day', followers: 'Followers', views: 'Views' } },
  gameDays: { name: 'Players and visits by day', rows: true, x: 'day', fields: { day: 'Day', playing: 'Players', visits: 'Visits' } },
  usageDays: { name: 'Claude and Codex use by day', rows: true, x: 'day', fields: { day: 'Day', claude: 'Claude tokens', codex: 'Codex tokens', cost: 'Cost at normal prices' } },
  socials: { name: 'My accounts', rows: true, x: 'name', fields: { name: 'Account', platform: 'Platform', followers: 'Followers', views: 'Views', earned: 'Money made' } },
  games: { name: 'My games', rows: true, x: 'name', fields: { name: 'Game', platform: 'Platform', playing: 'Playing now', visits: 'Visits', earned: 'Money made' } },
  deals: { name: 'Brand deals', rows: true, x: 'brand', fields: { brand: 'Brand', stage: 'Stage', amount: 'Amount', contact: 'Contact' } },
  outreach: { name: 'My outreach log', rows: true, x: 'who', fields: { who: 'Who', status: 'Status', day: 'Last contact', follow: 'Follow up on', channel: 'How' } },
  projects: { name: 'My projects', rows: true, x: 'name', fields: { name: 'Project', status: 'Status', open: 'To-dos left' } },
  goals: { name: 'My goals', rows: true, x: 'name', fields: { name: 'Goal', now: 'Now', target: 'Target', part: 'Percent done' } },
  events: { name: 'My calendar, next 7 days', rows: true, x: 'title', fields: { title: 'Event', when: 'When', place: 'Place' } },
  ideas: { name: 'My ideas', rows: true, x: 'text', fields: { text: 'Idea', day: 'Day' } },
  sessions: { name: 'What is running', rows: true, x: 'name', fields: { name: 'Name', kind: 'Kind', status: 'Status' } },
};

// Adds up the last known value of every item for each day, so a day without news does not look like a drop.
export function byDay(items, keys) {
  const days = [...new Set(items.flatMap((i) => (i.history ?? []).map((h) => h.day)))].sort();
  const at = items.map(() => ({})), next = items.map(() => 0);
  return days.map((day) => {
    items.forEach((item, i) => { const h = item.history ?? []; while (next[i] < h.length && h[next[i]].day <= day) at[i] = h[next[i]++]; });
    return { day, ...Object.fromEntries(keys.map((k) => [k, at.reduce((n, x) => n + (x[k] ?? 0), 0)])) };
  });
}

// t: what the tracking pages get. usage() is asked only when it is needed, because it reads many files.
export async function ownData(name, { t, deals, log = [], sessions, usage, events, source }) {
  if (!Object.hasOwn(OWN, name)) return source(name);
  const last = (x) => x.history?.at(-1) ?? {}, earned = (id) => t.all.sources[id] ?? 0, left = (p) => p.todos.filter((x) => !x.done).length;
  return {
    totals: () => ({ ...t.values, spending: t.month.out, profitAll: t.all.profit, open: t.projects.reduce((n, p) => n + left(p), 0), deals: deals.filter((d) => ['talks', 'production'].includes(d.stage)).length, running: sessions.filter((s) => s.status !== 'Ended').length }),
    moneyMonths: () => t.months.map((m) => ({ month: m.month, income: m.in, spending: m.out, profit: m.profit })),
    socialDays: () => byDay(t.channels, ['followers', 'views']),
    gameDays: () => byDay(t.games, ['playing', 'visits']),
    usageDays: async () => (await usage()).days.map((d) => ({ day: d.day, claude: d.Claude.tokens, codex: d.Codex.tokens, cost: Math.round((d.Claude.cost + d.Codex.cost) * 100) / 100 })),
    socials: () => t.channels.map((c) => ({ name: c.handle, platform: c.platform, followers: last(c).followers ?? 0, views: last(c).views ?? 0, earned: earned(c.id) })),
    games: () => t.games.map((g) => ({ name: g.name, platform: g.platform, playing: last(g).playing ?? 0, visits: last(g).visits ?? 0, earned: earned(g.id) })),
    deals: () => deals.map(({ brand, stage, amount, contact }) => ({ brand, stage, amount, contact })),
    outreach: () => log.map(({ who, status, day, follow, channel }) => ({ who, status, day, follow, channel })),
    projects: () => t.projects.map((p) => ({ name: p.name, status: p.status, open: left(p) })),
    goals: () => t.goals.map((g) => ({ name: `${g.target.toLocaleString('en-US')} ${g.metric}`, now: t.values[g.metric], target: g.target, part: Math.min(100, Math.max(0, Math.round(t.values[g.metric] / g.target * 100))) })),
    events: () => events(),
    ideas: () => t.ideas.map(({ text, day }) => ({ text, day })).reverse(),
    sessions: () => sessions.map((s) => ({ name: s.title, kind: s.kind, status: s.status })),
  }[name]();
}
