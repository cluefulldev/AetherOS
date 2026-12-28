// Earlier chats with Claude Code and Codex in one folder, from the logs they keep on this computer. Nothing is copied or sent.
import fs from 'node:fs';
import path from 'node:path';
import { logs } from './usage.js';

const line = (s) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, 120);
// The records in the first and the last part of a log. A log can be very long, and the title is in one of these parts.
async function ends(file, size) {
  const f = await fs.promises.open(file);
  try {
    const part = async (from, length) => (await f.read(Buffer.alloc(length), 0, length, from)).buffer.toString();
    const text = size < 400_000 ? await part(0, size) : `${await part(0, 300_000)}\n${await part(size - 100_000, 100_000)}`;
    return text.split('\n').flatMap((l) => { try { return [JSON.parse(l)]; } catch { return []; } });
  } finally { await f.close(); }
}
const said = (c) => typeof c === 'string' ? c : Array.isArray(c) ? c.find((x) => x.type === 'text')?.text : '';
export function claudeTitle(list) {
  const own = (k) => list.findLast((o) => o[k])?.[k];
  // Text in < > was put there by the program, not typed.
  const first = list.find((o) => o.type === 'user' && !o.isMeta && !o.isSidechain && said(o.message?.content) && !/^\s*</.test(said(o.message.content)));
  return line(own('customTitle') ?? own('aiTitle') ?? own('summary') ?? said(first?.message.content));
}
export const codexTitle = (list) => line(list.find((o) => o.payload?.type === 'user_message' && !/^\s*</.test(o.payload.message))?.payload.message);

const newest = async (files, n) => (await Promise.all(files.map(async (file) => { try { const { mtimeMs: at, size } = await fs.promises.stat(file); return { file, at, size }; } catch { return null; } })))
  .filter(Boolean).sort((a, b) => b.at - a.at).slice(0, n);

export async function pastChats(folder, home, most = 8) {
  const real = await fs.promises.realpath(folder).catch(() => folder);
  // Claude Code names the folder of its logs after the path.
  const dir = path.join(process.env.CLAUDE_CONFIG_DIR ?? path.join(home, '.claude'), 'projects', real.replace(/[^a-zA-Z0-9]/g, '-'));
  const claude = (await fs.promises.readdir(dir).catch(() => [])).filter((f) => f.endsWith('.jsonl')).map((f) => path.join(dir, f));
  const found = [];
  for (const { file, at, size } of await newest(claude, most * 2)) {
    const title = claudeTitle(await ends(file, size));
    if (title) found.push({ kind: 'claude', id: path.basename(file, '.jsonl'), title, at });
  }
  // shortcut: looks through the 80 newest Codex chats of all folders, enough unless a project rested for a long time
  for (const { file, at, size } of await newest(await logs(path.join(process.env.CODEX_HOME ?? path.join(home, '.codex'), 'sessions')), 80)) {
    const list = await ends(file, size), about = list.find((o) => o.type === 'session_meta')?.payload;
    if (!about?.id || ![folder, real].includes(about.cwd)) continue;
    const title = codexTitle(list);
    if (title) found.push({ kind: 'codex', id: about.id, title, at });
  }
  return found.sort((a, b) => b.at - a.at).slice(0, most);
}
