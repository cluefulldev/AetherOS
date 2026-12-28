import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomBytes, randomUUID } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { execFile, spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { promisify } from 'node:util';
import { WebSocketServer } from 'ws';
import { ahead } from './lib/ahead.js';
import { find } from './lib/find.js';
import { askOnce, endQuestions, startChat } from './lib/chat.js';
import { memory } from './lib/memory.js';
import { myTabs } from './lib/mytabs.js';
import { skills } from './lib/skills.js';
import { dictation } from './lib/dictate.js';
import { ASK, LOOK, aiArgs, cleanLook, readLook } from './lib/looks.js';
import { PRESET, claudeRules, codexRules, goesAhead } from './lib/permissions.js';
import { signIn } from './lib/signin.js';
import { sources } from './lib/sources.js';
import { calendar } from './lib/calendar.js';
import { pastChats } from './lib/chats.js';
import { voices } from './lib/voices.js';
import { askClaude, codexWindows } from './lib/limits.js';
import { codexLimits, keepCosts, records, summarise } from './lib/usage.js';
import { OWN, ownData } from './lib/own.js';
import { Bad, DEFAULTS, LISTS, claudeEvent, cleanItem, cleanSettings, codexEvents, need, overview, pull, reachedGoals, today } from './lib/track.js';

const run = promisify(execFile);
const require = createRequire(import.meta.url);
const ROOT = import.meta.dirname;
const HOME = os.homedir();
const PORT = Number(process.env.PORT ?? 4747);
const DATA = process.env.PERSONAL_OS_DATA ?? path.join(HOME, '.personal-os');
const MAC = process.platform === 'darwin';
const WINDOWS = process.platform === 'win32';

// node-pty 1.1 ships this helper without its execute bit, and every terminal fails on a Mac until it is set.
if (MAC) {
  const helper = path.join(path.dirname(require.resolve('node-pty/package.json')), `prebuilds/darwin-${process.arch}/spawn-helper`);
  if (fs.existsSync(helper) && !(fs.statSync(helper).mode & 0o100)) fs.chmodSync(helper, 0o755);
}
const pty = require('node-pty');

// ---------- saved data ----------
fs.mkdirSync(DATA, { recursive: true, mode: 0o700 });
const dataFile = path.join(DATA, 'data.json');
// A damaged file stops the app here rather than being replaced by an empty one.
const data = { workspaces: [], ...Object.fromEntries(LISTS.map((l) => [l, []])), ...(fs.existsSync(dataFile) ? JSON.parse(fs.readFileSync(dataFile, 'utf8')) : {}) };
data.settings = cleanSettings(data.settings ?? {}, DEFAULTS);
const PICTURES = path.join(DATA, 'backgrounds'); // the person's own photos
fs.mkdirSync(PICTURES, { recursive: true });
const ATTACHED = path.join(DATA, 'attached');
fs.mkdirSync(ATTACHED, { recursive: true, mode: 0o700 });
for (const d of fs.readdirSync(ATTACHED)) if (Date.now() - fs.statSync(path.join(ATTACHED, d)).mtimeMs > 30 * 86_400_000) fs.rmSync(path.join(ATTACHED, d), { recursive: true, force: true });
function save() {
  fs.writeFileSync(`${dataFile}.tmp`, JSON.stringify(data, null, 2), { mode: 0o600 });
  fs.renameSync(`${dataFile}.tmp`, dataFile);
}
// A workspace is { id, name, folder }. In early copies it was only the path of a folder.
if (data.workspaces.some((w) => typeof w === 'string')) {
  data.workspaces = data.workspaces.map((w) => typeof w === 'string' ? { id: randomUUID(), name: path.basename(w) || w, folder: w } : w);
  save();
}

// ---------- helpers ----------
const isDir = (p) => { try { return fs.statSync(p).isDirectory(); } catch { return false; } };
const { CLAUDECODE, ...env } = process.env;
const PATH_KEY = Object.keys(env).find((k) => k.toUpperCase() === 'PATH') ?? 'PATH'; // Windows calls it "Path"
const BIN = [...(env[PATH_KEY] ?? '').split(path.delimiter), path.join(HOME, '.local/bin'), ...(WINDOWS
  ? [path.join(env.APPDATA ?? '', 'npm'), path.join(env.LOCALAPPDATA ?? '', 'Programs/OpenAI/Codex/bin'), path.join(env.ProgramFiles ?? '', 'Tailscale')]
  : [`${HOME}/.claude/local`, '/opt/homebrew/bin', '/usr/local/bin'])];
const locate = (cmd) => find(cmd, BIN);
const toolEnv = { ...env, [PATH_KEY]: BIN.join(path.delimiter) };

// ---------- skills ----------
const know = skills({
  data: DATA, root: ROOT, home: HOME, claude: process.env.CLAUDE_CONFIG_DIR ?? path.join(HOME, '.claude'), codex: process.env.CODEX_HOME ?? path.join(HOME, '.codex'),
  state: data.skills ??= {}, save,
});
// ---------- memory ----------
const recall = memory({
  data: DATA, home: HOME, state: data.memory ??= {}, save, installed: () => !!locate('graphify'),
  obsidian: path.join(MAC ? path.join(HOME, 'Library/Application Support') : WINDOWS ? env.APPDATA ?? HOME : env.XDG_CONFIG_HOME ?? path.join(HOME, '.config'), 'obsidian/obsidian.json'),
  // Without the person's keys, so it has no way to ask an AI service.
  graphify: (args, more) => { const [bin, ...first] = locate('graphify'); return run(bin, [...first, ...args], { cwd: DATA, timeout: 120_000, windowsHide: true, env: { ...Object.fromEntries(Object.entries(toolEnv).filter(([k]) => !/KEY|TOKEN|SECRET/i.test(k))), ...more } }); },
});
// The options that let Claude or Codex know the notes and change them.
function withMemory(kind, args) {
  const m = recall.brief();
  return m ? [...aiArgs(kind, { personality: m.text }, args), '--add-dir', m.dir] : args;
}
const memoryRoutes = {
  ...recall.routes,
  // Obsidian opens a folder only after the person has added it there as a vault. Until then this shows the folder.
  'POST /api/memory/open': () => {
    need(MAC || WINDOWS, 'This works on a Mac and on Windows.');
    const dir = recall.folder();
    spawn(MAC ? '/usr/bin/open' : 'explorer.exe', [recall.known() ? `obsidian://open?path=${encodeURIComponent(dir)}` : dir], { detached: true, stdio: 'ignore' }).on('error', () => {}).unref();
    return {};
  },
};

// How Claude or Codex starts with a skill, also one that is not in their own folder. A long one is read from its file, because Windows limits how long a command can be.
function withSkill(s, kind, prompt) {
  const file = `Follow the instructions in the file ${s.file}. Read it first.`;
  if (kind === 'codex') return { args: [], prompt: `${file}${prompt ? `\n\n${prompt}` : ''}` };
  if (s.place === 'claude-agents') return { args: ['--agent', s.name], prompt };
  return { args: ['--append-system-prompt', s.body.length > 6000 ? file : `${s.body}\n\nThe files of this skill are in ${path.dirname(s.file)}.`], prompt };
}

// A skill called with / in an Aether tab goes along with that one message, so it works in Claude and Codex, wherever the skill is kept.
function sayTo(s, { say, skill }) {
  const k = skill && know.brief().some((x) => x.id === skill) ? know.one(skill) : null, rest = say.replace(/^\/\S+\s*/, '');
  s.chat.say(say, k ? `Use the skill “${k.title}” for this${rest ? `: ${rest}` : '.'}\n\n<skill>\n${k.body}\n</skill>\nThe files of this skill are in ${path.dirname(k.file)}.` : say);
}
// Files of a tab's folder, for @. Hidden folders and installed packages are left out.
const walks = new Map();
async function filesIn(dir) {
  const was = walks.get(dir);
  if (was && Date.now() - was.at < 15_000) return was.list;
  const list = [], next = [''];
  // shortcut: the first 6,000 files, nearest folders first, enough until someone works in a bigger one
  for (let n = 0; next.length && list.length < 6000 && n < 1500; n++) {
    const at = next.shift();
    for (const e of await fs.promises.readdir(path.join(dir, at), { withFileTypes: true }).catch(() => [])) {
      if (e.name.startsWith('.') || ['node_modules', 'Library', 'AppData', '__pycache__'].includes(e.name)) continue;
      const file = at ? `${at}/${e.name}` : e.name;
      if (e.isDirectory()) next.push(file); else if (e.isFile()) list.push(file);
    }
  }
  walks.clear();
  walks.set(dir, { at: Date.now(), list });
  return list;
}
let codexModels = null;

// ---------- alerts ----------
// 'alert' carries { type: 'finished' | 'input' | 'goal' | 'live', session, agent, name }. The page speaks it and the Mac app shows it.
export const events = new EventEmitter();
const recent = [];
function announce(alert) {
  alert.notify = data.settings.notify;
  recent.unshift({ at: Date.now(), ...alert });
  recent.length = Math.min(recent.length, 30);
  events.emit('alert', alert);
}
function turn(s, type) {
  if (!type || s.exit !== null) return;
  if (['working', 'stopped'].includes(type)) { s.alert = null; return; }
  if (s.alert === type) return;
  s.alert = type;
  announce({ type, session: s.id, agent: s.kind === 'claude' ? 'Claude' : 'Codex', name: s.title === path.basename(HOME) ? 'your home folder' : s.title });
}

// ---------- terminals ----------
const sessions = new Map();
const KEEP = 200_000;

async function tailscale() {
  const bin = locate('tailscale')?.[0] ?? (MAC && fs.existsSync('/Applications/Tailscale.app') ? '/Applications/Tailscale.app/Contents/MacOS/Tailscale' : null);
  if (!bin) return { installed: false, peers: [] };
  try {
    const s = JSON.parse((await run(bin, ['status', '--json'], { timeout: 5000, maxBuffer: 1e7 })).stdout);
    return {
      installed: true, state: s.BackendState,
      peers: Object.values(s.Peer ?? {}).map((p) => ({
        name: p.HostName, address: (p.DNSName ?? '').replace(/\.$/, ''), os: p.OS, online: !!p.Online, lastSeen: p.LastSeen,
      })).sort((a, b) => b.online - a.online || a.name.localeCompare(b.name)),
    };
  } catch (e) {
    return { installed: true, peers: [], error: e.message.split('\n')[0] };
  }
}

// A terminal belongs to the workspace it was opened in, or to the one that has its folder.
async function open({ kind, workspace, cwd, prompt = '', agent, host, look, connect, pay, resume }) {
  need(['shell', 'claude', 'codex', 'ssh'].includes(kind), 'Unknown terminal type.');
  const w = data.workspaces.find((x) => cwd && x.folder === cwd) ?? data.workspaces.find((x) => x.id === workspace) ?? data.workspaces[0];
  const named = !cwd || w?.folder === cwd ? w?.name : null;
  cwd ??= w?.folder || HOME;
  workspace = w?.id ?? '';
  need(typeof prompt === 'string' && typeof cwd === 'string', 'Bad request.');
  need(isDir(cwd), `The folder ${cwd} does not exist.`);
  let cmd = kind, args = [], title = named ?? (path.basename(cwd) || cwd);
  if (connect) {
    need(['claude', 'codex', 'graphify'].includes(connect) && kind === 'shell', 'Unknown account.');
    [[cmd, args], title] = [signIn(connect, { windows: WINDOWS, installed: !!locate(connect), key: pay === 'key' }), connect === 'graphify' ? 'Get Graphify' : `Connect ${connect === 'claude' ? 'Claude' : 'Codex'}`];
  } else if (kind === 'shell') {
    [cmd, args] = WINDOWS ? [locate('pwsh') ? 'pwsh' : 'powershell', ['-NoLogo']] : [process.env.SHELL ?? '/bin/sh', ['-l']];
  } else if (kind === 'ssh') {
    need((await tailscale()).peers.some((p) => p.address && p.address === host), 'That computer is not in your Tailscale network.');
    [args, title] = [[host], host.split('.')[0]];
  } else {
    if (agent) {
      const a = know.one(agent);
      need(['claude', 'codex'].includes(kind) && !(kind === 'codex' && a.loose), 'That skill works in Claude only.');
      ({ args, prompt } = withSkill(a, kind, prompt));
      title = a.title;
    }
    if (resume !== undefined) {
      need(typeof resume === 'string' && /^[0-9a-f][0-9a-f-]{7,63}$/i.test(resume), 'Bad request.');
      args = kind === 'claude' ? ['--resume', resume] : ['resume', resume];
      look = 'terminal'; // a terminal shows what was said before, an Aether tab would start out empty
    }
    if (look === 'aether') return openChat({ kind, workspace, cwd, prompt, agent, title, args });
    args = withMemory(kind, args);
    if (prompt) args.push('--', prompt);
  }
  const token = randomUUID(), may = data.settings.permissions;
  // Ask Claude and Codex to say when they stop. This adds to the person's own hooks and settings.
  if (kind === 'claude') {
    const hook = [{ hooks: [{ type: 'http', url: `http://127.0.0.1:${PORT}/hook/${token}`, timeout: 5 }] }];
    args.unshift('--settings', JSON.stringify({ hooks: { UserPromptSubmit: hook, Stop: hook, Notification: hook, ...(may && { PermissionRequest: hook }) }, ...claudeRules(may, cwd, HOME) }));
  }
  if (kind === 'codex') args.unshift('-c', 'tui.notification_method="osc9"', '-c', 'tui.notification_condition="always"', ...codexRules(may));
  const bin = path.isAbsolute(cmd) ? [cmd] : locate(cmd);
  need(bin, `${cmd} is not installed on this computer.`);
  const p = pty.spawn(bin[0], [...bin.slice(1), ...args], { name: 'xterm-256color', cols: 90, rows: 26, cwd, env: { ...toolEnv, COLORTERM: 'truecolor' } });
  const s = { id: randomUUID(), token, alert: null, osc: '', kind, workspace, cwd, title, agent, pty: p, buffer: '', clients: new Set(), last: Date.now(), exit: null };
  p.onData((d) => {
    s.buffer += d;
    if (s.buffer.length > 2 * KEEP) s.buffer = s.buffer.slice(-KEEP);
    s.last = Date.now();
    for (const c of s.clients) c.send(d);
    if (kind === 'codex') {
      const found = codexEvents(s.osc, d);
      s.osc = found.rest;
      for (const e of found.events) turn(s, e);
    }
  });
  p.onExit(({ exitCode }) => {
    s.exit = exitCode;
    const line = `\r\n\x1b[2m[ended, exit code ${exitCode}]\x1b[0m\r\n`;
    s.buffer += line;
    for (const c of s.clients) c.send(line);
  });
  sessions.set(s.id, s);
  return view(s);
}
// The same Claude Code or Codex without a terminal: the page draws the conversation itself.
function openChat({ kind, workspace, cwd, prompt, agent, title, args }) {
  const bin = locate(kind);
  need(bin, `${kind} is not installed on this computer.`);
  const s = { id: randomUUID(), alert: null, kind, workspace, cwd, title, agent, clients: new Set(), exit: null, look: structuredClone(data.looks.base) };
  if (data.looks.kind !== kind) s.look.ai.model = ''; // the name of a model means nothing to the other AI
  s.args = [...withMemory(kind, args), ...(kind === 'claude' ? ['--add-dir', ATTACHED] : [])];
  // Words arrive many times a second, so changes go out together every 40 ms.
  const changed = new Set();
  let timer = null;
  const flush = () => {
    timer = null;
    const news = chatNews(s, [...changed].map((id) => s.chat.items.get(id)));
    changed.clear();
    for (const c of s.clients) c.send(news);
  };
  s.chat = startChat({ kind, bin, args: chatArgs(s), goes: (request) => goesAhead(data.settings.permissions, request), cwd, env: toolEnv, changed: (i) => { changed.add(i.id); timer ??= setTimeout(flush, 40); }, turn: (type) => { turn(s, type); timer ??= setTimeout(flush, 40); } });
  s.pty = { kill: s.chat.kill };
  sessions.set(s.id, s);
  if (prompt) s.chat.say(prompt);
  return view(s);
}
function chatArgs(s) {
  const p = data.settings.permissions, own = s.kind === 'codex' ? codexRules(p, true) : p ? ['--settings', JSON.stringify(claudeRules(p, s.cwd, HOME))] : [];
  return aiArgs(s.kind, s.look.ai, [...s.args, ...own]);
}
const chatNews = (s, items) => JSON.stringify({ busy: s.chat.busy, items: items.map(({ input, rules, ...i }) => ({ ...i, canAlways: !!rules?.length })) });
const view = (s) => ({
  look: s.chat ? 'aether' : 'terminal', style: s.look, id: s.id, kind: s.kind, workspace: s.workspace, cwd: s.cwd, title: s.title, agent: s.agent,
  status: s.exit !== null ? 'Ended' : s.alert === 'input' ? 'Needs you' : s.alert === 'finished' ? 'Finished' : (s.chat ? s.chat.busy : Date.now() - s.last < 2000) ? 'Working' : 'Idle',
});

// ---------- machine ----------
const cpuTimes = () => os.cpus().reduce((a, c) => {
  const all = Object.values(c.times).reduce((x, y) => x + y, 0);
  return [a[0] + all - c.times.idle, a[1] + all];
}, [0, 0]);
let cpuBefore = cpuTimes(), cpu = 0;
setInterval(() => {
  const now = cpuTimes();
  cpu = (now[0] - cpuBefore[0]) / Math.max(1, now[1] - cpuBefore[1]);
  cpuBefore = now;
}, 2000).unref();

async function machine() {
  let memory = 1 - os.freemem() / os.totalmem();
  if (MAC) {
    // macOS keeps "free" memory near zero on purpose, so ask it for the real pressure instead.
    try {
      const free = (await run('/usr/bin/memory_pressure', ['-Q'], { timeout: 3000 })).stdout.match(/free percentage:\s*(\d+)%/);
      if (free) memory = 1 - free[1] / 100;
    } catch { /* keep the estimate */ }
  }
  const d = await fs.promises.statfs(HOME);
  return {
    name: os.hostname(), chip: os.cpus()[0]?.model ?? os.arch(), cores: os.cpus().length, uptime: os.uptime(), cpu, memory,
    memoryTotal: os.totalmem(), disk: 1 - d.bavail / d.blocks, diskTotal: d.blocks * d.bsize,
  };
}

// ---------- socials, games, money, projects, ideas and goals ----------
const problems = new Map();
const readPrices = () => Object.assign({}, ...[path.join(ROOT, 'prices.json'), path.join(DATA, 'prices.json')].filter((f) => fs.existsSync(f)).map((f) => JSON.parse(fs.readFileSync(f, 'utf8'))));
async function connectorClaude() {
  const bin = locate('claude');
  need(bin, 'Gmail, Drive and other connectors come through Claude Code, and it is not installed on this computer.');
  return { bin, env: toolEnv, cwd: EMPTY };
}
const book = sources({ data, dir: path.join(DATA, 'sources'), port: PORT, save, changed: () => tracked(true), where: (id) => mine.uses(id), claude: connectorClaude });
// The deals people typed in and the ones that come from their sources.
const allDeals = () => [...data.deals, ...book.rows('deals')];
data.aiDays ??= {}; // day -> dollars
async function countAi() {
  const { changed, unpriced } = keepCosts(data.aiDays, await records(HOME), readPrices());
  if (changed) save();
  return unpriced;
}
async function track() {
  const on = data.settings.apiBilling, unpriced = on ? await countAi() : [], ai = on ? data.aiDays : {};
  return { unpriced, ...Object.fromEntries(LISTS.map((l) => [l, data[l]])), ...overview({ ...data, deals: allDeals() }, ai), problems: Object.fromEntries(problems), recent, today: today() };
}
const METRIC_NAMES = { followers: 'followers', views: 'views', playing: 'players at once', visits: 'game visits', income: 'dollars earned this month', profit: 'dollars of profit this month' };
async function tracked(quiet = false) {
  const t = await track();
  const reached = reachedGoals(data, t.values);
  if (!quiet) for (const g of reached) announce({ type: 'goal', name: `${g.target.toLocaleString('en-US')} ${METRIC_NAMES[g.metric]}` });
  save();
  return track();
}
const fetchNumbers = () => pull(data, data.settings.youtubeKey, problems).then(() => tracked());
async function live() {
  return Object.fromEntries(await Promise.all(data.projects.filter((p) => p.url).map(async (p) =>
    [p.id, await fetch(p.url, { signal: AbortSignal.timeout(6000) }).then((r) => { r.body?.cancel(); return r.status < 500 && r.status !== 404; }, () => false)])));
}
// Photos arrive as JPEG from the page. A Mac can also turn formats the page cannot read, such as HEIC, into JPEG.
async function addPicture(bytes, cover) {
  const name = `${cover ? 'cover-' : ''}${randomUUID()}.jpg`, file = path.join(PICTURES, name);
  need(bytes.length > 100, 'That file is empty.');
  if (bytes[0] === 0xff && bytes[1] === 0xd8) fs.writeFileSync(file, bytes);
  else {
    need(MAC, 'That picture type does not work here. Use a JPG, PNG or WebP file.');
    fs.writeFileSync(`${file}.tmp`, bytes);
    try { await run('/usr/bin/sips', ['-s', 'format', 'jpeg', '-Z', '3840', `${file}.tmp`, '--out', file], { timeout: 30_000 }); } catch { /* checked below */ }
    fs.rmSync(`${file}.tmp`);
    need(fs.existsSync(file), 'That file is not a picture.');
  }
  return { name };
}
const pictures = () => fs.readdirSync(PICTURES).filter((f) => PICTURE.test(f) && !f.startsWith('cover-'));
// The picture of a project goes when the project stops using it.
function dropCover(old) {
  if (/^cover-[\w-]+\.jpg$/.test(old?.cover) && !data.projects.some((p) => p.cover === old.cover)) fs.rmSync(path.join(PICTURES, old.cover), { force: true });
}
const PICTURE = /^[\w-]+\.jpg$/;

// ---------- connections and Aether tabs ----------
// Uses the sign-in that Claude Code and Codex already have. Aether OS never sees it.
async function signedIn(kind) {
  const bin = locate(kind);
  if (!bin) return 'missing';
  try {
    // Stopping the tool is not enough: a helper it started can keep the answer open forever.
    const late = new Promise((_, no) => { setTimeout(() => no(new Error('no answer')), 10_000).unref(); });
    await Promise.race([run(bin[0], [...bin.slice(1), ...(kind === 'claude' ? ['auth', 'status'] : ['login', 'status'])], { env: toolEnv, timeout: 9_000, killSignal: 'SIGKILL' }), late]);
    return 'on';
  } catch (e) { return typeof e.code === 'number' ? 'off' : 'unknown'; }
}
const EMPTY = fs.mkdtempSync(path.join(os.tmpdir(), 'aether-')); // single questions to the AI start here, away from the person's files
// The AI that does small jobs: the first one that is signed in.
async function ai() {
  const state = { claude: await signedIn('claude'), codex: await signedIn('codex') };
  const kind = ['claude', 'codex'].find((k) => state[k] === 'on') ?? ['claude', 'codex'].find((k) => state[k] === 'unknown');
  need(kind, state.claude === 'missing' && state.codex === 'missing' ? 'This needs Claude or Codex. Press Connect account under Customize, Connections.' : 'Sign in to Claude or Codex first. Press Connect account under Customize, Connections.');
  return { kind, bin: locate(kind), env: toolEnv, cwd: EMPTY };
}
const mine = myTabs({
  data: DATA, root: ROOT, port: PORT, announce,
  own: async (name) => ownData(name, { t: await track(), deals: allDeals(), log: book.rows('log'), sessions: [...sessions.values()].map(view), usage: async () => summarise(await records(HOME), readPrices(), 90), events: when.next, source: book.data }),
  sources: book.own, ai,
});

// The small calendar program is only in the Mac app.
const HELPER = process.env.AETHER_CALENDAR ?? path.join(ROOT, 'mac/calendar');
const when = calendar({
  data, save, announce, helper: fs.existsSync(HELPER) && !isDir(HELPER) ? HELPER : null,
  ask: async (title, prompt) => { const { kind } = await ai(); return openChat({ kind, cwd: HOME, prompt, title: `Calendar: ${title}`.slice(0, 80), args: [] }); },
});

// What Today thinks ahead with. Sections the person hid stay out of it.
const next = ahead({
  data, save, ai, claude: connectorClaude, askAi: (who, system, prompt) => askOnce({ ...who, system, prompt, seconds: 180 }),
  look: async () => {
    const seen = (tab, x) => data.settings.hidden.includes(tab) ? undefined : x, t = await track(), from = new Date().setHours(0, 0, 0, 0), now = Date.now();
    return {
      now, events: seen('calendar', await when.shown(from, from + 2 * 86_400_000).catch(() => []))?.filter((e) => e.allDay || e.end > now) ?? [],
      deals: seen('deals', allDeals()) ?? [], log: seen('deals', book.rows('log')) ?? [], values: t.values,
      goals: t.goals.filter((g) => !data.settings.hidden.includes({ followers: 'socials', views: 'socials', playing: 'games', visits: 'games' }[g.metric] ?? 'money')),
      projects: seen('projects', t.projects.filter((p) => ['building', 'live'].includes(p.status)).slice(0, 20).map((p) => ({ name: p.name, status: p.status, todo: p.todos.filter((x) => !x.done).slice(0, 5).map((x) => x.text) }))),
      waiting: [...sessions.values()].map(view).filter((s) => ['Needs you', 'Finished'].includes(s.status)).map((s) => ({ name: s.title, ai: s.kind, status: s.status })),
    };
  },
});

// How much of each plan is used. Claude is asked at most every four minutes, and only while the app is on screen.
let claudePlan = { at: 0, answer: null };
async function limits() {
  const bin = locate('claude');
  if (bin && Date.now() - claudePlan.at > 240_000) claudePlan = { at: Date.now(), answer: askClaude({ bin, env: toolEnv, cwd: EMPTY }).catch(() => null) };
  await records(HOME);
  return { Claude: await claudePlan.answer, Codex: codexWindows(codexLimits.limits, codexLimits.t) };
}

// ---------- API ----------
function end(id) {
  const s = sessions.get(id);
  if (s && s.exit === null) s.pty.kill();
  for (const c of s?.clients ?? []) c.close();
  sessions.delete(id);
}

const LISTENER = process.env.AETHER_DICTATE ?? path.join(ROOT, 'mac/dictate');
const hear = dictation(fs.existsSync(LISTENER) && !isDir(LISTENER) ? LISTENER : null);
const talk = voices(DATA, () => data.settings);
// ---------- the look of Aether tabs ----------
data.looks = { kind: data.looks?.kind, base: cleanLook(data.looks?.base ?? {}), saved: (data.looks?.saved ?? []).map((x) => ({ ...x, look: cleanLook(x.look) })) };
const chatOf = (id) => { const s = sessions.get(id); need(s?.chat, 'That chat is not open any more.'); return s; };
const dress = (s, look) => {
  const same = JSON.stringify(look.ai) === JSON.stringify(s.look.ai);
  s.look = look;
  if (!same) s.chat.use(chatArgs(s));
  return view(s);
};
const lookRoutes = {
  'GET /api/files': async (_, q) => {
    const words = (q.get('q') ?? '').toLowerCase(), name = (f) => f.slice(f.lastIndexOf('/') + 1).toLowerCase(), list = (await filesIn(chatOf(q.get('id')).cwd)).filter((f) => f.toLowerCase().includes(words));
    return list.sort((a, b) => name(b).startsWith(words) - name(a).startsWith(words) || a.split('/').length - b.split('/').length || a.localeCompare(b)).slice(0, 40);
  },
  // Codex knows which models it has. Without an answer the page offers only the normal one.
  'GET /api/models': async () => {
    const bin = locate('codex');
    if (!codexModels && bin) try { codexModels = JSON.parse((await run(bin[0], [...bin.slice(1), 'debug', 'models'], { env: toolEnv, timeout: 10_000, maxBuffer: 20e6 })).stdout).models.filter((m) => m.visibility === 'list').sort((a, b) => a.priority - b.priority).map((m) => [String(m.slug), String(m.display_name)]).slice(0, 30); } catch { /* an older Codex */ }
    return codexModels ?? [];
  },
  'POST /api/look': ({ id, look, title }) => { const s = chatOf(id); if (typeof title === 'string' && title.trim()) s.title = title.trim().slice(0, 60); return dress(s, cleanLook(look ?? {}, s.look)); },
  // Described in words. The AI answers with plain values, and only the known ones are used.
  'POST /api/look/ask': async ({ id, text }) => {
    const s = chatOf(id);
    need(typeof text === 'string' && text.trim() && text.length < 2000, 'Say what it should look like.');
    const names = [...fs.readdirSync(path.join(ROOT, 'public/art')).map((f) => f.replace(/\.jpg$/, '')), ...pictures()];
    const answer = await askOnce({ ...await ai(), system: ASK.replace('GROUNDS', names.join(', ')), prompt: `The settings now:\n${JSON.stringify(s.look)}\n\nThe wish: ${text}` });
    return dress(s, readLook(answer, s.look));
  },
  'POST /api/look/base': ({ look, kind }) => { data.looks.base = cleanLook(look ?? LOOK); data.looks.kind = kind === 'codex' ? 'codex' : 'claude'; save(); return data.looks; },
  'POST /api/look/save': ({ name, look }) => {
    need(typeof name === 'string' && name.trim(), 'Give the look a name.');
    name = name.trim().slice(0, 40);
    data.looks.saved = [...data.looks.saved.filter((x) => x.name !== name), { name, look: cleanLook(look) }].slice(-60);
    save();
    return data.looks;
  },
  'POST /api/look/remove': ({ name }) => { data.looks.saved = data.looks.saved.filter((x) => x.name !== name); save(); return data.looks; },
};
// Files dropped or pasted in a browser have no place on the disk yet, so a copy is kept for a month.
async function attach(name, content) {
  need(content.length, 'That file is empty.');
  const dir = path.join(ATTACHED, randomUUID().slice(0, 8)), file = path.join(dir, path.basename(name.replaceAll('\\', '/')).replace(/[^\p{L}\p{N}._ -]/gu, '_').replace(/^\.+/, '').slice(-100) || 'file');
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  fs.writeFileSync(file, content, { mode: 0o600 });
  // Claude and Codex cannot open the photos of an iPhone as they are.
  if (MAC && /\.hei[cf]$/i.test(file)) {
    const jpg = file.replace(/\.\w+$/, '.jpg');
    try { await run('/usr/bin/sips', ['-s', 'format', 'jpeg', file, '--out', jpg], { timeout: 30_000 }); return { path: jpg }; } catch { /* it stays as it is */ }
  }
  return { path: file };
}
// The page never gets the keys back.
const shownSettings = () => ({ ...data.settings, youtubeKey: data.settings.youtubeKey ? 'saved' : '', elevenKey: data.settings.elevenKey ? 'saved' : '' });

const api = {
  ...mine.routes,
  ...talk.routes,
  ...hear.routes,
  ...lookRoutes,
  ...when.routes,
  ...next.routes,
  ...book.routes,
  ...know.routes,
  ...memoryRoutes,
  'GET /api/connections': async () => { const [claude, codex] = await Promise.all(['claude', 'codex'].map(signedIn)); return { claude, codex, services: mine.services() }; },
  'POST /api/ticket': () => ({ url: entrance() }), // for a second copy, see the end of this file
  'GET /api/sessions': () => [...sessions.values()].map(view),
  'GET /api/state': () => ({
    user: os.userInfo().username, home: HOME, mac: MAC, windowsBuild: WINDOWS ? Number(os.release().split('.')[2]) : null, tools: { claude: !!locate('claude'), codex: !!locate('codex') },
    workspaces: data.workspaces,
    myTabs: mine.list(), changed: mine.changed(), sessions: [...sessions.values()].map(view), skills: know.brief(), deals: data.deals, sources: book.view(), looks: data.looks, ears: hear.here,
    settings: shownSettings(), preset: PRESET, pictures: pictures(),
  }),
  'GET /api/usage': async (_, q) => {
    const days = Number(q.get('days'));
    need([7, 30, 90].includes(days), 'Bad range.');
    return summarise(await records(HOME), readPrices(), days);
  },
  'GET /api/limits': limits,
  'GET /api/machine': machine,
  'GET /api/computers': tailscale,
  'POST /api/sessions': open,
  'POST /api/end': ({ id }) => { end(id); return {}; },
  // Adds a workspace, or changes the one with this id. A folder without a name is one that was dropped on the app.
  'POST /api/workspaces': ({ id, name = '', folder = '' }) => {
    need(typeof name === 'string' && typeof folder === 'string', 'Bad request.');
    const old = data.workspaces.find((w) => w.id === id);
    need(!id || old, 'That workspace is gone.');
    folder = folder.trim() && path.resolve(HOME, folder.trim().replace(/^~(?=$|[/\\])/, HOME));
    need(!folder || folder === old?.folder || isDir(folder), `The folder ${folder} does not exist.`);
    const same = !name.trim() && folder && data.workspaces.find((w) => w.folder === folder);
    if (same) return same;
    name = name.trim() || path.basename(folder) || folder;
    need(name && name.length <= 60, 'Give the workspace a name of up to 60 characters.');
    const w = old ?? { id: randomUUID() }, was = w.name;
    Object.assign(w, { name, folder });
    if (!old) data.workspaces.push(w);
    for (const s of sessions.values()) {
      s.workspace ||= w.id; // opened before there was any workspace
      if (s.workspace === w.id && s.title === was) s.title = name;
    }
    save();
    return w;
  },
  // Ends what is open in it. The folder and its files are never touched.
  'POST /api/workspaces/delete': ({ id, end: sure }) => {
    const mine = [...sessions.values()].filter((s) => s.workspace === id);
    need(sure || mine.every((s) => s.exit !== null), 'Something is still open in this workspace.');
    for (const s of mine) end(s.id);
    data.workspaces = data.workspaces.filter((w) => w.id !== id);
    save();
    return {};
  },
  'GET /api/own': () => ({ ...OWN, ...book.own() }),
  'GET /api/track': track,
  'GET /api/live': live,
  'GET /api/chats': (_, q) => {
    const p = data.projects.find((x) => x.id === q.get('project'));
    need(p, 'That project is gone.');
    return p.folder ? pastChats(p.folder, HOME) : [];
  },
  'POST /api/settings': async (change) => {
    if (change.elevenKey) await talk.mine(String(change.elevenKey).trim()); // a wrong key is not saved
    data.settings = cleanSettings(change, data.settings);
    save();
    if ('permissions' in change) for (const s of sessions.values()) s.chat?.use(chatArgs(s)); // from the next message on
    if (change.youtubeKey) await fetchNumbers();
    return shownSettings();
  },
  'POST /api/item': async ({ list, item }) => {
    need(LISTS.includes(list), 'Bad request.');
    const i = data[list].findIndex((x) => x.id === item?.id), old = data[list][i], clean = cleanItem(list, item, old);
    if (i < 0) data[list].push(clean); else data[list][i] = clean;
    if (list === 'projects') {
      dropCover(old);
      if (old && old.status !== 'live' && clean.status === 'live') announce({ type: 'live', name: clean.name });
    }
    if (['games', 'channels'].includes(list)) {
      const only = { games: [], channels: [], [list]: [clean] };
      await pull(only, data.settings.youtubeKey, problems);
      const at = data[list].findIndex((x) => x.id === clean.id);
      if (at >= 0) data[list][at] = only[list][0];
    }
    return tracked(list === 'goals'); // a goal that is already met when it is made stays silent
  },
  'POST /api/remove': ({ list, id }) => {
    need(LISTS.includes(list), 'Bad request.');
    const old = data[list].find((x) => x.id === id);
    data[list] = data[list].filter((x) => x.id !== id);
    if (list === 'projects') dropCover(old);
    problems.delete(id);
    return tracked();
  },
  'POST /api/refresh': fetchNumbers,
  'POST /api/picture/remove': ({ name }) => {
    need(PICTURE.test(name), 'Bad request.');
    fs.rmSync(path.join(PICTURES, name), { force: true });
    if (data.settings.background === name) { data.settings.background = DEFAULTS.background; save(); }
    return pictures();
  },
};

// ---------- web server ----------
const XT = path.dirname(require.resolve('@xterm/xterm/package.json'));
const FIT = path.dirname(require.resolve('@xterm/addon-fit/package.json'));
const VENDOR = { '/xterm.mjs': `${XT}/lib/xterm.mjs`, '/xterm.css': `${XT}/css/xterm.css`, '/addon-fit.mjs': `${FIT}/lib/addon-fit.mjs` };
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.jpg': 'image/jpeg', '.png': 'image/png', '.svg': 'image/svg+xml' };
const HOSTS = [`127.0.0.1:${PORT}`, `localhost:${PORT}`];
// This server can run commands, so only its own page may talk to it: the Host check stops
// DNS rebinding and the Origin check stops other websites open in the same browser.
const trusted = (req, needOrigin) => HOSTS.includes(req.headers.host)
  && (req.headers.origin ? HOSTS.some((h) => req.headers.origin === `http://${h}`) : !needOrigin);
// Other accounts on this computer can reach the port too, so the page also needs a key that is new at every start.
// The browser gets it as a cookie, in exchange for a ticket in the address. A ticket works once, because other
// accounts can see the address among the running programs.
// shortcut: cookies ignore the port, so other servers on localhost that the person opens see this one, use a header if that matters
const KEY = randomBytes(32).toString('hex'), COOKIE = `aether-${PORT}`, KEY_FILE = path.join(DATA, 'key'), tickets = new Set();
const known = (req) => (req.headers.cookie ?? '').split(/; */).includes(`${COOKIE}=${KEY}`);
const LOCKED = 'This window has no access any more, or never had it. Start Aether OS again the way you normally do: that opens a window that works, and leaves everything that is running as it is.';
export function entrance() {
  const ticket = randomBytes(32).toString('hex');
  tickets.add(ticket);
  return `http://localhost:${PORT}/?ticket=${ticket}`;
}

async function body(req) {
  let text = '';
  req.setEncoding('utf8');
  for await (const part of req) { text += part; need(text.length < 2e7, 'That is too large. The limit is 20 MB.'); }
  try { return JSON.parse(text || '{}') ?? {}; } catch { throw new Bad('Bad request.'); }
}

async function bytes(req) {
  const parts = [];
  let size = 0;
  for await (const part of req) { parts.push(part); size += part.length; need(size < 6e7, 'That file is larger than 60 MB.'); }
  return Buffer.concat(parts);
}

const server = http.createServer(async (req, res) => {
  const json = (code, x) => res.writeHead(code, { 'content-type': 'application/json', 'cache-control': 'no-store' }).end(JSON.stringify(x));
  try {
    const url = new URL(req.url, `http://${HOSTS[0]}`);
    // Claude Code reports here. Only a program that knows a terminal's secret token gets through.
    const caller = url.pathname.startsWith('/hook/') && HOSTS.includes(req.headers.host) && [...sessions.values()].find((s) => s.token && url.pathname === `/hook/${s.token}`);
    if (caller) {
      const j = await body(req);
      turn(caller, claudeEvent(j));
      return json(200, j.hook_event_name === 'PermissionRequest' && goesAhead(data.settings.permissions, j) ? { hookSpecificOutput: { hookEventName: 'PermissionRequest', decision: { behavior: 'allow' } } } : {});
    }
    if (!trusted(req, req.method !== 'GET')) return json(403, { error: 'Not allowed.' });
    if (req.method === 'GET' && url.pathname === '/' && url.searchParams.has('ticket')) {
      const cookie = tickets.delete(url.searchParams.get('ticket')) && { 'set-cookie': `${COOKIE}=${KEY}; Path=/; HttpOnly; SameSite=Strict; Max-Age=31536000` };
      return res.writeHead(303, { location: '/', 'cache-control': 'no-store', ...cookie }).end();
    }
    // Only the files of the app itself are open to everyone.
    if (!known(req) && (req.method !== 'GET' || /^\/(api|result|backgrounds)\//.test(url.pathname))) return json(403, { error: LOCKED });
    if (req.method === 'POST' && url.pathname === '/api/picture') return json(200, await addPicture(await bytes(req), url.searchParams.has('cover')));
    if (req.method === 'POST' && url.pathname === '/api/say') {
      const x = await talk.say(await body(req));
      return res.writeHead(200, { 'content-type': x.type, 'cache-control': 'no-store' }).end(x.data);
    }
    if (req.method === 'POST' && url.pathname === '/api/attach') return json(200, await attach(url.searchParams.get('name') ?? '', await bytes(req)));
    if (req.method === 'POST' && url.pathname === '/api/skill/upload') return json(200, know.upload(url.searchParams.get('name') ?? '', await bytes(req), url.searchParams.get('group')));
    if (req.method === 'POST' && url.pathname === '/api/tab/file') {
      const q = (k) => url.searchParams.get(k) ?? '';
      return json(200, mine.upload(q('id'), q('input'), q('name'), req.headers['content-type'] ?? '', await bytes(req)));
    }
    const result = req.method === 'GET' && url.pathname.startsWith('/result/') && mine.file(url.pathname.slice(8));
    if (result) return res.writeHead(200, { 'content-type': result.type, 'content-security-policy': "default-src 'none'; sandbox", 'x-content-type-options': 'nosniff', 'cache-control': 'no-store' }).end(result.data);
    const handler = api[`${req.method} ${url.pathname}`];
    if (handler) return json(200, await handler(req.method === 'POST' ? await body(req) : null, url.searchParams));
    const pub = path.join(ROOT, 'public');
    const own = url.pathname.match(/^\/backgrounds\/([\w-]+\.jpg)$/)?.[1];
    const file = VENDOR[url.pathname] ?? (own && path.join(PICTURES, own)) ?? path.join(pub, path.normalize(decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname)));
    if (req.method !== 'GET' || (!VENDOR[url.pathname] && !own && !file.startsWith(pub + path.sep)) || !fs.existsSync(file) || isDir(file)) return json(404, { error: 'Not found.' });
    res.writeHead(200, {
      'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-cache', 'x-frame-options': 'DENY',
      'content-security-policy': `default-src 'self'; connect-src 'self' ${HOSTS.map((h) => `ws://${h}`).join(' ')}; style-src 'self' 'unsafe-inline'; img-src 'self' data: https:; media-src 'self' data: blob: https:`,
    });
    fs.createReadStream(file).pipe(res);
  } catch (e) {
    if (!(e instanceof Bad)) console.error(e);
    json(e instanceof Bad ? 400 : 500, { error: e.message });
  }
});

const wss = new WebSocketServer({ noServer: true });
server.on('upgrade', (req, socket, head) => {
  // An address such as "//" cannot be read, and an error here would stop the whole app.
  if (!trusted(req, true) || !known(req) || !URL.canParse(req.url, `http://${HOSTS[0]}`)) return socket.destroy();
  const url = new URL(req.url, `http://${HOSTS[0]}`), s = sessions.get(url.searchParams.get('id'));
  if (url.pathname === '/alerts') {
    return wss.handleUpgrade(req, socket, head, (ws) => {
      const tell = (alert) => ws.send(JSON.stringify(alert));
      events.on('alert', tell);
      ws.on('close', () => events.off('alert', tell));
    });
  }
  if (!s) return socket.destroy();
  wss.handleUpgrade(req, socket, head, (ws) => {
    ws.send(s.chat ? chatNews(s, [...s.chat.items.values()]) : s.buffer.slice(-KEEP));
    s.clients.add(ws);
    ws.on('close', () => s.clients.delete(ws));
    ws.on('message', (raw) => {
      let m;
      try { m = JSON.parse(raw); } catch { return; }
      if (s.exit !== null) return;
      if (s.chat) {
        if (typeof m.say === 'string' && m.say.trim()) sayTo(s, m);
        if (m.answer) s.chat.answer(m.answer);
        if (m.stop) s.chat.stop();
        return;
      }
      if (typeof m.input === 'string') {
        if (!/^\x1b[[\]P]/.test(m.input)) s.alert = null; // the person answered; terminals also send reports of their own
        s.pty.write(m.input);
      }
      if (m.cols > 1 && m.rows > 1 && m.cols < 1000 && m.rows < 1000) {
        try {
          // Nudging the size makes full-screen programs redraw after a page reload.
          if (m.redraw) s.pty.resize(m.cols, m.rows + 1);
          s.pty.resize(m.cols, m.rows);
        } catch { /* the program ended a moment ago */ }
      }
    });
  });
});

// The Mac app asks before it ends these.
export const running = () => [...sessions.values()].filter((s) => s.exit === null).length;
// Also called by the Mac app when it quits, so nothing goes on working unseen.
// It waits for the terminals to report their end: a report that arrives while the app is closing crashes node-pty.
export async function endAll() {
  hear.end();
  for (const s of sessions.values()) if (s.exit === null) s.pty.kill();
  endQuestions();
  fs.rmSync(EMPTY, { recursive: true, force: true });
  for (let i = 0; i < 40 && [...sessions.values()].some((s) => s.exit === null); i++) await new Promise((r) => setTimeout(r, 50));
}
const stop = async () => { await endAll(); process.exit(); };
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
process.on('SIGHUP', stop); // the terminal window was closed

// Chrome and Edge can show the app in a window of its own, without tabs or an address bar.
function openWindow(url) {
  if (process.env.NO_OPEN || (!MAC && !WINDOWS)) return;
  const start = (file, args) => spawn(file, args, { detached: true, stdio: 'ignore' }).on('error', () => console.log(`Open ${url} in your browser.`)).unref();
  if (MAC) {
    const app = ['Google Chrome', 'Microsoft Edge', 'Brave Browser'].find((a) => fs.existsSync(`/Applications/${a}.app`));
    return app ? start('/usr/bin/open', ['-na', app, '--args', `--app=${url}`]) : start('/usr/bin/open', [url]);
  }
  const browser = ['Google/Chrome/Application/chrome.exe', 'Microsoft/Edge/Application/msedge.exe']
    .flatMap((p) => [env.ProgramFiles, env['ProgramFiles(x86)'], env.LOCALAPPDATA].filter(Boolean).map((d) => path.join(d, p))).find((p) => fs.existsSync(p));
  return browser ? start(browser, [`--app=${url}`]) : start('rundll32.exe', ['url.dll,FileProtocolHandler', url]); // explorer.exe cannot be trusted with a question mark in an address
}

// The Mac app waits for this and shows its own message when the port is taken.
export const ready = new Promise((ok, no) => { server.once('listening', ok); server.once('error', no); });
ready.catch(() => {});

server.on('error', async (e) => {
  if (process.versions.electron) return;
  if (e.code !== 'EADDRINUSE') throw e;
  // Only the copy of this same person accepts the key in this folder. An old key opens nothing.
  const ask = async () => (await fetch(`http://localhost:${PORT}/api/ticket`, { method: 'POST', signal: AbortSignal.timeout(3000), headers: { origin: `http://localhost:${PORT}`, cookie: `${COOKIE}=${fs.readFileSync(KEY_FILE, 'utf8')}` } })).json();
  const [link, own] = await Promise.all([ask(), ask()]).catch(() => []);
  if (own?.url) {
    console.log(`Aether OS is already running. If no window opens, use this link. It works once:\n${link.url}`);
    openWindow(own.url);
  } else {
    console.error(`Another program is using port ${PORT}. Close it, then start this again.`);
    process.exitCode = 1;
  }
});
server.listen(PORT, '127.0.0.1', async () => {
  fs.writeFileSync(KEY_FILE, KEY, { mode: 0o600 });
  // In the Mac app this text could end up in a log, and nobody needs the link there.
  if (!process.versions.electron) console.log(`Aether OS is running (Ctrl+C to stop; this also ends its terminals). If no window opens, use this link. It works once:\n${entrance()}`);
  openWindow(entrance());
  const refresh = () => countAi().catch((e) => console.error('Could not read usage logs:', e.message));
  await refresh();
  setInterval(refresh, 60_000).unref();
  const numbers = () => fetchNumbers().catch((e) => console.error('Could not update the numbers:', e.message));
  numbers();
  setInterval(numbers, 300_000).unref();
  const notes = () => Promise.resolve(book.sync()).catch((e) => console.error('Could not read the sources:', e.message));
  notes();
  setInterval(notes, 300_000).unref();
});
