// Token usage and cost, read from the logs Claude Code and Codex already keep on disk.
import fs from 'node:fs';
import path from 'node:path';

const FAST = 2; // Fast mode costs twice the standard rate on every Claude model that has it.
const US_ONLY = 1.1;
const WEB_SEARCH = 0.01;

export const modelId = (m) => m.replace(/\[.*\]$/, '').replace(/-\d{8}$/, '');

export const localDay = (t) => {
  const d = new Date(t);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

// Returns null when the model has no price, so callers can say so rather than show $0.
export function cost(r, prices) {
  let p = prices[r.model];
  if (!p) return null;
  const prompt = r.input + r.write5m + r.write1h + r.read;
  if (p.over100k && prompt > 100_000) p = p.over100k;
  const tokens = r.input * p.input + r.read * (p.cacheRead ?? p.input) + r.output * p.output
    + r.write5m * (p.cacheWrite5m ?? p.input) + r.write1h * (p.cacheWrite1h ?? p.input);
  return (tokens / 1e6) * (r.fast ? FAST : 1) * (r.us ? US_ONLY : 1) + r.searches * WEB_SEARCH;
}

export function claudeRecord(o) {
  const m = o.message, u = m?.usage;
  if (o.type !== 'assistant' || !u || !m.model || m.model.startsWith('<')) return null;
  const written = u.cache_creation_input_tokens ?? 0;
  const write1h = u.cache_creation?.ephemeral_1h_input_tokens ?? 0;
  return {
    key: `${m.id}:${o.requestId ?? ''}`, tool: 'Claude', model: modelId(m.model), t: Date.parse(o.timestamp),
    cwd: o.cwd ?? 'Unknown', input: u.input_tokens ?? 0, read: u.cache_read_input_tokens ?? 0,
    write1h, write5m: Math.max(0, written - write1h), output: u.output_tokens ?? 0,
    searches: u.server_tool_use?.web_search_requests ?? 0, fast: u.speed === 'fast', us: u.inference_geo === 'us',
  };
}

// The newest plan limits that any Codex log has.
export const codexLimits = { t: 0, limits: null };
// Codex logs a running total and repeats it, so usage is the change between totals.
export function codexReader(file) {
  let model = 'codex (unknown model)', cwd = 'Unknown', last = null, n = 0;
  return (o) => {
    const p = o.payload;
    if (o.type === 'session_meta' || o.type === 'turn_context') {
      model = p?.model ?? model;
      cwd = p?.cwd ?? cwd;
    }
    const t = Date.parse(o.timestamp);
    if (p?.type === 'token_count' && p.rate_limits && t > codexLimits.t) Object.assign(codexLimits, { t, limits: p.rate_limits });
    const total = p?.type === 'token_count' && p.info?.total_token_usage;
    if (!total) return null;
    const now = [total.input_tokens, total.cached_input_tokens, total.output_tokens].map((x) => x ?? 0);
    const restarted = !last || now.some((x, i) => x < last[i]);
    const [input, read, output] = restarted ? now : now.map((x, i) => x - last[i]);
    last = now;
    if (!input && !output) return null;
    return {
      key: `${file}:${n++}`, tool: 'Codex', model, t: Date.parse(o.timestamp), cwd, input: Math.max(0, input - read),
      read, write5m: 0, write1h: 0, output, searches: 0, fast: false, us: false,
    };
  };
}

const cache = new Map();

// Logs only grow, so each check reads just the bytes added since the last one.
async function readLog(file, tool) {
  const { mtimeMs, size } = await fs.promises.stat(file);
  let log = cache.get(file);
  if (log?.mtimeMs === mtimeMs && log.size === size) return log.records;
  if (!log || size < log.offset) log = { offset: 0, records: new Map(), read: tool === 'Codex' ? codexReader(file) : claudeRecord };
  const wanted = (tool === 'Codex' ? ['"token_count"', '"turn_context"', '"session_meta"'] : ['"usage"']).map((x) => Buffer.from(x));
  let rest = Buffer.alloc(0);
  if (size > log.offset) {
    for await (const part of fs.createReadStream(file, { start: log.offset, highWaterMark: 1 << 20 })) {
      const data = rest.length ? Buffer.concat([rest, part]) : part;
      let from = 0;
      for (let end; (end = data.indexOf(10, from)) >= 0; from = end + 1) {
        const line = data.subarray(from, end);
        log.offset += end + 1 - from;
        if (!wanted.some((w) => line.includes(w))) continue;
        let r;
        try { r = log.read(JSON.parse(line.toString())); } catch { continue; } // skip a damaged line
        if (r && !Number.isNaN(r.t)) keepLargest(log.records, r);
      }
      rest = data.subarray(from); // a half written last line waits for the next check
    }
  }
  cache.set(file, Object.assign(log, { mtimeMs, size }));
  return log.records;
}

// One reply is logged several times (once per block, and again when a chat is resumed).
function keepLargest(map, r) {
  const old = map.get(r.key);
  if (!old || r.output > old.output) map.set(r.key, r);
}

const GONE = ['ENOENT', 'EACCES', 'EPERM', 'ENOTDIR', 'ELOOP']; // removed a moment ago, not readable for this account, or not a folder
// Folder by folder, so one that cannot be read does not hide the others.
export async function logs(dir) {
  try {
    const found = await fs.promises.readdir(dir, { withFileTypes: true });
    return (await Promise.all(found.map((f) => f.name.endsWith('.jsonl') ? path.join(dir, f.name) : f.isDirectory() || f.isSymbolicLink() ? logs(path.join(dir, f.name)) : []))).flat();
  } catch (e) {
    if (GONE.includes(e.code)) return [];
    throw e;
  }
}

// Only one check at a time, because two would add the same new lines twice.
let running = null;
export const records = (home) => running ??= scan(home).finally(() => { running = null; });

async function scan(home) {
  const claude = process.env.CLAUDE_CONFIG_DIR ?? path.join(home, '.claude');
  const codex = process.env.CODEX_HOME ?? path.join(home, '.codex');
  const files = [
    ...(await logs(path.join(claude, 'projects'))).map((f) => [f, 'Claude']),
    ...(await logs(path.join(codex, 'sessions'))).map((f) => [f, 'Codex']),
    ...(await logs(path.join(codex, 'archived_sessions'))).map((f) => [f, 'Codex']),
  ];
  const all = new Map();
  for (const [f, tool] of files) {
    try { for (const r of (await readLog(f, tool)).values()) keepLargest(all, r); } catch (e) { if (!GONE.includes(e.code)) throw e; }
  }
  return [...all.values()];
}

// Claude Code deletes its logs after a while, so the cost of each day is kept: the most it has ever been.
// Says whether anything changed, and which models have no price.
// shortcut: a price that is corrected downwards does not lower the days it already counted, remove "aiDays" from data.json for that
export function keepCosts(kept, all, prices, now = Date.now()) {
  const oldest = all.reduce((m, r) => Math.min(m, r.t), now), { days, unpriced } = summarise(all, prices, Math.min(3650, Math.ceil((now - oldest) / 86_400_000) + 1), now);
  let changed = false;
  for (const d of days) { const c = d.Claude.cost + d.Codex.cost; if (c > (kept[d.day] ?? 0)) { kept[d.day] = c; changed = true; } }
  return { changed, unpriced };
}

export function summarise(all, prices, days, now = Date.now()) {
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  start.setDate(start.getDate() - days + 1);
  const daily = new Map();
  for (let i = 0; i < days; i++) {
    const d = new Date(start);
    d.setDate(d.getDate() + i);
    daily.set(localDay(d), { Claude: { cost: 0, tokens: 0 }, Codex: { cost: 0, tokens: 0 } });
  }
  const totals = { cost: 0, tokens: 0, input: 0, read: 0, written: 0, output: 0, cacheSaving: 0 };
  const tools = { Claude: { cost: 0, tokens: 0 }, Codex: { cost: 0, tokens: 0 } };
  const models = {}, places = {}, unpriced = new Set();
  for (const r of all) {
    const day = daily.get(localDay(r.t));
    if (!day) continue;
    const c = cost(r, prices);
    const tokens = r.input + r.read + r.write5m + r.write1h + r.output;
    if (c === null) unpriced.add(r.model);
    else totals.cacheSaving += cost({ ...r, input: r.input + r.read + r.write5m + r.write1h, read: 0, write5m: 0, write1h: 0 }, prices) - c;
    models[r.model] ??= { name: r.model, tool: r.tool, cost: c === null ? null : 0, tokens: 0 };
    places[r.cwd] ??= { name: r.cwd, cost: 0, tokens: 0 };
    for (const x of [totals, tools[r.tool], models[r.model], places[r.cwd], day[r.tool]]) {
      x.tokens += tokens;
      if (c !== null) x.cost += c;
    }
    totals.input += r.input;
    totals.read += r.read;
    totals.written += r.write5m + r.write1h;
    totals.output += r.output;
  }
  const rank = (o) => Object.values(o).sort((a, b) => (b.cost ?? 0) - (a.cost ?? 0) || b.tokens - a.tokens);
  return {
    days: [...daily].map(([day, v]) => ({ day, ...v })), totals, tools, models: rank(models), workspaces: rank(places),
    unpriced: [...unpriced], oldest: all.length ? all.reduce((m, r) => Math.min(m, r.t), Infinity) : null,
  };
}
