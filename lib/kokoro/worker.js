// Turns text into speech with Kokoro, in its own thread so that the app stays quick.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parentPort, workerData as dir } from 'node:worker_threads';
import { Language } from './language-en-us.mjs';
import * as ort from './ort.wasm.min.mjs';
import { encodeAudio } from './utils.mjs';

// The numbers the model uses for each sound.
const SOUNDS = { $: 0, ';': 1, ':': 2, ',': 3, '.': 4, '!': 5, '?': 6, '—': 9, '…': 10, '"': 11, '(': 12, ')': 13, '“': 14, '”': 15, ' ': 16, A: 24, I: 25, O: 31, Q: 33, S: 35, T: 36, W: 39, Y: 41, ᵊ: 42, a: 43, b: 44, c: 45, d: 46, e: 47, f: 48, h: 50, i: 51, j: 52, k: 53, l: 54, m: 55, n: 56, o: 57, p: 58, q: 59, r: 60, s: 61, t: 62, u: 63, v: 64, w: 65, x: 66, y: 67, z: 68, ɑ: 69, ɐ: 70, ɒ: 71, æ: 72, ɔ: 76, ð: 81, ʤ: 82, ə: 83, ɛ: 86, ɜ: 87, ɡ: 92, ɪ: 102, ŋ: 112, θ: 119, ɹ: 123, ɾ: 125, ʃ: 131, ʧ: 133, ʊ: 135, ʌ: 138, ʒ: 147, ʔ: 148, ˈ: 156, ˌ: 157, ː: 158, ᵻ: 177 };
// Words the dictionary lacks, and small words it stresses too much.
const WORDS = { CODEX: 'kˈOdˌɛks', AETHER: 'ˈiθəɹ', OS: 'ˌOˈɛs', UI: 'jˌuˈI', IS: 'ɪz', TO: 'tə', YOU: 'ju', YOUR: 'jʊɹ' };
const LONGEST = 509, STYLE = 256;

ort.env.wasm.wasmPaths = { mjs: new URL('./ort-wasm-simd-threaded.mjs', import.meta.url).href };
ort.env.wasm.wasmBinary = fs.readFileSync(path.join(dir, 'runtime.wasm'));
ort.env.wasm.numThreads = Math.max(1, Math.min(4, os.availableParallelism() - 1));
const language = new Language();
await language.loadDictionary(path.join(dir, 'words.txt'));
for (const [word, sounds] of Object.entries(WORDS)) language.dictionary[word] = [...sounds];
const model = await ort.InferenceSession.create(fs.readFileSync(path.join(dir, 'model.onnx')), { executionProviders: ['wasm'] });

async function say(text, voice) {
  const ids = [...language.generate(text).phonemes.join('')].map((c) => SOUNDS[c]).filter((x) => x !== undefined).slice(0, LONGEST);
  if (ids.length < 2) throw new Error('Kokoro can only read English.');
  const styles = new Float32Array(new Uint8Array(fs.readFileSync(path.join(dir, `${voice}.bin`))).buffer);
  const { waveform } = await model.run({
    input_ids: new ort.Tensor('int64', BigInt64Array.from([0, ...ids, 0], BigInt), [1, ids.length + 2]),
    style: new ort.Tensor('float32', styles.slice(ids.length * STYLE, (ids.length + 1) * STYLE), [1, STYLE]),
    speed: new ort.Tensor('float32', [1], [1]),
  });
  return new Uint8Array(encodeAudio(waveform.data, 24000));
}
let line = Promise.resolve(); // one at a time
parentPort.on('message', ({ id, text, voice }) => {
  line = line.then(() => say(text, voice)).then((sound) => parentPort.postMessage({ id, sound }), (e) => parentPort.postMessage({ id, error: e.message }));
});
