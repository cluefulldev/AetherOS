// Dictation: the Mac app listens with a small program of its own. Browsers use their own speech recognition.
import { S, api, store } from './app.js';

const LANG = navigator.language || 'en-US';
// Starts to listen. words(text) gets everything said so far, done(problem) comes once at the end. Returns a function that stops.
export async function listenTo(words, done) {
  if (S.ears) return onMac(words, done);
  const Ears = window.SpeechRecognition ?? window.webkitSpeechRecognition;
  if (!Ears) throw new Error('This browser cannot listen. The Mac app, Chrome and Edge can.');
  const want = { langs: [LANG], processLocally: true };
  let here = await Ears.available?.(want).catch(() => '') ?? '';
  if (['downloadable', 'downloading'].includes(here) && await Ears.install(want).catch(() => false)) here = 'available';
  if (here !== 'available' && !store.get('ears-online', false)) {
    store.set('ears-online', true);
    throw new Error('Your browser sends what you say to its maker to write it down. If that is fine with you, press the microphone again.');
  }
  const ears = new Ears();
  let said = '', problem = '';
  Object.assign(ears, { lang: LANG, continuous: true, interimResults: true, ...(here === 'available' && { processLocally: true }) });
  ears.onresult = (e) => { said = [...e.results].map((r) => r[0].transcript.trim()).join(' '); words(said); };
  ears.onerror = (e) => { problem = { 'not-allowed': 'The browser may not use the microphone. Allow it next to the address.', 'audio-capture': 'No microphone was found.', network: 'The browser could not reach its speech service.', 'no-speech': '' }[e.error] ?? (e.error === 'aborted' ? '' : `The browser stopped listening (${e.error}).`); };
  ears.onend = () => done(problem);
  ears.start();
  return () => ears.stop();
}
async function onMac(words, done) {
  let over = false;
  await api('dictate/start', { lang: LANG });
  const end = (x) => { if (over) return; over = true; clearInterval(timer); if (x.text) words(x.text); done(x.problem); };
  const timer = setInterval(async () => {
    try { const x = await api('dictate'); if (over) return; if (x.text) words(x.text); if (x.state === 'off') end(x); } catch (e) { end({ problem: e.message }); }
  }, 250);
  return () => { clearInterval(timer); api('dictate/stop', {}).then(end, (e) => end({ problem: e.message })); };
}
