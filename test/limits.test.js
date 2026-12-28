import test from 'node:test';
import assert from 'node:assert/strict';
import { claudeWindows, codexWindows } from '../lib/limits.js';

test('Claude plan limits, and nothing when there is no plan', () => {
  const a = claudeWindows({ subscription_type: 'max', rate_limits_available: true, rate_limits: { five_hour: { utilization: 41.6, resets_at: '2026-01-01T10:00:00Z' }, seven_day: { utilization: null, resets_at: null }, seven_day_opus: null, model_scoped: [{ display_name: 'Fable', utilization: 7, resets_at: null }] } });
  assert.deepEqual([a.plan, a.windows], ['max', [{ name: '5 hours', used: 42, resets: Date.parse('2026-01-01T10:00:00Z') }, { name: 'Fable this week', used: 7, resets: null }]]);
  for (const x of [undefined, {}, { rate_limits_available: false, rate_limits: null }, { rate_limits_available: true, rate_limits: {} }]) assert.equal(claudeWindows(x), null);
});
test('Codex plan limits leave out a window that has started again', () => {
  const limits = { plan_type: 'plus', primary: { used_percent: 12.4, window_minutes: 300, resets_at: 100 }, secondary: { used_percent: 60, window_minutes: 10080, resets_at: 5000 } };
  assert.deepEqual(codexWindows(limits, 9, 200_000), { plan: 'plus', windows: [{ name: 'This week', used: 60, resets: 5_000_000 }], at: 9 });
  assert.equal(codexWindows(limits, 9, 6_000_000), null);
  assert.equal(codexWindows(null, 0), null);
});
