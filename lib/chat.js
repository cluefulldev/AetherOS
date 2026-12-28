// Aether chat: talks to the Claude Code or Codex that is already installed, with the person's own sign-in, and turns
// what they report into simple items: { id, role: 'you' | 'ai' | 'tool' | 'ask' | 'error', text, ... }.
import { spawn } from 'node:child_process';
import { asks } from './track.js';

const questions = new Set(); // the single questions that are being answered right now
export const endQuestions = () => questions.forEach((c) => c.kill());

const lines = (stream, fn) => {
  let rest = '';
  stream.setEncoding('utf8');
  stream.on('data', (d) => {
    const all = (rest + d).split('\n');
    rest = all.pop();
    for (const l of all) { let j; try { j = JSON.parse(l); } catch { continue; } fn(j); }
  });
};
const short = (s, n = 300) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
// The pictures among the files a message ends with, see ATTACHED in public/chat.js.
export const picturesIn = (text) => (/(?:This file is|These files are) attached:\n((?:.+\n?)+)$/.exec(text)?.[1].split('\n') ?? []).filter((f) => /\.(png|jpe?g|gif|webp)$/i.test(f));
// What a tool does, in one line
const about = (i = {}) => short(i.command ?? i.file_path ?? i.notebook_path ?? i.pattern ?? i.url ?? i.query ?? i.description ?? i.prompt ?? i.skill ?? (Object.keys(i).length ? JSON.stringify(i) : ''));

export function claudeItems(emit, stop) {
  let open = null, n = 0;
  const run = Math.random().toString(36).slice(2); // a chat that goes on after a stop starts counting again
  const tools = new Map();
  return (j) => {
    if (j.type === 'control_request' && j.request.subtype === 'can_use_tool') {
      const { tool_name: tool, input } = j.request;
      emit({ id: j.request_id, role: 'ask', tool, input, text: about(input), detail: input.new_string ?? input.content ?? '', plan: input.plan, questions: tool === 'AskUserQuestion' ? input.questions : undefined, rules: j.request.permission_suggestions });
      return stop('input');
    }
    if (j.type === 'control_cancel_request') return emit({ id: j.request_id, answered: 'No longer needed' });
    if (j.parent_tool_use_id) return; // helpers working inside a tool
    if (j.type === 'stream_event') {
      const e = j.event;
      if (e.type === 'content_block_start' && e.content_block.type === 'text') open = { id: `${run}t${++n}`, role: 'ai', text: '' };
      if (e.type === 'content_block_delta' && e.delta.type === 'text_delta' && open) { open.text += e.delta.text; emit({ ...open }); }
      return;
    }
    if (j.message?.model === '<synthetic>') return; // the program's own error text, which 'result' brings as well
    if (j.type === 'assistant') for (const b of j.message.content) {
      if (b.type === 'text' && b.text.trim()) { emit({ id: open?.id ?? `${run}t${++n}`, role: 'ai', text: b.text }); open = null; }
      if (b.type === 'tool_use' && b.name !== 'AskUserQuestion') { const item = { id: b.id, role: 'tool', tool: b.name, text: about(b.input), state: 'running' }; tools.set(b.id, item); emit(item); }
    }
    if (j.type === 'user' && Array.isArray(j.message.content)) for (const b of j.message.content) {
      if (b.type === 'tool_result' && tools.has(b.tool_use_id)) emit({ id: b.tool_use_id, state: b.is_error ? 'failed' : 'done' });
    }
    if (j.type === 'result') {
      open = null;
      if (j.is_error) emit({ id: `${run}e${++n}`, role: 'error', text: short(j.result ?? j.errors?.join(' ') ?? 'Claude stopped because of an error.', 600) });
      stop(asks(j.result) ? 'input' : 'finished');
    }
  };
}
export function codexItems(emit, stop) {
  let turn = Math.random().toString(36).slice(2), said = ''; // Codex starts its item numbers again on every turn
  return (j) => {
    const i = j.item, id = i && `${turn}${i.id}`;
    if (i?.type === 'agent_message') { said = i.text; emit({ id, role: 'ai', text: i.text }); }
    if (i?.type === 'command_execution') emit({ id, role: 'tool', tool: 'Shell', text: short(i.command.replace(/^\S*sh -lc (['"])([\s\S]*)\1$/, '$2')), state: { in_progress: 'running', completed: 'done' }[i.status] ?? 'failed' });
    if (i?.type === 'file_change') emit({ id, role: 'tool', tool: 'Edit', text: short(i.changes.map((c) => c.path).join(', ')), state: i.status === 'failed' ? 'failed' : 'done' });
    if (i?.type === 'web_search') emit({ id, role: 'tool', tool: 'Search', text: short(i.query), state: j.type === 'item.completed' ? 'done' : 'running' });
    if (i?.type === 'mcp_tool_call') emit({ id, role: 'tool', tool: i.server, text: short(i.tool), state: { in_progress: 'running', completed: 'done' }[i.status] ?? 'failed' });
    if (j.type === 'turn.failed') { emit({ id: `${turn}e`, role: 'error', text: short(j.error?.message, 600) }); said = ''; }
    if (['turn.completed', 'turn.failed'].includes(j.type)) { stop(asks(said) ? 'input' : 'finished'); turn = Math.random().toString(36).slice(2); said = ''; }
  };
}

// changed(item) is called for every new or changed item, turn('working' | 'finished' | 'input') when the state changes.
// goes(request): true for what the person lets Claude do without asking.
export function startChat({ kind, bin, args, cwd, env, changed, turn, goes = () => false }) {
  let stale = false; // other options wait for the next message
  const items = new Map();
  let child = null, thread = null, busy = false, closed = false, count = 0, problem = '';
  const emit = (item) => { const now = { ...items.get(item.id), ...item }; items.set(item.id, now); changed(now); };
  const waiting = () => [...items.values()].some((i) => i.role === 'ask' && !i.answered);
  const done = (state) => { if (state !== 'input' || !waiting()) busy = false; turn(state); };
  const run = (extra) => {
    problem = '';
    const c = child = spawn(bin[0], [...bin.slice(1), ...extra], { cwd, env, windowsHide: true });
    const read = kind === 'claude' ? claudeItems(emit, done) : codexItems(emit, done);
    lines(c.stdout, (j) => {
      if (child !== c) return;
      thread = j.thread_id ?? j.session_id ?? thread;
      if (j.subtype === 'init' && !busy) { busy = true; turn('working'); } // a message sent during the last turn
      if (j.request?.subtype === 'can_use_tool' && goes(j.request)) return reply(j.request_id, { behavior: 'allow', updatedInput: j.request.input });
      read(j);
    });
    c.stderr.setEncoding('utf8').on('data', (d) => { problem = (problem + d).slice(-600); });
    c.stdin.on('error', () => {}); // it ended a moment ago; 'close' below tells the person
    const ended = () => {
      if (child !== c) return;
      child = null;
      for (const i of items.values()) { if (i.state === 'running') emit({ id: i.id, state: 'failed' }); if (i.role === 'ask' && !i.answered) emit({ id: i.id, answered: 'No longer needed' }); }
      if (!busy || closed) return;
      emit({ id: `x${++count}`, role: 'error', text: short(problem, 600) || `${kind === 'claude' ? 'Claude' : 'Codex'} stopped. Send a message to go on.` });
      done('finished');
    };
    c.on('error', (e) => { problem = e.message; ended(); });
    c.on('close', ended);
    return c;
  };
  const reply = (id, response) => child?.stdin.write(`${JSON.stringify({ type: 'control_response', response: { subtype: 'success', request_id: id, response } })}\n`);
  return {
    items, get busy() { return busy; },
    // full: what the AI gets, when that is more than what the person sees.
    say(text, full = text) {
      if (kind === 'codex' && busy) return emit({ id: `x${++count}`, role: 'error', text: 'Codex is still working. Wait or press Stop first.' });
      emit({ id: `y${++count}`, role: 'you', text });
      const working = busy;
      busy = true;
      turn('working');
      if (kind === 'claude') {
        if (stale && child && !working) { const old = child; child = null; old.kill(); }
        if (!child) stale = false;
        child ??= run(['-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose', '--include-partial-messages', '--permission-prompt-tool', 'stdio', ...(thread ? ['--resume', thread] : []), ...args]);
        child.stdin.write(`${JSON.stringify({ type: 'user', message: { role: 'user', content: full } })}\n`);
      } else {
        run(['exec', ...args, ...(thread ? ['resume'] : []), '--json', '--skip-git-repo-check', ...picturesIn(text).map((f) => `--image=${f}`), ...(thread ? [thread] : []), '-']).stdin.end(full);
      }
    },
    answer({ id, allow, always, answers }) {
      const i = items.get(id);
      if (i?.role !== 'ask' || i.answered) return;
      // "Always" lasts for this chat only and never changes the person's saved Claude settings.
      const own = i.rules?.filter((r) => r.type !== 'setMode'), rules = always && (own?.length ? own : i.rules)?.map((r) => ({ ...r, destination: 'session' }));
      reply(id, allow ? { behavior: 'allow', updatedInput: i.questions ? { ...i.input, answers } : i.input, ...(rules && { updatedPermissions: rules }) } : { behavior: 'deny', message: 'The person said no. Stop and ask what they want instead.' });
      emit({ id, answered: !allow ? 'Not allowed' : i.questions ? Object.values(answers).join(', ') : always ? 'Allowed in this chat' : 'Allowed' });
      if (!waiting()) turn('working');
    },
    stop() {
      if (!busy) return;
      for (const i of items.values()) if (i.role === 'ask' && !i.answered) emit({ id: i.id, answered: 'Stopped' });
      emit({ id: `x${++count}`, role: 'error', text: 'Stopped.' });
      busy = false;
      const c = child;
      child = null; // the next message goes on with the same conversation
      c?.kill();
      turn('stopped');
    },
    use(next) { args = next; stale = true; },
    kill() { closed = true; child?.kill(); },
  };
}

// One question to the AI on this computer, without any access to files or commands.
export function askOnce({ kind, bin, env, cwd, system, prompt, web = false, seconds = 120, status = () => {}, started = () => {} }) {
  return new Promise((ok, no) => {
    const tools = web ? 'WebSearch,WebFetch' : '';
    const args = kind === 'claude'
      ? ['-p', '--output-format', 'stream-json', '--verbose', '--no-session-persistence', '--strict-mcp-config', '--tools', tools, ...(web ? ['--allowedTools', tools] : []), '--system-prompt', system]
      : ['exec', '--json', '--skip-git-repo-check', '-s', 'read-only', '-'];
    const c = spawn(bin[0], [...bin.slice(1), ...args], { cwd, env, windowsHide: true });
    questions.add(c);
    started(() => c.kill());
    let text = '', wrong = '', problem = '';
    // A helper that the AI started can keep the output open long after the answer, so this does not wait for the end.
    const done = () => { clearTimeout(timer); setTimeout(() => c.kill(), 5000).unref(); text && !wrong ? ok(text) : no(new Error(wrong || short(problem) || 'The AI gave no answer.')); };
    const timer = setTimeout(() => { wrong = 'It took too long.'; c.kill(); done(); }, seconds * 1000);
    lines(c.stdout, (j) => {
      for (const b of j.type === 'assistant' ? j.message.content : []) if (b.type === 'tool_use') status(b.name === 'WebFetch' && URL.canParse(b.input.url) ? `Reading ${new URL(b.input.url).hostname}` : 'Searching the web');
      if (j.type === 'result') j.is_error ? wrong = short(j.result ?? j.errors?.join(' '), 400) : text = j.result;
      if (j.item?.type === 'web_search') status('Searching the web');
      if (j.item?.type === 'agent_message') text = j.item.text;
      if (j.type === 'turn.failed') wrong = short(j.error?.message, 400);
      if (['result', 'turn.completed', 'turn.failed'].includes(j.type)) done();
    });
    c.stderr.setEncoding('utf8').on('data', (d) => { problem = (problem + d).slice(-400); });
    c.stdin.on('error', () => {});
    c.on('error', (e) => { problem = e.message; });
    c.on('exit', () => questions.delete(c));
    c.on('close', () => { questions.delete(c); done(); });
    c.stdin.end(kind === 'claude' ? prompt : `${system}\n\n${prompt}`);
  });
}
