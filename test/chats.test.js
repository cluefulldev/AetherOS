import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pastChats } from '../lib/chats.js';

test('earlier chats of one folder, newest first, with a readable title', async (t) => {
  for (const k of ['CLAUDE_CONFIG_DIR', 'CODEX_HOME']) { const was = process.env[k]; delete process.env[k]; t.after(() => { if (was !== undefined) process.env[k] = was; }); }
  const home = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'pos-'))), folder = path.join(home, 'my site');
  fs.mkdirSync(folder);
  const put = (file, list, days) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, `${list.map((x) => JSON.stringify(x)).join('\n')}\n{"half`); const at = new Date(Date.now() - days * 864e5); fs.utimesSync(file, at, at); };
  const user = (content, more) => ({ type: 'user', message: { role: 'user', content }, ...more }), logs = path.join(home, '.claude/projects', folder.replace(/[^a-zA-Z0-9]/g, '-'));
  put(path.join(logs, 'aaaaaaaa-1.jsonl'), [user('<command-name>/clear</command-name>'), user('not typed', { isMeta: true }), user([{ type: 'text', text: 'Fix the\nmenu' }])], 2);
  put(path.join(logs, 'aaaaaaaa-2.jsonl'), [user('first words'), { type: 'filler', x: 'x'.repeat(500_000) }, { type: 'ai-title', aiTitle: 'A new footer' }], 1);
  put(path.join(logs, 'aaaaaaaa-3.jsonl'), [{ type: 'system' }], 0);
  const codex = (id, cwd, message) => [{ type: 'session_meta', payload: { id, cwd } }, { type: 'event_msg', payload: { type: 'user_message', message } }];
  put(path.join(home, '.codex/sessions/2026/12/01/a.jsonl'), codex('bbbbbbbb-1', folder, 'Write tests'), 3);
  put(path.join(home, '.codex/sessions/2026/12/01/b.jsonl'), codex('bbbbbbbb-2', home, 'Somewhere else'), 0);
  assert.deepEqual((await pastChats(folder, home)).map((c) => [c.kind, c.id, c.title]), [['claude', 'aaaaaaaa-2', 'A new footer'], ['claude', 'aaaaaaaa-1', 'Fix the menu'], ['codex', 'bbbbbbbb-1', 'Write tests']]);
  assert.deepEqual(await pastChats(path.join(home, 'none'), home), []);
});
