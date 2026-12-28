// Turns speech into text on this Mac with a small program that comes with the Mac app. The sound never leaves the computer.
import { spawn } from 'node:child_process';
import { need } from './track.js';

const LANG = /^[a-z]{2,3}(-[A-Za-z0-9]{2,8}){0,2}$/;
export function dictation(helper) {
  let now = null; // { child, text, state, problem }
  const news = () => now ? { state: now.state, text: now.text, problem: now.problem } : { state: 'off', text: '', problem: '' };
  return {
    here: !!helper,
    end: () => now?.child.kill(),
    routes: {
      'POST /api/dictate/start': ({ lang = 'en-US' }) => {
        need(helper, 'Dictation needs the Mac app or a browser that can listen.');
        need(LANG.test(lang), 'Bad request.');
        if (now) { now.stopped = true; now.child.kill(); }
        const child = spawn(helper, ['listen', lang], { stdio: ['pipe', 'pipe', 'ignore'] }), mine = now = { child, text: '', state: 'starting', problem: '' };
        let rest = '';
        child.stdout.setEncoding('utf8').on('data', (d) => {
          const lines = (rest + d).split('\n');
          rest = lines.pop();
          for (const l of lines) {
            let x;
            try { x = JSON.parse(l); } catch { continue; }
            if (x.error) mine.problem = x.error;
            if (x.ready) mine.state = 'listening';
            if (typeof x.text === 'string') mine.text = x.text;
          }
        });
        child.stdin.on('error', () => {});
        child.on('error', (e) => { mine.problem = e.message; mine.state = 'off'; });
        child.on('close', () => { if (mine.state === 'starting' && !mine.stopped) mine.problem ||= 'Dictation could not start on this Mac.'; mine.state = 'off'; });
        return news();
      },
      'GET /api/dictate': news,
      // The last words come a moment after the microphone is off.
      'POST /api/dictate/stop': async () => {
        const mine = now;
        if (!mine) return news();
        mine.stopped = true;
        mine.child.stdin.end();
        for (let i = 0; i < 30 && mine.state !== 'off'; i++) await new Promise((r) => setTimeout(r, 100));
        mine.child.kill();
        if (now === mine) now = null;
        return { state: 'off', text: mine.text, problem: mine.problem };
      },
    },
  };
}
