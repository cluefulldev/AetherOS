// Starts the app the way a person does and checks that terminals, Claude and Codex really work.
const { spawn, execSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const assert = require('node:assert/strict');
const { chromium } = require(path.resolve(process.argv[2]));
const WIN = process.platform === 'win32', MAC = process.platform === 'darwin';
const url = 'http://localhost:4747/';

(async () => {
  fs.mkdirSync('screens', { recursive: true });
  const log = fs.openSync('screens/app.log', 'w');
  const env = { ...process.env, NO_OPEN: '1' };
  const app = WIN ? spawn('cmd.exe', ['/c', 'Start Aether OS.bat'], { env, stdio: ['ignore', log, log] })
    : spawn('./Start Aether OS.command', { env, stdio: ['ignore', log, log] });
  const failures = [];
  let browser;
  try {
    for (let i = 0; ; i++) {
      if (await fetch(url).then((r) => r.ok, () => false)) break;
      assert.ok(i < 120, `The app did not start:\n${fs.readFileSync('screens/app.log', 'utf8')}`);
      await new Promise((r) => setTimeout(r, 1000));
    }
    browser = await chromium.launch({ channel: process.env.CHANNEL ?? 'chrome' });
    const page = await browser.newPage({ viewport: { width: 1440, height: 860 } });
    page.setDefaultTimeout(15000);
    page.on('pageerror', (e) => failures.push(`page error: ${e}`));
    await page.goto(fs.readFileSync('screens/app.log', 'utf8').match(/http:\S+ticket=\w+/)[0]);
    await page.waitForSelector('dialog.setup');
    await page.click('#skip');
    await page.click('.tour [data-do=end]');
    await page.waitForSelector('dialog', { state: 'detached' });
    await page.click('[data-go=build]');
    const shows = (text) => page.waitForFunction((t) => document.querySelector('.card.on .xterm-rows')?.innerText.replaceAll('\u00a0', ' ').includes(t), text, { timeout: 30000 });
    const check = async (name, fn) => {
      try { await fn(); console.log('ok  ', name); } catch (e) { failures.push(name); console.log('FAIL', name, e.message.split('\n')[0], '\n', await page.locator('.card.on .xterm-rows').innerText().catch(() => '(no card)')); }
      await page.screenshot({ path: `screens/${name.replace(/\W+/g, '-')}.png` });
    };
    const open = async (kind) => { const n = await page.locator('.card').count(); await page.click(`[data-kind=${kind}]`); await page.locator('.card').nth(n).waitFor(); };

    await check('shell runs what is typed', async () => {
      await open('shell');
      await page.waitForTimeout(WIN ? 5000 : 1500);
      await page.keyboard.type(WIN ? 'echo "sum$(40+2)"\n' : 'echo sum$((40+2))\n');
      await shows('sum42');
    });
    await check('Control C stops a program', async () => {
      await page.keyboard.type(WIN ? 'Start-Sleep 60\n' : 'sleep 60\n');
      await page.waitForTimeout(1000);
      await page.keyboard.press('Control+c');
      await page.waitForTimeout(500);
      await page.keyboard.type(WIN ? 'echo "stop$(1+1)"\n' : 'echo stop$((1+1))\n');
      await shows('stop2');
    });
    await check('expanding resizes the terminal', async () => {
      await page.click('.card.on [data-full]');
      await page.waitForTimeout(700);
      await page.keyboard.type(WIN ? 'echo "wide$($Host.UI.RawUI.WindowSize.Width -gt 100)"\n' : '[ $(tput cols) -gt 100 ] && echo wideTru$((0))e\n');
      await shows(WIN ? 'wideTrue' : 'wideTru0e');
      await page.click('.card.on [data-full]');
    });
    await check('a page reload keeps the terminal', async () => {
      await page.reload();
      await page.click('.sess');
      await shows('sum42');
    });
    await check('Claude opens', async () => { await open('claude'); await shows('Claude Code'); });
    await check('Codex opens', async () => { await open('codex'); await page.waitForFunction(() => /codex/i.test(document.querySelector('.card.on .xterm-rows')?.innerText), null, { timeout: 30000 }); });
    await check('Claude in the Aether look answers or says why not', async () => {
      await page.click('[data-cards=aether]'); await page.waitForSelector('[data-cards=aether][aria-pressed=true]');
      const n = await page.locator('.card').count();
      await page.click('[data-kind=claude]'); await page.locator('.card').nth(n).waitFor();
      await page.fill('.card.on textarea', 'Say hello'); await page.keyboard.press('Enter');
      await page.waitForSelector('.card.on .said.error [data-signin]', { timeout: 40000 });
      console.log(await page.innerText('.card.on .talkback'));
    assert.deepEqual(await page.evaluate(() => ['#canvas', '#page', '#window', 'html'].flatMap((s) => { const e = document.querySelector(s); return [e.scrollLeft, e.scrollTop]; })), [0, 0, 0, 0, 0, 0, 0, 0]);
      await page.click('.card.on [data-end]'); await page.click('.card.on [data-sure]');
      await page.waitForFunction((k) => document.querySelectorAll('.card').length === k, n);
      await page.click('[data-cards=terminal]'); await page.waitForSelector('[data-cards=terminal][aria-pressed=true]');
    });
    await check('the ElevenLabs tab reaches the real ElevenLabs', async () => {
      await page.click('[data-go=settings]'); await page.click('[data-starter]');
      await page.fill('.connect input', 'not-a-real-key'); await page.click('.connect .btn');
      await page.waitForFunction(() => /ElevenLabs said no \(4/.test(document.querySelector('#toast').textContent), null, { timeout: 20000 });
      console.log(await page.innerText('#toast'));
      await page.click('#drop'); await page.click('#drop'); await page.waitForSelector('#canvas');
    });
    await check('page keys', async () => { await page.keyboard.press(MAC ? 'Control+8' : 'Alt+8'); await page.waitForFunction(() => location.hash === '#games'); await page.click('[data-go=usage]'); await page.waitForSelector('#chart svg'); });
    await check('a project shows the earlier chats of its folder', async () => {
      const dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'lantern-'))), logs = path.join(os.homedir(), '.claude/projects', dir.replace(/[^a-zA-Z0-9]/g, '-')), id = '11111111-2222-4333-8444-555555555555';
      fs.mkdirSync(logs, { recursive: true }); fs.writeFileSync(path.join(logs, `${id}.jsonl`), `${JSON.stringify({ type: 'user', message: { content: 'Why does the sunset flicker?' } })}\n`);
      await page.evaluate((folder) => fetch('/api/item', { method: 'POST', body: JSON.stringify({ list: 'projects', item: { id: 'lantern', name: 'Lantern Isles', folder, todos: [{ text: 'Draw the first island' }] } }) }), dir);
      await page.click('[data-go=projects]'); await page.click('[data-id=lantern] [data-open]');
      await page.waitForSelector(`[data-resume="${id}"]:has-text("sunset")`);
      await page.screenshot({ path: 'screens/project.png' });
      await page.click('#drop'); await page.click('#drop'); await page.waitForSelector('[data-new]'); fs.rmSync(logs, { recursive: true });
    });
    await check('computer readings', async () => {
      const m = await page.evaluate(async () => (await fetch('/api/machine')).json());
      console.log(m);
      for (const k of ['cpu', 'memory', 'disk']) assert.ok(m[k] >= 0 && m[k] <= 1, k);
      await page.click('[data-go=computers]');
      await page.waitForSelector('.meter');
    });
    await check('starting again opens an app window', async () => {
      const second = spawn(process.execPath, ['server.js'], { env: { ...process.env, NO_OPEN: '' }, stdio: 'inherit' });
      assert.equal(await new Promise((r) => second.on('exit', r)), 0);
      if (!WIN && !MAC) return;
      const list = WIN ? 'powershell -NoProfile -Command "(Get-CimInstance Win32_Process).CommandLine"' : 'ps -axww -o command';
      for (let i = 0; !execSync(list, { encoding: 'utf8', maxBuffer: 1e8 }).includes('--app=http://localhost:4747'); i++) {
        assert.ok(i < 15, 'no app window');
        await new Promise((r) => setTimeout(r, 1000));
      }
    });
    await check('ending terminals', async () => {
      await page.click('[data-go=build]');
      for (let n = await page.locator('.card').count(); n; n--) {
        await page.locator('.sess').first().click();
        await page.waitForTimeout(300);
        await page.click('.card.on [data-end]');
        if (await page.locator('.card').count() === n) await page.locator('.card.on [data-sure]').click({ timeout: 2000 }).catch(() => {});
        await page.waitForFunction((k) => document.querySelectorAll('.card').length < k, n);
      }
      await page.waitForTimeout(2500);
      assert.equal((await fetch(url)).status, 200);
    });
  } catch (e) { failures.push(e.message); }
  await browser?.close();
  if (WIN) { try { execSync(`taskkill /pid ${app.pid} /T /F`); } catch { /* already gone */ } } else app.kill();
  console.log(fs.readFileSync('screens/app.log', 'utf8'));
  console.log(failures.length ? `FAILED: ${failures.join('; ')}` : 'Everything works.');
  process.exit(failures.length ? 1 : 0);
})();
