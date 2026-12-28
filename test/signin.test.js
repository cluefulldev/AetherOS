import test from 'node:test';
import assert from 'node:assert/strict';
import { signIn } from '../lib/signin.js';

test('connecting installs only what is missing, and stops when that fails', () => {
  assert.deepEqual(signIn('claude', { installed: true }), ['/bin/bash', ['-c', 'claude auth login']]);
  assert.match(signIn('codex', { installed: false }).at(-1)[1], /^set -o pipefail; curl .*codex\/install\.sh \| .* && codex login$/);
  assert.equal(signIn('codex', { installed: true, key: true })[1][1], 'codex');
  assert.match(signIn('claude', { windows: true, installed: false, key: true })[1].at(-1), /install\.ps1 \| iex'; if \(\$LASTEXITCODE\) \{ exit 1 \}; claude auth login --console$/);
  assert.match(signIn('graphify', {})[1][1], /^set -o pipefail; .* && uv tool install graphifyy$/);
});
