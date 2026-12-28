// "Connect account": uses the Claude Code or Codex on this computer, or gets it, and lets it sign in by itself.
import { Terminal } from './xterm.mjs';
import { $, S, api, guard, launch, refresh } from './app.js';

export const AIS = {
  claude: { name: 'Claude', tool: 'Claude Code', plan: 'Open Claude Code’s own sign-in', paid: 'Use an API account instead',
    who: 'Use the same account as on claude.ai or in the Claude app. It works with a Pro, Max, Team or Enterprise plan.', free: 'The free Claude plan does not include Claude Code. With an API account from the Claude Console you pay for what you use.' },
  codex: { name: 'Codex', tool: 'Codex', plan: 'Open Codex’s own sign-in', paid: 'Use an API key instead',
    who: 'Use the same account as on chatgpt.com or in the ChatGPT app. It works with a Plus, Pro, Business, Edu or Enterprise plan.', free: 'Free ChatGPT accounts get little or no Codex. With an OpenAI API key you pay for what you use. Codex asks for the key itself.' },
};
const STATE = { on: 'Connected', off: 'Not connected', missing: 'Not connected', unknown: 'Installed' };

// The two rows with a button each, for Customize and for first-time setup.
export async function accounts(box, state) {
  state ??= await api('connections');
  if (!box.isConnected) return;
  box.innerHTML = Object.entries(AIS).map(([k, a]) => `<div class="row line"><i class="dot ${k}"></i><span>${a.name}</span><span class="dim push">${STATE[state[k]]}</span><button class="btn" data-account="${k}">${state[k] === 'on' ? 'Change account' : 'Connect account'}</button></div>`).join('');
  box.onclick = (e) => { const k = e.target.closest('[data-account]')?.dataset.account; if (k) connectAccount(k, state[k], () => accounts(box)); };
}

export async function connectAccount(kind, state, done = () => {}) {
  state ??= (await api('connections').catch(() => ({})))[kind];
  const a = AIS[kind], d = document.createElement('dialog');
  let id = null, ws = null;
  d.className = 'setup';
  d.innerHTML = `<div class="stack"><h1>Connect ${a.name}</h1><div class="stack" id="how"><p>${state === 'missing' ? `${a.tool} is not on this computer yet. Aether OS gets it from its maker first, then the sign-in page opens in your browser.` : state === 'on' ? `${a.tool} on this computer is signed in, and Aether OS uses it already. You can sign in with another account.` : `Aether OS uses the ${a.tool} that is on this computer. Its sign-in page opens in your browser.`}</p><p>${a.who}</p><p class="dim small">${a.free}</p>
    <div class="wrap"><button class="btn" data-pay="plan">${a.plan}</button><button data-pay="key">${a.paid}</button></div></div>
    <div id="signing" hidden><div class="term"></div></div><p id="now" role="status"></p><p class="dim small">You sign in on the page of ${kind === 'claude' ? 'Anthropic' : 'OpenAI'}. Aether OS never keeps your password or key.</p><div class="row"><button class="push" data-shut>Close</button></div></div>`;
  $('[data-shut]', d).onclick = () => d.close();
  d.onclose = guard(async () => { d.remove(); ws?.close(); if (id) await api('end', { id }); await refresh(); done(); });
  d.onclick = guard(async (e) => {
    const pay = e.target.closest('[data-pay]')?.dataset.pay;
    if ('open' in e.target.dataset) { d.close(); return launch({ kind }); }
    if (!pay || id) return;
    $('#how', d).hidden = true;
    $('#signing', d).hidden = false;
    $('#now', d).textContent = 'Follow the page that opens in your browser, then come back here.';
    const term = new Terminal({ windowsPty: S.windowsBuild ? { backend: 'conpty', buildNumber: S.windowsBuild } : undefined, allowTransparency: true, cols: 72, rows: 15, fontSize: 12.5, fontFamily: 'ui-monospace, "SF Mono", Menlo, "Cascadia Mono", Consolas, monospace', theme: { background: '#00000000', foreground: '#f3ede8', cursor: '#f0b48f' } });
    term.open($('.term', d));
    id = (await api('sessions', { kind: 'shell', connect: kind, pay })).id;
    if (!d.isConnected) return api('end', { id });
    ws = new WebSocket(`ws://${location.host}/ws?id=${id}`);
    ws.onopen = () => ws.send(JSON.stringify({ cols: term.cols, rows: term.rows }));
    ws.onmessage = (m) => term.write(m.data);
    term.onData((input) => ws.readyState === 1 && ws.send(JSON.stringify({ input })));
    term.focus();
    // The program may stay open after the sign-in, so ask it now and then instead of waiting for its end.
    const was = state;
    let left = false;
    while (d.isConnected) {
      await new Promise((ok) => { setTimeout(ok, 2500); });
      if (!d.isConnected) return;
      const s = (await api('sessions')).find((x) => x.id === id), now = (await api('connections'))[kind];
      left = !s || s.status === 'Ended';
      if (now === 'on' && (was !== 'on' || left)) { $('#now', d).innerHTML = `<b>${a.name} is connected.</b> ${[...document.querySelectorAll('dialog[open]')].some((x) => x !== d) ? '' : `<button class="btn" data-open>Open ${a.name}</button>`}`; return; }
      if (left) { $('#now', d).textContent = `That did not finish. The reason is in the box above. Close this and try again.`; return; }
    }
  });
  document.body.append(d);
  d.showModal();
}
