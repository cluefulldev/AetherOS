// What Claude and Codex may do without asking, chosen in first-time setup and under Customize.
// Each choice becomes Claude's or Codex's own permissions for what Aether opens, so there is no second question.
import path from 'node:path';

export const PRESET = { edit: true, commands: false, web: true, send: false, delete: false, buy: false }; // true goes ahead, false asks first
// The words a connector's tool has in its name, and the commands that do the same. catch: other ways to write them, only used for asking.
const KINDS = {
  send: {
    words: ['send', 'reply', 'forward', 'post', 'publish', 'share', 'invite', 'tweet'],
    commands: ['git push *', 'gh pr create *', 'gh issue create *', 'gh release create *', 'npm publish *', 'vercel *', 'netlify deploy *'], catch: ['git * push', 'git * push *', 'gh * comment *'],
  },
  delete: {
    words: ['delete', 'remove', 'trash', 'destroy', 'purge', 'erase'],
    commands: ['rm *', 'rmdir *', 'Remove-Item *', 'del *'], catch: ['* rm *', '*\'rm *', '*"rm *', 'unlink *', 'trash *', 'ri *', 'rd *', 'erase *', 'find * -delete*', 'git clean *', 'git reset --hard*', 'gh * delete *'],
  },
  buy: { words: ['buy', 'purchase', 'pay', 'order', 'checkout', 'charge', 'subscribe', 'transfer'], commands: [], catch: [] },
};
const SHELLS = ['Bash', 'PowerShell'];
const inShells = (list) => SHELLS.flatMap((s) => list.map((c) => `${s}(${c})`));
const spellings = (w) => [w, w[0].toUpperCase() + w.slice(1), w.toUpperCase()];

// p: the choices, or null for whatever Claude is set to already.
export function claudeRules(p, cwd, home) {
  if (!p) return {};
  const allow = [], ask = [], up = path.relative(cwd, home); // '' in the home folder itself
  if (p.edit && (!up || up.startsWith('..') || path.isAbsolute(up))) allow.push('Edit(./**)'); // not in a folder that holds the whole home folder
  if (p.edit && !up) ask.push('Edit(~/.*)', 'Edit(~/.*/**)', 'Edit(~/Library/**)'); // keys and settings of other programs
  if (p.commands) allow.push(...SHELLS);
  if (p.web) allow.push('WebFetch', 'WebSearch');
  for (const [k, x] of Object.entries(KINDS)) {
    if (p[k]) allow.push(...inShells(x.commands));
    else ask.push(...inShells([...x.commands, ...x.catch]), ...x.words.flatMap(spellings).map((w) => `mcp__*__*${w}*`));
  }
  // In a terminal Claude normally starts in auto mode, where it decides by itself and “ask first” would not hold.
  return { permissions: { defaultMode: 'default', allow, ask } };
}
// Claude's rules cannot allow a tool by a word in its name across all connectors, so this answers instead.
// Without suggestions Claude asks because of a rule, and a rule always wins.
export function goesAhead(p, { tool_name: tool, permission_suggestions: rules }) {
  const name = /^mcp__.+?__(.+)$/.exec(tool)?.[1].toLowerCase(), kinds = name ? Object.keys(KINDS).filter((k) => KINDS[k].words.some((w) => name.includes(w))) : [];
  return !!p && !!rules?.length && kinds.length > 0 && kinds.every((k) => p[k]);
}
// Codex has no rule for each kind. Its sandbox keeps commands inside the folder and off the internet, or lets it only read.
// In a chat it cannot ask at all. The sandbox goes along with every message, because Codex goes back to reading only without it.
export const codexRules = (p, chat) => !p && !chat ? [] : ['-s', p && !p.edit ? 'read-only' : 'workspace-write', ...(chat ? [] : ['-a', 'on-request'])];
