// Gmail, Google Drive and other connectors, read through the Claude Code on this computer with the person's own Claude account.
// Claude Code calls the connector itself, so no AI reads anything and no plan is used. Aether never sees a sign-in.
import { spawn } from 'node:child_process';
import { StringDecoder } from 'node:string_decoder';
import { readCell } from '../public/data.js';
import { Bad, need } from './track.js';

const quote = (s) => `'${s.replace(/[\\']/g, '\\$&')}'`, text = (x, max = 300) => String(x ?? '').trim().slice(0, max);
// Reads with a form of their own. name: what it lists. ask: the question to the person. args: what the connector gets. rows: tidies its answer.
export const READS = {
  mail: {
    like: /gmail/i, tool: 'search_threads', name: 'Emails', ask: 'Which emails', hint: 'is:unread newer_than:7d', start: 'in:inbox newer_than:14d',
    args: (q) => ({ query: q, pageSize: 50, view: 'THREAD_VIEW_SUMMARY' }),
    rows: (x) => [['Subject', 'From', 'Date', 'Preview', 'Unread', 'Messages', 'Link'], ...(x.threads ?? []).map((t) => { const m = t.messages?.at(-1) ?? t; return [m.subject ?? '', m.sender ?? m.from ?? '', m.date ?? '', m.snippet ?? '', (m.labelIds ?? []).includes('UNREAD') ? 'Yes' : 'No', t.messageCount ?? 1, t.viewUrl ?? m.viewUrl ?? '']; })],
  },
  recent: { like: /google.?drive/i, tool: 'list_recent_files', name: 'Files you used last', args: () => ({ pageSize: 50, excludeContentSnippets: true }) },
  files: { like: /google.?drive/i, tool: 'search_files', name: 'Files with a word in their name', ask: 'The word', hint: 'invoice', args: (q) => ({ query: `title contains ${quote(q)}`, orderBy: 'modifiedTime desc', pageSize: 50, excludeContentSnippets: true }) },
  sheet: {
    like: /google.?sheets/i, tool: 'get_values', name: 'A sheet, also a private one', ask: 'Address of the sheet', hint: 'https://docs.google.com/spreadsheets/d/…', more: 'Name of its tab, empty for the first one',
    args: (q, tab) => { const id = /\/spreadsheets\/(?:u\/\d+\/)?d\/([\w-]{10,})/.exec(q)?.[1]; need(id, 'That is not the address of a Google Sheet. Open the sheet and copy the address at the top of the browser.'); return { spreadsheetId: id, range: `${tab ? `'${tab.replaceAll("'", "''")}'!` : ''}A1:AZ5000` }; },
    rows: (x) => (x.values ?? x.valueRange?.values ?? []).map((r, i) => i ? r.map((v) => typeof v === 'string' ? readCell(v) : v) : r),
  },
  events: { like: /google.?calendar/i, tool: 'list_events', name: 'Events of the next 30 days', args: () => ({ endTime: new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 19), orderBy: 'startTime', pageSize: 250 }) },
};
// The full name of a tool, made the same way as Claude Code makes it.
export function toolName(server, tool) {
  let name = server.replace(/[^\w-]/g, '_');
  if (server.startsWith('claude.ai ')) name = name.replace(/_+/g, '_').replace(/^_|_$/g, '');
  return `mcp__${name}__${tool}`;
}

// A Claude Code without a conversation. Only questions go to it.
function open({ bin, env, cwd }) {
  const c = spawn(bin[0], [...bin.slice(1), '-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose', '--permission-prompt-tool', 'stdio', '--no-session-persistence', '--settings', '{"disableAllHooks":true}'], { cwd, env, windowsHide: true });
  const words = new StringDecoder('utf8'), waiting = new Map();
  let rest = '', count = 0, allowed = '';
  const over = () => { for (const { no } of waiting.values()) no(new Bad('Claude Code stopped. Check that it is installed and signed in.')); waiting.clear(); };
  const write = (x) => c.stdin.write(`${JSON.stringify(x)}\n`);
  c.stdout.on('data', (d) => {
    const all = (rest + words.write(d)).split('\n');
    rest = all.pop();
    for (const l of all) {
      let j;
      try { j = JSON.parse(l); } catch { continue; }
      // The person's own rules in Claude Code still count. It asks here only about the read they set up, and anything else is refused.
      if (j.type === 'control_request') write({ type: 'control_response', response: { subtype: 'success', request_id: j.request_id, response: j.request.subtype === 'can_use_tool' && j.request.tool_name === allowed ? { behavior: 'allow', updatedInput: j.request.input } : { behavior: 'deny', message: 'Aether only reads.' } } });
      const w = j.type === 'control_response' && waiting.get(j.response?.request_id);
      if (!w) continue;
      waiting.delete(j.response.request_id);
      j.response.subtype === 'success' ? w.ok(j.response.response) : w.no(new Bad(text(j.response.error) || 'Claude Code said no.'));
    }
  });
  c.stderr.resume();
  c.stdin.on('error', () => {});
  c.on('error', over);
  c.on('close', over);
  const ask = (request, seconds = 60) => new Promise((ok, no) => {
    const id = `aether-${++count}`, timer = setTimeout(() => { waiting.delete(id); no(new Bad('The connector took too long to answer.')); }, seconds * 1000), end = (f) => (x) => { clearTimeout(timer); f(x); };
    waiting.set(id, { ok: end(ok), no: end(no) });
    write({ type: 'control_request', request_id: id, request });
  });
  // Connectors start one by one, so this waits until none is still starting.
  async function servers() {
    let list = [];
    for (let i = 0; i < 40; i++) {
      list = (await ask({ subtype: 'mcp_status' })).mcpServers ?? [];
      if (i > 5 && !list.some((s) => s.status === 'pending')) break; // the connectors of the account show up a moment after the start
      await new Promise((r) => setTimeout(r, 500));
    }
    return list.map((s) => ({ name: s.name, state: s.status, tools: (s.tools ?? []).filter((t) => t.annotations?.readOnly === true && !t.annotations.destructive).map((t) => t.name) }));
  }
  let known;
  return {
    servers: () => known ??= servers(),
    async read(server, tool, args) {
      const s = (await (known ??= servers())).find((x) => x.name === server);
      need(s, `${server.replace('claude.ai ', '')} is not connected to your Claude account any more.`);
      need(s.state === 'connected', s.state === 'needs-auth' ? `${server.replace('claude.ai ', '')} needs you to sign in again, on claude.ai under Connectors.` : `${server.replace('claude.ai ', '')} does not answer right now.`);
      need(s.tools.includes(tool), 'This connector does not offer that any more, or it could change something. Aether only reads.');
      allowed = toolName(server, tool);
      const x = await ask({ subtype: 'mcp_call', tool: allowed, arguments: args, check_permissions: true, result_not_for_model: true }, 90);
      if (x.structuredContent) return x.structuredContent;
      const said = (Array.isArray(x.content) ? x.content : []).filter((b) => b.type === 'text').map((b) => b.text).join('\n');
      try { return JSON.parse(said); } catch { throw new Bad(`The connector answered with text instead of a list: ${text(said, 160)}`); }
    },
    close: () => c.kill(),
  };
}
// Opens Claude Code, does the work and closes it again.
export async function withClaude(claude, work) {
  const c = open(claude);
  try { return await work(c); } finally { c.close(); }
}
