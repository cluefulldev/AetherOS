import assert from 'node:assert/strict';
import { test } from 'node:test';
import { LOOK, aiArgs, cleanLook, readLook } from '../lib/looks.js';

test('a look takes known values only and keeps the rest', () => {
  const k = cleanLook({ a: '#ABCDEF', b: 'red; background: url(x)', size: 900, font: 'Comic', ground: '../../secret.jpg', tools: { mic: false, evil: true }, prompts: [{ name: '', text: ' Hi ' }, { text: '' }, null], ai: { model: '--dangerous', effort: 'high' } });
  assert.deepEqual([k.a, k.b, k.size, k.font, k.ground, k.tools.mic, k.tools.evil, k.ai.model, k.ai.effort], ['#abcdef', LOOK.b, 22, 'system', 'colors', false, undefined, '', 'high']);
  assert.deepEqual(k.prompts, [{ name: 'Hi', text: 'Hi', send: true }]);
  assert.deepEqual(cleanLook({}, k), k);
  assert.equal(cleanLook({ ground: 'cole' }, { ...LOOK, ground: 'mist' }).ground, 'colors');
});
test('an answer in words becomes a look, or says so', () => {
  assert.equal(readLook('Here: {"style":"cards"} done', LOOK).style, 'cards');
  assert.throws(() => readLook('sorry', LOOK), /other words/);
});
test('the AI starts with the chosen model, effort and personality', () => {
  const ai = { model: 'opus', effort: 'max', personality: 'Be "brief"' };
  assert.deepEqual(aiArgs('claude', ai, ['--append-system-prompt', 'Skill']), ['--append-system-prompt', 'Skill\n\nBe "brief"', '--model', 'opus', '--effort', 'max']);
  assert.deepEqual(aiArgs('codex', ai), ['-m', 'opus', '-c', 'model_reasoning_effort="xhigh"', '-c', 'developer_instructions="Be \\"brief\\""']);
  assert.deepEqual(aiArgs('claude', LOOK.ai), []);
  assert.deepEqual(aiArgs('codex', { personality: 'B' }, aiArgs('codex', { personality: 'A "x"' })), ['-c', `developer_instructions=${JSON.stringify('A "x"\n\nB')}`]);
});
