// How much of a plan is used. Claude Code and Codex know this themselves; Aether never sees a sign-in or asks a service.
import { spawn } from 'node:child_process';
import { StringDecoder } from 'node:string_decoder';

const NAMES = { five_hour: '5 hours', seven_day: 'This week', seven_day_opus: 'Opus this week', seven_day_sonnet: 'Sonnet this week' };
const number = (x) => Number.isFinite(x) && x >= 0 ? Math.round(x) : null;

// Claude Code's own answer to "get_usage", the data behind its /usage command. It sends no message and costs nothing.
export function claudeWindows(answer) {
  const r = answer?.rate_limits;
  if (!answer?.rate_limits_available || !r) return null;
  const list = [...Object.entries(NAMES).map(([k, name]) => [name, r[k]]), ...(Array.isArray(r.model_scoped) ? r.model_scoped.map((m) => [`${m.display_name ?? 'One model'} this week`, m]) : [])];
  const windows = list.flatMap(([name, w]) => { const used = number(w?.utilization); return used === null ? [] : [{ name, used, resets: Date.parse(w.resets_at) || null }]; });
  return windows.length ? { plan: answer.subscription_type, windows: [...new Map(windows.map((w) => [w.name, w])).values()], at: Date.now() } : null;
}
// shortcut: Anthropic calls this question experimental, so an answer in a new shape shows no limits until this is updated
export function askClaude({ bin, env, cwd }) {
  return new Promise((ok) => {
    const c = spawn(bin[0], [...bin.slice(1), '-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose', '--strict-mcp-config', '--no-session-persistence', '--settings', '{"disableAllHooks":true}'], { cwd, env, windowsHide: true });
    const words = new StringDecoder('utf8'), end = (x) => { clearTimeout(timer); c.kill(); ok(x); };
    const timer = setTimeout(() => end(null), 20_000);
    let rest = '';
    c.stdout.on('data', (d) => {
      const all = (rest + words.write(d)).split('\n');
      rest = all.pop();
      for (const l of all) try { const j = JSON.parse(l); if (j.type === 'control_response') end(claudeWindows(j.response?.response)); } catch { /* not for us */ }
    });
    c.stderr.resume();
    c.stdin.on('error', () => {});
    c.on('error', () => end(null));
    c.on('close', () => end(null));
    c.stdin.write(`${JSON.stringify({ type: 'control_request', request_id: 'limits', request: { subtype: 'get_usage', skip_behaviors: true } })}\n`);
  });
}

// Codex writes its limits in its log after every answer. A window that has started again since then is unknown, so it is left out.
export function codexWindows(limits, at, now = Date.now()) {
  const name = (m) => m === 300 ? '5 hours' : m === 10_080 ? 'This week' : m >= 1440 ? `${Math.round(m / 1440)} days` : m >= 60 ? `${Math.round(m / 60)} hours` : 'This window';
  const windows = [limits?.primary, limits?.secondary].flatMap((w) => { const used = number(w?.used_percent), resets = w?.resets_at ? w.resets_at * 1000 : null; return used === null || (resets && resets < now) ? [] : [{ name: name(w.window_minutes), used, resets }]; });
  return windows.length ? { plan: limits.plan_type ?? null, windows, at } : null;
}
