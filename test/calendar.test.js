process.env.TZ = 'America/New_York';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import ICAL from 'ical.js';
import { calendar, icsEvents, linkUrl } from '../lib/calendar.js';

const ics = (...events) => ['BEGIN:VCALENDAR', 'VERSION:2.0', 'X-WR-CALNAME:Sample', 'BEGIN:VTIMEZONE', 'TZID:America/Los_Angeles', 'BEGIN:DAYLIGHT', 'TZOFFSETFROM:-0800', 'TZOFFSETTO:-0700', 'DTSTART:19700308T020000', 'RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=2SU', 'END:DAYLIGHT', 'BEGIN:STANDARD', 'TZOFFSETFROM:-0700', 'TZOFFSETTO:-0800', 'DTSTART:19701101T020000', 'RRULE:FREQ=YEARLY;BYMONTH=11;BYDAY=1SU', 'END:STANDARD', 'END:VTIMEZONE', ...events.flatMap((e) => ['BEGIN:VEVENT', ...e, 'END:VEVENT']), 'END:VCALENDAR'].join('\r\n');
const utc = (s) => Date.parse(`${s}Z`);

test('repeating events keep their local hour, skip removed days and follow changed ones', () => {
  const text = ics(
    ['UID:a', 'SUMMARY:Stand-up', 'DTSTART;TZID=America/Los_Angeles:20260302T090000', 'DTEND;TZID=America/Los_Angeles:20260302T093000', 'RRULE:FREQ=WEEKLY', 'EXDATE;TZID=America/Los_Angeles:20260316T090000'],
    ['UID:a', 'SUMMARY:Stand-up, later', 'RECURRENCE-ID;TZID=America/Los_Angeles:20260323T090000', 'DTSTART;TZID=America/Los_Angeles:20260324T110000', 'DTEND;TZID=America/Los_Angeles:20260324T113000'],
    ['UID:b', 'SUMMARY:Holiday', 'DTSTART;VALUE=DATE:20260310', 'DTEND;VALUE=DATE:20260312'],
    ['UID:c', 'SUMMARY:Called off', 'STATUS:CANCELLED', 'DTSTART:20260310T100000Z'],
  );
  const got = icsEvents(text, utc('2026-03-01T00:00'), utc('2026-04-01T00:00'));
  assert.deepEqual(got.filter((e) => !e.allDay).map((e) => [e.title, new Date(e.start).toISOString().slice(0, 16)]), [
    ['Stand-up', '2026-03-02T17:00'], ['Stand-up', '2026-03-09T16:00'], ['Stand-up, later', '2026-03-24T18:00'], ['Stand-up', '2026-03-30T16:00'],
  ]);
  assert.deepEqual(got.filter((e) => e.allDay).map((e) => [e.title, e.start, e.end]), [['Holiday', '2026-03-10', '2026-03-12']]);
});

test('a link is read, a change is handed to the AI and stays pending until the calendar shows it', async (t) => {
  let text = ics(['UID:x', 'SUMMARY:Lunch', 'DTSTART:20260302T170000Z', 'DTEND:20260302T180000Z']);
  t.mock.method(globalThis, 'fetch', async () => new Response(text));
  const asked = [], data = {}, c = calendar({ data, save() {}, helper: null, announce() {}, ask: async (title, words) => { asked.push(words); return { id: 's' }; } }), r = c.routes;
  assert.equal(linkUrl('webcal://x.test/a.ics'), 'https://x.test/a.ics');
  assert.throws(() => linkUrl('file:///etc/passwd'), /private address/);
  await r['POST /api/calendar/link']({ url: 'https://x.test/secret-token.ics' });
  const q = new URLSearchParams({ from: utc('2026-03-01T00:00'), to: utc('2026-03-08T00:00') });
  let v = await r['GET /api/calendar'](null, q);
  assert.deepEqual([v.calendars[0].name, v.events.map((e) => e.title)], ['Sample', ['Lunch']]);
  assert.ok(!JSON.stringify(v).includes('secret-token'));
  // Looking again does not read the whole calendar again.
  const parse = t.mock.method(ICAL, 'parse');
  assert.deepEqual((await r['GET /api/calendar'](null, q)).events, v.events);
  assert.equal(parse.mock.callCount(), 0);
  await r['POST /api/calendar/save']({ cal: v.calendars[0].id, title: 'Call', start: utc('2026-03-03T15:00'), end: utc('2026-03-03T15:30') });
  assert.match(asked[0], /Add this event: .*Call.*2026-03-03 10:00/);
  await r['POST /api/calendar/remove']({ was: v.events[0] });
  await r['POST /api/calendar/again']();
  assert.equal((await r['GET /api/calendar'](null, q)).pending.length, 2);
  text = ics(['UID:y', 'SUMMARY:call', 'DTSTART:20260303T150000Z', 'DTEND:20260303T153000Z']);
  await new Promise((go) => setTimeout(go, 5));
  await r['POST /api/calendar/again']();
  assert.deepEqual((await r['GET /api/calendar'](null, q)).pending, []);
  await assert.rejects(async () => r['POST /api/calendar/save']({ title: 'x', start: 5, end: 1 }), /after the start/);
});

test('on a Mac it writes straight into the calendar, and says when something starts', { skip: process.platform === 'win32' }, async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cal-')), helper = path.join(dir, 'calendar');
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const start = Date.now() + 5 * 60_000;
  fs.writeFileSync(helper, `#!${process.execPath}\nconst a=process.argv.slice(2);require('fs').appendFileSync(${JSON.stringify(path.join(dir, 'log'))},JSON.stringify(a)+'\\n');console.log(JSON.stringify(a[0]==='ask'?{state:'on'}:a[0]==='list'?{calendars:[{id:'w',name:'Work',color:'#fff',edit:true}],events:[{id:'1',cal:'w',title:'Demo',start:${start},end:${start + 1},allDay:false,place:'',notes:'',url:'',repeats:false}]}:{ok:true}))`, { mode: 0o755 });
  const said = [], c = calendar({ data: {}, save() {}, helper, announce: (a) => said.push(a), ask: () => assert.fail('no AI needed') }), r = c.routes;
  await r['POST /api/calendar/mac']({ on: true });
  const v = await r['GET /api/calendar'](null, new URLSearchParams({ from: start - 1000, to: start + 1000 }));
  assert.equal(v.calendars[0].name, 'Work');
  await r['POST /api/calendar/save']({ was: v.events[0], title: "Demo's day", start, end: start + 60_000 });
  const last = JSON.parse(fs.readFileSync(path.join(dir, 'log'), 'utf8').trim().split('\n').at(-1));
  assert.deepEqual([last[0], JSON.parse(last[1]).title, JSON.parse(last[1]).at], ['change', "Demo's day", start]);
  await c.headsUp();
  await c.headsUp();
  assert.deepEqual(said, [{ type: 'event', name: 'Demo', minutes: '5' }]);
});
