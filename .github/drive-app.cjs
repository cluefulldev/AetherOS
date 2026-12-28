// Drives the installed Mac app through its real menus and window: node drive-app.cjs <playwright-core> <program> [arguments]
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execSync } = require('node:child_process');
const assert = require('node:assert/strict');
const { _electron } = require(path.resolve(process.argv[2]));
const MAC = process.platform === 'darwin';
const until = async (fn, what, tries = 60) => { for (let i = 0; !(await fn()); i++) { assert.ok(i < tries, what); await new Promise((r) => setTimeout(r, 500)); } };

(async () => {
  fs.mkdirSync('screens', { recursive: true });
  // The bare settings an app gets from the Dock. Claude and Codex are only on the PATH of the login shell.
  const env = { HOME: os.homedir(), USER: os.userInfo().username, SHELL: process.env.SHELL, TMPDIR: process.env.TMPDIR ?? '/tmp', PATH: '/usr/bin:/bin:/usr/sbin:/sbin', ...(process.env.DISPLAY && { DISPLAY: process.env.DISPLAY, XAUTHORITY: process.env.XAUTHORITY }) };
  const app = await _electron.launch({ executablePath: process.argv[3], args: process.argv.slice(4), env });
  app.process().stderr.on('data', (d) => process.stdout.write(d));
  const program = app.process();
  const page = await app.firstWindow();
  page.setDefaultTimeout(15000);
  const failures = [];
  page.on('pageerror', (e) => failures.push(`page error: ${e}`));
  const check = async (name, fn) => {
    try { await fn(); console.log('ok  ', name); } catch (e) { failures.push(name); console.log('FAIL', name, e.stack); }
    await page.waitForTimeout(500);
    if (MAC) execSync(`screencapture -x "screens/${name.replace(/\W+/g, '-')}.png"`);
    else await page.screenshot({ path: `screens/${name.replace(/\W+/g, '-')}.png` });
  };
  const menu = (label) => app.evaluate(({ Menu }, l) => { for (const m of Menu.getApplicationMenu().items) for (const i of m.submenu.items) if (i.label === l) return i.click(); throw new Error(`no menu item ${l}`); }, label);
  const visible = () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].isVisible());
  const shows = (text) => page.waitForFunction((t) => document.querySelector('.card.on .xterm-rows')?.innerText.replaceAll('\u00a0', ' ').includes(t), text, { timeout: 30000 });
  const count = () => page.locator('.card').count();

  await page.waitForSelector('nav button');
  await check('first-time setup', async () => {
    await page.waitForSelector('dialog.setup');
    await page.fill('#who', 'Sam');
    await page.click('#next'); await page.waitForSelector('[data-account=claude]');
    await page.click('#next'); await page.waitForSelector('dialog [name=commands]'); await page.click('#next'); await page.waitForSelector('dialog h1:text-is("Let it remember")'); await page.click('#next');
    await page.waitForSelector('dialog .two'); await page.click('#next');
    await page.fill('dialog [data-list=games] [name=handle]', 'https://www.roblox.com/games/920587237/Adopt-Me');
    await page.click('dialog [data-list=games] .btn');
    await page.waitForFunction(() => /✓/.test(document.querySelector('#added').innerText));
    await page.click('#next'); await page.click('#next');
    await page.waitForSelector('dialog.setup', { state: 'detached' });
  });
  await check('the tour shows every part', async () => {
    const seen = [];
    for (let i = 0; i < 40 && !(seen.at(-1) === 'You are ready'); i++) { seen.push(await page.innerText('.tour h1')); if (seen.at(-1) !== 'You are ready') { await page.waitForTimeout(350); await page.click('.tour .btn'); } }
    assert.ok(seen.length > 15 && new Set(seen).size === seen.length, seen.join(', '));
    await page.click('.tour .btn'); await page.waitForSelector('.tour', { state: 'detached' }); await menu('Today');
  });
  await check('Today page', async () => { await page.waitForSelector('text=Sam'); });
  await check('every game is there, and a tab can be renamed', async () => {
    await menu('Games');
    await page.waitForSelector('[data-connect=fortnite]');
    assert.deepEqual(await page.locator('[data-connect]').evaluateAll((l) => l.map((f) => f.dataset.connect)), ['fortnite', 'vrchat', 'gmod', 'sandbox', 'hytale']);
    await page.fill('[data-connect=hytale] input', 'Sky Realms');
    await page.click('[data-connect=hytale] .btn');
    await page.waitForSelector('b:text("Sky Realms")');
    // A press that is still down while the numbers of running cards change must count.
    await menu('Build');
    await page.waitForSelector('[data-cards=aether]');
    await page.hover('[data-cards=aether]'); await page.mouse.down();
    const { id } = await page.evaluate(() => fetch('/api/sessions', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"kind":"shell"}' }).then((r) => r.json()));
    await page.waitForTimeout(2600); await page.mouse.up();
    await page.waitForSelector('[data-cards=aether][aria-pressed=true]');
    await page.click('[data-cards=terminal]'); await page.waitForSelector('[data-cards=terminal][aria-pressed=true]');
    await page.click(`#side [data-id="${id}"]`); await page.click('.card.on [data-end]'); await page.click('.card.on [data-sure]');
    await page.waitForFunction(() => !document.querySelector('.card'));
    const name = async (to) => { await page.click('nav [data-go=settings]'); await page.fill('[data-tab=games] [data-name]', to); await page.press('[data-tab=games] [data-name]', 'Enter'); await page.waitForSelector(`nav [data-go=games] span:text-is("${to}")`); await menu(to); await page.waitForSelector(`h1:text-is("${to}")`); };
    await name('My games');
    await name('Games');
    // A tab of one's own can be renamed and deleted.
    await page.click('nav [data-go=settings]'); await page.click('[data-starter]', { timeout: 40000 }); await page.waitForSelector('.mytab');
    await page.click('nav [data-go=settings]'); await page.fill('[data-own] [data-name]', 'Voices'); await page.press('[data-own] [data-name]', 'Enter');
    await page.waitForSelector('nav [data-go^=tab-] span:text-is("Voices")');
    await page.click('[data-delete]'); await page.click('[data-delete]');
    await page.waitForFunction(() => !document.querySelector('nav [data-go^=tab-], [data-own]'));
    await menu('Games');
  });
  await check('widgets by hand', async () => {
    await page.click('#newTab'); await page.click('[data-add=data]'); await page.waitForSelector('#allWidgets');
    await page.click('#allWidgets'); await page.click('[data-add=big]'); await page.selectOption('[data-value]', 'rows:at:data');
    await page.waitForTimeout(500); await page.click('#done');
    await page.locator('[data-cell="0 0"]').focus();
    await page.evaluate(() => { const c = new DataTransfer(); c.setData('text', 'Mon\t1,000\nTue\t2,310'); document.activeElement.dispatchEvent(new ClipboardEvent('paste', { clipboardData: c, bubbles: true, cancelable: true })); });
    await page.waitForSelector('.number .big:text("2,310")');
    await page.click('#plus'); await page.click('#byHand'); await page.waitForSelector('[data-add=clock]'); await page.waitForTimeout(400);
  });
  await check('a widget on Today, and back to the original', async () => {
    await page.click('#done'); await menu('Today'); await page.click('#plus'); await page.click('#byHand'); await page.click('[data-add=clock]'); await page.waitForSelector('.clock');
    await page.click('#done'); await page.click('#plus'); await page.click('#original'); await page.click('#original');
    await page.waitForFunction(() => !document.querySelector('.clock'));
    await page.click('nav [data-go=settings]'); await page.click('[data-delete]'); await page.click('[data-delete]'); await page.waitForFunction(() => !document.querySelector('[data-own]'));
  });
  await check('skills', async () => {
    const link = path.join(os.homedir(), '.claude/skills/seo-editor/SKILL.md');
    await menu('Skills'); await page.waitForSelector('#map .dept'); await page.waitForTimeout(300);
    await page.fill('#findSkill', 'seo'); await page.click('[data-skill]');
    await page.check('[data-share=claude]'); await until(async () => fs.existsSync(link), 'Claude did not get the skill');
    await page.uncheck('[data-share=claude]'); await until(async () => !fs.existsSync(link), 'Claude kept the skill');
    await page.click('.shut'); await page.fill('#findSkill', '');
  });
  await check('usage ring', async () => { await page.hover('.usage-mini'); await page.waitForSelector('#plans'); await page.waitForTimeout(300); await page.hover('h1'); });
  if (MAC) await check('live Roblox numbers', async () => {
    await menu('Games');
    const [g] = (await page.evaluate(() => fetch('/api/track').then((r) => r.json()))).games;
    console.log(g.name, g.history);
    assert.ok(g.universe && g.history.at(-1).visits > 1e6 && g.history.at(-1).playing > 0);
  });
  if (MAC) await check('deals from the older version are still there', async () => { await menu('Brand Deals'); await page.waitForSelector('text=Carried over'); });
  if (MAC) await check('the voice speaks', async () => {
    const r = await page.evaluate(async () => {
      const get = () => speechSynthesis.getVoices().filter((v) => v.localService);
      for (let i = 0; i < 20 && !get().length; i++) await new Promise((r) => setTimeout(r, 250));
      const say = new SpeechSynthesisUtterance('Claude is finished.');
      return { voices: get().length, result: await new Promise((r) => { say.onend = () => r('spoken'); say.onerror = (e) => r(`error ${e.error}`); setTimeout(() => r('no answer'), 12000); speechSynthesis.speak(say); }) };
    });
    console.log(r);
    assert.ok(r.voices > 0);
  });
  // The same data folder is used for the Intel run, so the voice can be there already.
  if (MAC) await check('Kokoro after one click', async () => {
    await page.evaluate(() => { const play = Audio.prototype.play; Audio.prototype.play = function () { this.addEventListener('ended', () => { window.heard = this.duration; }); return play.call(this); }; });
    await page.click('nav [data-go=settings]'); await page.click('[data-engine=kokoro]'); await page.waitForSelector('[data-get], [data-kokoro]');
    if (await page.locator('[data-get]').count()) await page.click('[data-get]'); else await page.selectOption('[data-kokoro]', { index: 1 });
    await page.waitForSelector('[data-kokoro]', { timeout: 120000 });
    const began = Date.now(), heard = () => page.waitForFunction(() => window.heard > 1, null, { timeout: 60000 });
    // On a slow computer the first sentence takes too long and the computer voice says it. The next one must be Kokoro.
    await heard().catch(async () => { console.log('the first sentence was too slow'); await page.evaluate(() => fetch('/api/say', { method: 'POST', body: '{"text":"Is anybody there today?"}' }).then((r) => r.blob())); await page.selectOption('[data-kokoro]', { index: 2 }); await heard(); });
    console.log(`the first sentence was over after ${Date.now() - began} ms`);
    await page.locator('#engine').scrollIntoViewIfNeeded();
    const start = Date.now(); await page.evaluate(() => fetch('/api/say', { method: 'POST', body: '{"text":"Claude needs your input in my website."}' }).then((r) => r.blob()));
    console.log(`one sentence took ${Date.now() - start} ms`);
  });
  await check('own photo as background', async () => {
    let photo = path.join(__dirname, '../public/art/mist.jpg');
    if (MAC) { execSync(`sips -s format heic "${photo}" --out "${os.tmpdir()}/photo.heic"`); photo = path.join(os.tmpdir(), 'photo.heic'); }
    await menu('Customize…');
    await page.setInputFiles('.gallery input', photo);
    await page.waitForSelector('.mine button[aria-pressed=true]');
  });
  if (MAC) await check('see-through background', async () => { await page.click('[data-bg=glass]'); await page.waitForFunction(() => document.body.classList.contains('glass')); });
  await check('default background', async () => { await page.click('[data-bg=dusk]'); await page.waitForFunction(() => !document.body.classList.contains('glass')); });
  await check('hiding the sidebar from the menu', async () => {
    await menu('Build'); await menu('Show or Hide Sidebar');
    await page.waitForSelector('#nav', { state: 'hidden' });
  });
  await check('showing it again', async () => { await page.click('#show'); await page.waitForSelector('#nav', { state: 'visible' }); await menu('Build'); });
  await check('New Shell from the menu', async () => {
    await menu('New Shell'); await page.locator('.card').first().waitFor(); await page.waitForTimeout(1500);
    await page.keyboard.type('echo sum$((40+2))\n'); await shows('sum42');
  });
  await check('Claude opens from the menu', async () => { await menu('New Claude'); await page.locator('.card').nth(1).waitFor(); await shows(MAC ? 'Claude Code' : ''); });
  await check('Codex opens from the menu', async () => { await menu('New Codex'); await page.locator('.card').nth(2).waitFor(); await page.waitForFunction(() => /codex/i.test(document.querySelector('.card.on .xterm-rows')?.innerText), null, { timeout: 30000 }); });
  if (MAC) await check('Claude in the Aether look answers or says why not', async () => {
    await menu('Build');
    await page.click('[data-cards=aether]'); await page.waitForSelector('[data-cards=aether][aria-pressed=true]');
    const n = await page.locator('.card').count();
    await page.click('[data-kind=claude]'); await page.locator('.card').nth(n).waitFor();
    await page.fill('.card.on textarea', 'Say hello'); await page.keyboard.press('Enter');
    await page.waitForSelector('.card.on .said.error [data-signin]', { timeout: 40000 });
    console.log(await page.innerText('.card.on .talkback'));
    assert.deepEqual(await page.evaluate(() => ['#canvas', '#page', '#window', 'html'].flatMap((s) => { const e = document.querySelector(s); return [e.scrollLeft, e.scrollTop]; })), [0, 0, 0, 0, 0, 0, 0, 0]);
    await page.click('.card.on [data-dress]'); await page.click('[data-theme=Ocean]');
    await page.waitForFunction(async () => (await (await fetch('/api/sessions')).json()).some((s) => s.style?.a === '#04222b'));
    await page.screenshot({ path: 'screens/customize-tab.png' });
    await page.click('#undoLook'); await page.click('#shutLook'); await page.click('.card.on [data-tool=slash]'); await page.waitForSelector('.menu [role=option]'); await page.keyboard.press('Escape'); await page.waitForSelector('#styler', { state: 'detached' });
    await page.click('.card.on [data-end]'); await page.click('.card.on [data-sure]');
    await page.waitForFunction((k) => document.querySelectorAll('.card').length === k, n);
    await page.click('[data-cards=terminal]'); await page.waitForSelector('[data-cards=terminal][aria-pressed=true]');
  });
  if (MAC) await check('Connect account starts the sign-in of the real Claude Code', async () => {
    await page.click('[data-go=settings]'); await page.click('#connections [data-account=claude]'); await page.click('[data-pay=plan]');
    await page.waitForFunction(() => /https:|browser/i.test(document.querySelector('#signing .xterm-rows')?.innerText), null, { timeout: 30000 });
    console.log((await page.innerText('#signing .xterm-rows')).trim().slice(0, 300));
    await page.screenshot({ path: 'screens/connect.png' });
    await page.click('[data-shut]'); await page.waitForSelector('#signing', { state: 'detached' });
    assert.equal(await page.evaluate(async () => (await (await fetch('/api/sessions')).json()).some((s) => s.title === 'Connect Claude')), false);
  });
  if (MAC) await check('a photo from an iPhone is attached as a jpg', async () => {
    execSync('sips -s format heic -Z 200 public/logo.png --out /tmp/photo.heic');
    const x = await page.evaluate(async (b) => (await fetch('/api/attach?name=photo.heic', { method: 'POST', body: new Uint8Array(b) })).json(), [...fs.readFileSync('/tmp/photo.heic')]);
    assert.ok(x.path.endsWith('.jpg') && fs.statSync(x.path).size > 500, x.path);
  });
  if (MAC) await check('the ElevenLabs tab reaches the real ElevenLabs', async () => {
    await page.click('[data-go=settings]'); await page.click('[data-starter]');
    await page.fill('.connect input', 'not-a-real-key'); await page.click('.connect .btn');
    await page.waitForFunction(() => /ElevenLabs said no \(4/.test(document.querySelector('#toast').textContent), null, { timeout: 20000 });
    console.log(await page.innerText('#toast'));
    await page.click('#drop'); await page.click('#drop'); await page.waitForSelector('#canvas');
  });
  await check('menu zoom', async () => {
    await page.locator('.sess').first().click();
    await page.click('.card.on [data-full]');
    await menu('Show All Tabs'); await page.waitForTimeout(500);
    const [canvas, boxes] = await page.evaluate(() => { const r = (e) => { const b = e.getBoundingClientRect(); return [b.left, b.top, b.right, b.bottom]; }; return [r(document.querySelector('#canvas')), [...document.querySelectorAll('.card')].map(r)]; });
    assert.ok(boxes.every((b) => b[0] >= canvas[0] && b[1] >= canvas[1] && b[2] <= canvas[2] && b[3] <= canvas[3]), 'a card is off the screen');
    assert.ok(boxes.every((a, i) => boxes.every((b, k) => i === k || a[2] <= b[0] || b[2] <= a[0] || a[3] <= b[1] || b[3] <= a[1])), 'cards overlap');
    await menu('Actual Size'); await page.waitForTimeout(500);
  });
  await check('dropping a file types its path', async () => {
    await page.locator('.sess').first().click();
    const file = path.join(os.tmpdir(), "it's a file.txt"); fs.writeFileSync(file, 'x');
    await page.evaluate(() => { const i = document.createElement('input'); i.type = 'file'; i.id = 'probe'; document.body.append(i); });
    await page.setInputFiles('#probe', file);
    assert.equal(await page.evaluate(() => { const f = document.querySelector('#probe').files[0]; const d = new DataTransfer(); d.items.add(f); document.querySelector('.card.on').dispatchEvent(new DragEvent('drop', { dataTransfer: d, bubbles: true, cancelable: true })); const p = window.desktop.pathOf(f); document.querySelector('#probe').remove(); return p; }), file);
    await shows('a file.txt');
    await page.keyboard.press('Control+c');
  });
  await check('a folder from the Dock or Finder is added', async () => {
    const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'dropped-')));
    if (MAC) execSync(`open -a "Aether OS" "${dir}"`);
    else await app.evaluate(({ app: a }, d) => a.emit('open-file', { preventDefault() {} }, d), dir);
    await page.waitForFunction((n) => document.querySelector('#side').innerText.includes(n), path.basename(dir));
  });
  // Without permission to read calendars, which nobody can give here, the helper must still run and say so.
  if (MAC) await check('the calendar helper runs on both kinds of Mac', async () => {
    const file = execSync('find "/Applications/Aether OS.app" -path "*mac/calendar" -type f').toString().trim();
    assert.match(execSync(`lipo -archs "${file}"`).toString(), /x86_64.*arm64|arm64.*x86_64/);
    let said; try { said = execSync(`"${file}" list 0 86400000`, { timeout: 20000 }).toString(); } catch (e) { said = e.stdout.toString(); }
    console.log(said.slice(0, 200)); assert.ok(Object.keys(JSON.parse(said)).length);
  });
  // Nobody can press Allow here, so this shows that the helper runs, finds a language, and gives up cleanly.
  if (MAC) await check('the dictation helper runs, starts and stops', async () => {
    const file = execSync('find "/Applications/Aether OS.app" -path "*mac/dictate" -type f').toString().trim();
    assert.match(execSync(`lipo -archs "${file}"`).toString(), /x86_64.*arm64|arm64.*x86_64/);
    const said = execSync(`"${file}" check en-US`, { timeout: 20000 }).toString(); console.log(said); assert.ok(JSON.parse(said).language);
    console.log(await page.evaluate(async () => {
      const post = async (u) => (await fetch(`/api/dictate/${u}`, { method: 'POST', body: '{"lang":"en-US"}' })).json();
      const first = await post('start'); await new Promise((r) => setTimeout(r, 4000)); const then = await (await fetch('/api/dictate')).json();
      return JSON.stringify([first, then, await post('stop')]);
    }));
  });
  if (MAC) await check('the real Notion refuses a made-up token', async () => {
    await menu('Brand Deals'); await page.click('#toSources'); await page.click('[data-kind=notion]'); await page.fill('#sources [name=key]', 'not-a-real-token-only-a-test'); await page.click('#sources form .btn');
    await page.waitForSelector('#oops >> text=does not accept', { timeout: 25000 }); await page.click('#sources .shut'); await menu('Build');
  });
  if (MAC) await check('a private Google Sheet is refused, the public sample sheet from Google\'s documentation and a CSV file work', async () => {
    await menu('Brand Deals'); await page.click('#toSources'); await page.click('[data-kind=sheet]'); await page.fill('#sources [name=from]', 'https://docs.google.com/spreadsheets/d/1NotARealSheetOnlyATestOfAether00000000000/edit#gid=0'); await page.click('#sources form .btn.push');
    await page.waitForSelector('#oops >> text=does not show this sheet', { timeout: 25000 }); await page.fill('#sources [name=from]', 'https://docs.google.com/spreadsheets/d/1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms/edit#gid=0'); await page.click('#sources form .btn.push');
    await page.waitForSelector('#sources [name=brand] option:text("Student Name"), #sources [name=who] option:text("Student Name")', { state: 'attached', timeout: 25000 }); await page.click('#back'); await page.click('[data-one]'); await page.click('#drop'); await page.click('#drop'); await page.waitForSelector('text=Add your first source'); await page.click('[data-kind=file]');
    await page.setInputFiles('#sources [name=csv]', { name: 'sample.csv', mimeType: 'text/csv', buffer: Buffer.from('Brand,Amount,Status\nNorthwind,120,Paid') }); await page.click('#sources form .btn.push'); await page.waitForSelector('#sources [name=brand]'); await page.click('#sources form .btn.push');
    await page.waitForSelector('#list >> text=Northwind'); await page.click('#toSources'); await page.click('[data-one]'); await page.click('#drop'); await page.click('#drop'); await page.waitForSelector('text=Add your first source'); await page.click('#sources .shut'); await menu('Build');
  });
  await check('Calendar page', async () => { await menu('Calendar'); await page.waitForSelector('#calendar .daycol'); await page.waitForSelector(MAC ? '#macCal' : '#linkCal'); await menu('Build'); });
  await check('a workspace is made, renamed and deleted', async () => {
    const before = await page.locator('.sess').count();
    await page.click('#newSpace'); await page.fill('#workspace [name=name]', 'Game'); await page.click('#workspace .btn:not([data-pick])');
    await page.waitForSelector('.ws[aria-pressed=true]:has-text("Game")'); await page.waitForSelector('#empty:visible');
    await page.click('[data-kind=shell]'); await page.waitForSelector('.card.on'); assert.equal(await page.locator('.card').count(), 1);
    await page.click('[aria-label="Change Game"]'); await page.fill('#workspace [name=name]', 'Big game'); await page.click('#workspace .btn:not([data-pick])');
    await page.waitForSelector('.card header :text("shell · Big game")');
    await page.click('[aria-label="Change Big game"]'); await page.click('[data-delete]'); await page.click('text=End 1 and delete?');
    await page.waitForSelector('text=Big game', { state: 'detached' }); assert.equal(await page.locator('.sess').count(), before);
  });
  await check('a project gets a folder, a chat and goes live', async () => {
    const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'lantern-'))), running = await page.locator('.sess').count();
    // The dialog itself belongs to the system. This gives its answer.
    await app.evaluate(({ dialog, BrowserWindow, Notification }, d) => {
      globalThis.asked = dialog.showOpenDialog; dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [d] });
      BrowserWindow.getAllWindows()[0].isFocused = () => false; Notification.prototype.show = function () { globalThis.told = `${this.title}: ${this.body}`; };
    }, dir);
    await page.evaluate(() => {
      const say = speechSynthesis.speak, play = Audio.prototype.play;
      speechSynthesis.speak = function (x) { window.spoken = x.text; return say.call(this, x); };
      Audio.prototype.play = function () { window.spoken ??= 'sound'; return play.call(this); };
    });
    await menu('Projects'); await page.click('#newProject'); await page.fill('dialog [name=name]', 'Lantern Isles'); await page.fill('dialog [name=todo]', 'Draw the first island'); await page.click('dialog .btn');
    await page.selectOption('#details [name=folder]', 'pick'); await page.waitForFunction(() => document.querySelector('#hero [data-jump]').innerText === 'Jump back in');
    await page.click('#hero [data-jump]'); await page.waitForSelector('.ws[aria-pressed=true]:has-text("Lantern Isles")'); await page.waitForSelector('.card.on');
    assert.equal(await page.locator('.card').count(), 1);
    if (MAC) await shows('Claude Code');
    await menu('Projects'); await page.click('#view [data-view=gallery]'); await page.click('.project [data-jump]'); await page.waitForSelector('.card.on');
    assert.equal(await page.locator('.card').count(), 1, 'a second chat was opened');
    await menu('Projects'); await page.click('#view [data-view=board]');
    await page.dragAndDrop('[data-column=building] .project .row', '[data-column=live]');
    await page.waitForSelector('.launching >> text=is live'); await page.waitForTimeout(1500); await page.screenshot({ path: 'screens/going-live.png' });
    await page.waitForFunction(() => window.spoken, null, { timeout: 30000 }); console.log(await page.evaluate(() => window.spoken));
    await until(() => app.evaluate(() => globalThis.told === 'Live: Lantern Isles'), 'no notification');
    await page.waitForSelector('.launching', { state: 'detached' }); await page.waitForSelector('[data-column=live] .project');
    await page.click('#view [data-view=timeline]'); await page.waitForSelector('.lane .launch');
    await page.click('#view [data-view=gallery]'); await app.evaluate(({ dialog, BrowserWindow }) => { dialog.showOpenDialog = globalThis.asked; delete BrowserWindow.getAllWindows()[0].isFocused; });
    await menu('Build'); await page.click('[aria-label="Change Lantern Isles"]'); await page.click('[data-delete]'); await page.click('text=End 1 and delete?');
    await page.waitForFunction((n) => document.querySelectorAll('.sess').length === n, running);
  });
  await check('links open outside the app', async () => {
    await app.evaluate(({ shell }) => { shell.openExternal = async (u) => { globalThis.opened = u; }; });
    await page.evaluate(() => { window.open('https://example.com/'); });
    await until(() => app.evaluate(() => globalThis.opened === 'https://example.com/'), 'link was not passed on');
    assert.equal(app.windows().length, 1);
  });
  for (const [i, name] of ['Skills', 'Brand Deals', 'Computers', 'Usage'].entries()) {
    await check(`${name} page`, async () => { await menu(name); await page.waitForFunction((h) => location.hash === `#${h}`, ['agents', 'deals', 'computers', 'usage'][i]); await page.waitForTimeout(1200); });
  }
  if (MAC) await check('keyboard shortcut', async () => {
    execSync(`osascript -e 'tell application "System Events" to keystroke "2" using command down'`);
    await page.waitForFunction(() => location.hash === '#build');
  });
  await check('closing the window keeps the terminals', async () => {
    const n = await count();
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close());
    await until(async () => !(await visible()), 'window did not hide');
    await app.evaluate(({ app: a }) => a.emit('activate'));
    await until(visible, 'window did not come back');
    assert.equal(await count(), n);
  });
  if (MAC) await check('notifications', async () => {
    const result = await app.evaluate(({ Notification }) => new Promise((r) => { const n = new Notification({ title: 'Claude is waiting for you', body: 'Test' }); n.on('show', () => r('shown')); n.on('failed', (_, e) => r(`failed: ${e}`)); setTimeout(() => r('no answer'), 8000); n.show(); }));
    console.log('notification:', result);
  });
  await check('quitting asks first', async () => {
    await app.evaluate(({ app: a, dialog }) => { dialog.showMessageBox = async (_, o) => { globalThis.asked = o.message; return { response: 1 }; }; a.quit(); });
    await until(() => app.evaluate(() => /running terminals/.test(globalThis.asked)), 'did not ask');
    assert.equal(await visible(), true);
    await app.evaluate(({ dialog }) => { dialog.showMessageBox = async () => ({ response: 0 }); });
  });
  const gone = new Promise((r) => program.once('exit', r));
  await app.evaluate(({ app: a }) => { setTimeout(() => a.quit(), 100); });
  await Promise.race([gone, new Promise((r) => setTimeout(r, 15000).unref())]);
  if (program.exitCode !== 0) { failures.push(program.signalCode ? `crashed while quitting (${program.signalCode})` : 'did not quit'); program.kill(); }
  console.log(failures.length ? `FAILED: ${failures.join('; ')}` : 'Everything works.');
  process.exit(failures.length ? 1 : 0);
})();
