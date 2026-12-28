import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { startChat } from '../lib/chat.js';
import { PRESET, claudeRules, codexRules, goesAhead } from '../lib/permissions.js';
import { DEFAULTS, cleanSettings } from '../lib/track.js';

const home = path.resolve('/home/sam'), rules = (p, cwd = path.join(home, 'site')) => claudeRules({ ...PRESET, ...p }, cwd, home).permissions;
const asks = [{ type: 'addRules' }];

test('nothing changes until the person chooses, and only known choices are kept', () => {
  assert.equal(DEFAULTS.permissions, null);
  assert.deepEqual([claudeRules(null, home, home), codexRules(null), codexRules(null, true)], [{}, [], ['-s', 'workspace-write']]);
  const s = cleanSettings({ permissions: { commands: true, send: 'yes', evil: true } }, DEFAULTS);
  assert.deepEqual(s.permissions, { ...PRESET, commands: true });
  assert.deepEqual(cleanSettings({ blur: 3 }, s).permissions, s.permissions);
  assert.equal(cleanSettings({ permissions: null }, s).permissions, null);
});
test('sending, deleting and buying ask first, also when commands go ahead', () => {
  const { allow, ask } = rules({ commands: true });
  assert.ok(allow.includes('Bash') && ['Bash(rm *)', 'Bash(git push *)', 'mcp__*__*send*', 'mcp__*__*SEND*', 'mcp__*__*buy*'].every((r) => ask.includes(r)));
  assert.equal(rules().defaultMode, 'default');
  assert.deepEqual([rules().allow.includes('Bash'), rules({ delete: true }).allow.includes('Bash(rm *)'), rules({ delete: true }).ask.some((r) => /rm /.test(r))], [false, true, false]);
});
test('files go ahead in the folder of the tab, never for the settings of other programs in the home folder', () => {
  const edit = (cwd) => { const r = rules({}, cwd); return [r.allow.includes('Edit(./**)'), r.ask.includes('Edit(~/.*/**)')]; };
  assert.deepEqual([edit(path.join(home, 'site')), edit(home), edit(path.dirname(home)), edit(path.resolve('/work'))], [[true, false], [true, true], [false, false], [true, false]]);
  assert.deepEqual([codexRules(PRESET), codexRules({ ...PRESET, edit: false }, true)], [['-s', 'workspace-write', '-a', 'on-request'], ['-s', 'read-only']]);
});
test('a connector goes ahead only for what was chosen, and a rule of the person always wins', () => {
  const go = (p, tool, permission_suggestions = asks) => goesAhead(p && { ...PRESET, ...p }, { tool_name: tool, permission_suggestions });
  assert.equal(go({ send: true }, 'mcp__claude_ai_Gmail__SEND_EMAIL'), true);
  for (const x of [go({}, 'mcp__Gmail__send_message'), go({ send: true }, 'mcp__Gmail__send_message', null), go({ send: true }, 'mcp__Gmail__send_and_delete'), go({ send: true }, 'mcp__send__list_things'), go({ commands: true }, 'Bash'), go(null, 'mcp__Gmail__send_message')]) assert.equal(x, false);
});
test('a chat answers for what goes ahead and shows the rest', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pos-')), fake = path.join(dir, 'claude.mjs');
  // Asks for two tools and reports the first answer it gets.
  fs.writeFileSync(fake, `const out = (x) => console.log(JSON.stringify(x)), ask = (id, tool_name) => out({ type: 'control_request', request_id: id, request: { subtype: 'can_use_tool', tool_name, input: { to: 'Alex' }, permission_suggestions: [{ type: 'addRules' }] } });
let asked = false;
process.stdin.on('data', (d) => { if (!asked) { asked = true; ask('a', 'mcp__mail__send_message'); } else { out({ type: 'assistant', message: { content: [{ type: 'text', text: String(d).trim() }] } }); ask('b', 'mcp__mail__delete_message'); } });`);
  const chat = await new Promise((ok) => {
    const c = startChat({ kind: 'claude', bin: [process.execPath, fake], args: [], cwd: dir, env: process.env, changed: () => {}, turn: (t) => { if (t === 'input') ok(c); }, goes: (r) => goesAhead({ ...PRESET, send: true }, r) });
    c.say('Write to Alex');
  });
  const items = [...chat.items.values()];
  chat.kill();
  assert.deepEqual(items.filter((i) => i.role === 'ask').map((i) => i.tool), ['mcp__mail__delete_message']);
  assert.deepEqual(JSON.parse(items.find((i) => i.role === 'ai').text).response, { subtype: 'success', request_id: 'a', response: { behavior: 'allow', updatedInput: { to: 'Alex' } } });
});
