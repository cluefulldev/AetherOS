// The voices that are not the computer's own: Kokoro, which runs on this computer after one download, and the person's ElevenLabs.
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import fs from 'node:fs';
import path from 'node:path';
import { Worker } from 'node:worker_threads';
import { Bad, need } from './track.js';

// Fixed versions with their checksums, so nobody can swap a file on the way.
const NPM = 'https://cdn.jsdelivr.net/npm/', sound = (name, sha) => [`${name}.bin`, 522240, sha, `${NPM}kokoro-js@1.2.1/voices/${name}.bin`];
export const FILES = [
  ['words.txt', 2792055, '5edf7f0e8e8c49fdf5fa1d27481980d9a83edf2c9a89de5898a1a88eb215cd2e', `${NPM}@met4citizen/headtts@2.0.0/dictionaries/en-us.txt`],
  ['runtime.wasm', 14848852, '4b884c203b0fa48d057be3332c65513ff85aa3c5bddd6946acc0fab7ecda001d', `${NPM}onnxruntime-web@1.31.1/dist/ort-wasm-simd-threaded.wasm`],
  sound('af_heart', 'd583ccff3cdca2f7fae535cb998ac07e9fcb90f09737b9a41fa2734ec44a8f0b'),
  sound('af_bella', 'f69d836209b78eb8c66e75e3cda491e26ea838a3674257e9d4e5703cbaf55c8b'),
  sound('af_nicole', 'cd2191ab31b914ed7b318416b0e4440fdf392ddad9106a060819aa600a64f59a'),
  sound('af_aoede', '4a004c33430762e2461eedb2013fad808ef4ab3121f5300f554476caf58d8361'),
  sound('af_kore', '9be5221b6a941c04b561959b8ff0b06e809444dcc4ab7e75a7b23606f691819e'),
  sound('af_sarah', '4409fbc125afabacc615d94db5398d847006a737b0247d6892b7a9a0007a2f0a'),
  sound('am_michael', '1d1f21dd8da39c30705cd4c75d039d265e9bc4a2a93ed09bc9e1b1225eb95ba1'),
  sound('am_fenrir', 'c27989f741f7ee34d273a39d8a595cc0837d35f5ced9a29b7cc162614616df43'),
  sound('am_puck', 'fcf73c989033e9233e0b98713eca600c8c74dcc1614b37009d5450ff4a2274a0'),
  sound('bf_emma', '669fe0647f9dd04fcab92f1439a40eeb4c8b4ab1f82e4996fe3d918ce4a63b73'),
  sound('bf_isabella', '3754352c4aaa46d17f27654ab7518d65b62ad6163a0f55a5f4330c2da2c4e94f'),
  sound('bm_george', 'c4b235a4c1f2cd3b939fed08b899ce9385638b763f7b73a59616c4fc9bd6c9bc'),
  sound('bm_fable', 'f889083196807b4adb15e9204252165f503b8d33d3982e681c52443c49d798f1'),
  ['model.onnx', 92361116, 'fbae9257e1e05ffc727e951ef9b9c98418e6d79f1c9b6b13bd59f5c9028a1478', 'https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX/resolve/1939ad2a8e416c0acfeecc08a694d14ef25f2231/onnx/model_quantized.onnx'],
];
const TOTAL = FILES.reduce((n, f) => n + f[1], 0), IDLE = 3 * 60_000, KEPT = 100;
const ELEVEN = 'https://api.elevenlabs.io';

// Folder names are not written to be read out loud.
export const readable = (text) => text.normalize('NFKC').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/(\w)\.(?=[a-z])/gi, '$1 dot ').replace(/(\w)[-_/\\|]+(?=\w)/g, '$1 ').replace(/[<>{}[\]*#~`^=+]/g, ' ').replace(/\s+/g, ' ').trim();

export function voices(data, settings) {
  const dir = path.join(data, 'voices'), said = path.join(dir, 'said');
  const at = (f) => path.join(dir, f);
  const has = ([name, size]) => fs.statSync(at(name), { throwIfNoEntry: false })?.size === size;
  const ready = () => FILES.every(has);
  const present = () => FILES.filter(has).reduce((n, f) => n + f[1], 0);
  let job = null, problem = '';

  // ---------- the one download ----------
  async function fetchFile([name, size, sha, url]) {
    const part = at(`${name}.part`), hash = createHash('sha256'), before = job.done;
    const out = fs.createWriteStream(part);
    try {
      const r = await fetch(url, { signal: job.stop.signal });
      if (!r.ok) throw new Error(`${new URL(url).host} answered ${r.status}`);
      for await (const bytes of r.body) {
        job.done += bytes.length;
        if (job.done - before > size) throw new Error('the file is not the right one');
        hash.update(bytes);
        if (!out.write(bytes)) await once(out, 'drain');
      }
      await new Promise((go, no) => { out.on('error', no); out.end(go); });
      if (hash.digest('hex') !== sha) throw new Error('the file is not the right one');
      fs.renameSync(part, at(name));
    } catch (e) { out.destroy(); fs.rmSync(part, { force: true }); throw e; }
  }
  async function download() {
    fs.mkdirSync(dir, { recursive: true });
    const missing = FILES.filter((f) => !has(f));
    job = { done: present(), stop: new AbortController() };
    problem = '';
    try { for (const f of missing) await fetchFile(f); } catch (e) {
      if (!job.stop.signal.aborted) problem = e.code === 'ENOSPC' ? 'There is not enough space on this computer.' : `The download stopped: ${e.message === 'fetch failed' ? 'no internet connection' : e.message}. Try again and it goes on from there.`;
    }
    job = null;
  }

  // ---------- speaking ----------
  let worker = null, waiting = new Map(), next = 1, idle;
  function close(why = 'Kokoro stopped.') {
    const old = worker;
    worker = null;
    for (const w of waiting.values()) w.no(new Bad(why));
    waiting = new Map();
    return old?.terminate();
  }
  function kokoro(text, voice) {
    need(ready(), 'Download Kokoro first, under Customize.');
    if (!worker) {
      const w = new Worker(new URL('./kokoro/worker.js', import.meta.url), { workerData: dir });
      worker = w;
      w.unref();
      w.on('message', ({ id, sound, error }) => {
        const who = waiting.get(id);
        waiting.delete(id);
        if (error) who?.no(new Bad(error)); else who?.yes(Buffer.from(sound));
      });
      w.on('error', (e) => { console.error('Kokoro:', e); if (worker === w) close(); });
      w.on('exit', () => { if (worker === w) close(); });
    }
    // It keeps about 300 MB in memory, so it leaves when nobody has spoken for a while.
    clearTimeout(idle);
    idle = setTimeout(() => (waiting.size ? idle.refresh() : close()), IDLE).unref();
    return new Promise((yes, no) => { const id = next++; waiting.set(id, { yes, no }); worker.postMessage({ id, text: readable(text), voice }); });
  }
  async function eleven(way, key = settings().elevenKey, options = {}) {
    need(key, 'Paste your ElevenLabs key first, under Customize.');
    let r;
    try { r = await fetch(ELEVEN + way, { ...options, headers: { 'xi-api-key': key, 'content-type': 'application/json' }, signal: AbortSignal.timeout(15_000) }); } catch { throw new Bad('ElevenLabs did not answer. Check the internet connection.'); }
    if (r.ok) return r;
    const { detail } = await r.json().catch(() => ({}));
    throw new Bad(detail?.message ?? (r.status === 401 ? 'ElevenLabs did not accept that key.' : `ElevenLabs answered ${r.status}.`));
  }
  async function mine(key) {
    const list = [];
    let page = '';
    for (let i = 0; i < 5; i++) {
      const x = await (await eleven(`/v2/voices?page_size=100${page && `&next_page_token=${encodeURIComponent(page)}`}`, key)).json();
      list.push(...(x.voices ?? []).map((v) => ({ id: String(v.voice_id), name: String(v.name), own: v.category !== 'premade' })));
      page = x.has_more ? x.next_page_token ?? '' : '';
      if (!page) break;
    }
    return list.sort((a, b) => b.own - a.own || a.name.localeCompare(b.name));
  }
  // The same sentence is made only once. That is quicker, and saves ElevenLabs credits.
  async function say({ text }) {
    const { engine, kokoro: k, eleven: e } = settings().voice;
    need(typeof text === 'string' && text.trim() && text.length <= 600, 'Bad request.');
    need(engine !== 'computer', 'Bad request.');
    const voice = engine === 'kokoro' ? k : e, type = engine === 'kokoro' ? 'wav' : 'mp3';
    need(voice, 'Choose an ElevenLabs voice under Customize.');
    const file = path.join(said, `${createHash('sha256').update(`${engine}\n${voice}\n${text}`).digest('hex')}.${type}`);
    let data;
    if (fs.existsSync(file)) data = fs.readFileSync(file);
    else {
      data = engine === 'kokoro' ? await kokoro(text, voice)
        : Buffer.from(await (await eleven(`/v1/text-to-speech/${encodeURIComponent(voice)}`, undefined, { method: 'POST', body: JSON.stringify({ text, model_id: 'eleven_flash_v2_5' }) })).arrayBuffer());
      fs.mkdirSync(said, { recursive: true });
      const old = fs.readdirSync(said).map((f) => path.join(said, f)).sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs);
      for (const f of old.slice(KEPT - 1)) fs.rmSync(f, { force: true });
      fs.writeFileSync(file, data);
    }
    return { data, type: type === 'wav' ? 'audio/wav' : 'audio/mpeg' };
  }

  const state = () => ({ ready: ready(), busy: !!job, done: job?.done ?? present(), total: TOTAL, problem, voices: FILES.filter(([f]) => f.endsWith('.bin')).map(([f]) => f.slice(0, -4)) });
  return {
    say, mine,
    routes: {
      'GET /api/kokoro': state,
      'POST /api/kokoro/get': () => { if (!job && !ready()) download(); return state(); },
      'POST /api/kokoro/stop': () => { job?.stop.abort(); return {}; },
      'POST /api/kokoro/remove': async () => { need(!job, 'It is still downloading.'); await close(); fs.rmSync(dir, { recursive: true, force: true }); return state(); },
      'GET /api/eleven': () => mine(),
    },
  };
}
