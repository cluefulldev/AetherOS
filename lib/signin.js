// The command for "Connect account". It installs the official Claude Code or Codex if there is none, then starts the
// program's own sign-in. The person sees it in a terminal, and Aether OS never touches the account or a key.
const INSTALL = {
  claude: ['curl -fsSL https://claude.ai/install.sh | bash', 'irm https://claude.ai/install.ps1 | iex'],
  codex: ['curl -fsSL https://chatgpt.com/codex/install.sh | CODEX_NON_INTERACTIVE=1 sh', '$env:CODEX_NON_INTERACTIVE = 1; irm https://chatgpt.com/codex/install.ps1 | iex'],
};
// Graphify comes from PyPI, where it is called graphifyy, through uv, which also brings the Python it needs.
const GRAPHIFY = [
  '{ command -v uv >/dev/null || curl -LsSf https://astral.sh/uv/install.sh | sh; } && uv tool install graphifyy',
  "if (-not (Get-Command uv -ErrorAction SilentlyContinue)) { powershell -NoProfile -ExecutionPolicy Bypass -Command 'irm https://astral.sh/uv/install.ps1 | iex' }; uv tool install graphifyy",
];
// Codex asks for a key on its own first screen, so for a key it is started without a command.
const SIGN_IN = { claude: ['claude auth login', 'claude auth login --console'], codex: ['codex login', 'codex'] };

export function signIn(kind, { windows, installed, key }) {
  if (kind === 'graphify') return windows ? ['powershell', ['-NoLogo', '-ExecutionPolicy', 'Bypass', '-Command', GRAPHIFY[1]]] : ['/bin/bash', ['-c', `set -o pipefail; ${GRAPHIFY[0]}`]];
  const go = SIGN_IN[kind][key ? 1 : 0], install = INSTALL[kind][windows ? 1 : 0];
  // In a PowerShell of its own, so an installer that ends itself does not end the sign-in too.
  if (windows) return ['powershell', ['-NoLogo', '-ExecutionPolicy', 'Bypass', '-Command', installed ? go : `powershell -NoProfile -ExecutionPolicy Bypass -Command '${install}'; if ($LASTEXITCODE) { exit 1 }; ${go}`]];
  return ['/bin/bash', ['-c', installed ? go : `set -o pipefail; ${install} && ${go}`]];
}
