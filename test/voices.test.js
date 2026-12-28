import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { readable, voices } from '../lib/voices.js';

test('names are made easy to read out loud', () => {
  assert.equal(readable('Claude is finished in my-cool_appV2.'), 'Claude is finished in my cool app V2.');
  assert.equal(readable('Codex needs your input in next.js.'), 'Codex needs your input in next dot js.');
  assert.equal(readable("You don't need to do anything."), "You don't need to do anything.");
});

test('a changed file is refused, and ElevenLabs says each sentence once', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'voices-')), asked = [];
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const settings = { elevenKey: 'k', voice: { engine: 'kokoro', kokoro: 'af_heart', eleven: 'abc' } };
  const v = voices(dir, () => settings);
  t.mock.method(globalThis, 'fetch', async (url, o) => {
    asked.push([String(url), o.headers?.['xi-api-key']]);
    if (String(url).includes('/v2/voices')) return o.headers['xi-api-key'] === 'k' ? Response.json({ voices: [{ voice_id: 'p', name: 'Ann', category: 'premade' }, { voice_id: 'abc', name: 'Me', category: 'cloned' }] }) : Response.json({ detail: { message: 'Invalid API key' } }, { status: 401 });
    return new Response('not the real file');
  });
  await assert.rejects(v.say({ text: 'Hi' }), /Download Kokoro/);
  v.routes['POST /api/kokoro/get']();
  while (v.routes['GET /api/kokoro']().busy) await new Promise((r) => setTimeout(r, 10));
  const now = v.routes['GET /api/kokoro']();
  assert.equal(now.ready, false);
  assert.match(now.problem, /not the right one/);
  assert.deepEqual(fs.readdirSync(path.join(dir, 'voices')), []);
  assert.equal(asked[0][1], undefined);

  assert.deepEqual((await v.mine()).map((x) => x.name), ['Me', 'Ann']);
  await assert.rejects(v.mine('wrong'), /Invalid API key/);
  settings.voice.engine = 'elevenlabs';
  asked.length = 0;
  assert.equal((await v.say({ text: 'Done' })).type, 'audio/mpeg');
  await v.say({ text: 'Done' });
  assert.equal(asked.length, 1);
  assert.match(asked[0][0], /text-to-speech\/abc$/);
});

test('the real Kokoro speaks', { skip: !process.env.REAL_VOICE, timeout: 300_000 }, async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'voices-'));
  const v = voices(dir, () => ({ voice: { engine: 'kokoro', kokoro: 'af_heart' } }));
  t.after(() => v.routes['POST /api/kokoro/remove']());
  v.routes['POST /api/kokoro/get']();
  while (v.routes['GET /api/kokoro']().busy) await new Promise((r) => setTimeout(r, 200));
  assert.equal(v.routes['GET /api/kokoro']().problem, '');
  for (const text of ['Claude is finished in my website.', 'Codex needs your input in my website.']) {
    const start = Date.now(), { data } = await v.say({ text });
    const seconds = (data.length - 44) / 48000;
    console.log(`${seconds.toFixed(1)} s of speech in ${Date.now() - start} ms`);
    assert.ok(seconds > 1 && seconds < 8);
  }
});
