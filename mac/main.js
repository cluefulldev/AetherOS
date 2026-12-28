// The Mac app: the same server as the browser version, inside a native window.
import { app, BrowserWindow, dialog, ipcMain, Menu, nativeTheme, Notification, screen, session, shell } from 'electron';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

const URL_ = 'http://localhost:4747/';
const MAC = process.platform === 'darwin';
const boundsFile = path.join(app.getPath('userData'), 'window.json');
let win, quitting = false, endAll = () => {}, folders = [];

if (!app.requestSingleInstanceLock()) app.exit();
app.on('second-instance', () => show());
app.on('open-file', (e, file) => { // a folder dropped on the Dock icon, or Open With in Finder
  e.preventDefault();
  if (win?.webContents.isLoading() === false) send({ folder: file }); else folders.push(file);
});

// Apps opened from the Dock get almost no settings, so ask the person's own shell where their tools are.
async function useShellSettings() {
  try {
    const quoted = `'${process.execPath.replaceAll("'", "'\\''")}'`;
    const { stdout } = await promisify(execFile)(process.env.SHELL ?? '/bin/zsh', ['-ilc', `${quoted} -p '"__OS__" + JSON.stringify(process.env) + "__OS__"'`],
      { env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }, timeout: 8000, killSignal: 'SIGKILL', maxBuffer: 1e7 });
    const { PWD, OLDPWD, SHLVL, _, TERM, ELECTRON_RUN_AS_NODE, ...found } = JSON.parse(stdout.split('__OS__')[1]);
    Object.assign(process.env, found);
  } catch (e) { console.error('Could not read the shell settings:', e.message); }
  process.env.LANG ??= 'en_US.UTF-8';
}

const send = (message) => win?.webContents.send('app', message);
function show() {
  if (!win) return;
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
}

function createWindow() {
  let saved = {};
  try { saved = JSON.parse(fs.readFileSync(boundsFile, 'utf8')); } catch { /* first start */ }
  const onScreen = screen.getAllDisplays().some(({ workArea: a }) => saved.x + 100 > a.x && saved.x < a.x + a.width - 100 && saved.y >= a.y && saved.y < a.y + a.height - 100);
  win = new BrowserWindow({
    width: 1440, height: 900, ...(onScreen ? saved : {}), minWidth: 860, minHeight: 560, show: false, title: 'Aether OS',
    titleBarStyle: 'hiddenInset', trafficLightPosition: { x: 18, y: 18 }, vibrancy: 'under-window', visualEffectState: 'active',
    backgroundColor: MAC ? '#00000000' : '#1b161c',
    webPreferences: { backgroundThrottling: false, autoplayPolicy: 'no-user-gesture-required', preload: path.join(import.meta.dirname, 'preload.cjs') },
  });
  win.once('ready-to-show', () => win.show());
  win.webContents.on('did-finish-load', () => { for (const folder of folders.splice(0)) send({ folder }); });
  win.on('close', (e) => {
    fs.writeFileSync(boundsFile, JSON.stringify(win.getNormalBounds()));
    if (quitting) return;
    e.preventDefault(); // as in other Mac apps, closing the window leaves the app and its terminals running
    if (!win.isFullScreen()) return win.hide();
    win.once('leave-full-screen', () => win.hide());
    win.setFullScreen(false);
  });
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith(URL_)) e.preventDefault(); });
  win.loadURL(URL_);
}

const sessions = async () => (await fetch(`${URL_}api/sessions`)).json();

// Tells the person when Claude or Codex stops while they are in another app.
function notify(a) {
  if (!a.notify || win.isFocused()) return;
  const note = new Notification(a.type === 'goal' ? { title: 'Goal reached', body: a.name } : a.type === 'live' ? { title: 'Live', body: a.name } : a.type === 'event' ? { title: a.name, body: `Starts in ${a.minutes} minutes` } : { title: `${a.agent} ${a.type === 'input' ? 'needs you' : 'is finished'}`, body: a.name });
  note.on('click', () => { show(); if (a.session) send({ show: a.session }); });
  note.show();
}

function buildMenu(tabs = []) {
  const to = (label, accelerator, message) => ({ label, accelerator, click: () => { show(); send(message); } });
  const launch = [to('New Shell', 'Cmd+T', { launch: 'shell' }), to('New Claude', 'Cmd+N', { launch: 'claude' }), to('New Codex', 'Shift+Cmd+N', { launch: 'codex' })];
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { label: app.name, submenu: [
      { role: 'about' }, { type: 'separator' },
      to('Customize…', 'Cmd+,', { page: 'settings' }),
      { label: 'Open at Login', type: 'checkbox', checked: app.getLoginItemSettings().openAtLogin, click: (i) => app.setLoginItemSettings({ openAtLogin: i.checked }) },
      { label: 'Show Skills Folder', click: () => shell.openPath(path.join(os.homedir(), '.personal-os/skills')) },
      { type: 'separator' }, { role: 'services' }, { type: 'separator' }, { role: 'hide' }, { role: 'hideOthers' }, { role: 'unhide' }, { type: 'separator' }, { role: 'quit' },
    ] },
    { label: 'File', submenu: [...launch, to('New Idea', 'Cmd+I', { idea: true }), { type: 'separator' }, { label: 'New Workspace from Folder…', accelerator: 'Cmd+O', click: async () => { show(); const folder = await pickFolder(); if (folder) send({ folder }); } }, { type: 'separator' }, { role: 'close' }] },
    { role: 'editMenu' },
    { label: 'View', submenu: [
      ...tabs.map(([page, label], i) => to(label, i < 8 ? `Cmd+${i + 1}` : undefined, { page })), { type: 'separator' },
      to('Show or Hide Sidebar', 'Cmd+B', { bars: true }), { type: 'separator' },
      to('Zoom In', 'Cmd+Plus', { zoom: 1.15 }), to('Zoom Out', 'Cmd+-', { zoom: 1 / 1.15 }), to('Actual Size', 'Cmd+0', { zoom: 0 }), to('Show All Tabs', 'Cmd+9', { zoom: 'all' }), { type: 'separator' },
      to('Clear Terminal', 'Cmd+K', { clear: true }), { type: 'separator' }, { role: 'togglefullscreen' },
    ] },
    { role: 'windowMenu' },
  ]));
  app.dock?.setMenu(Menu.buildFromTemplate(launch.map(({ accelerator, ...i }) => i)));
}

async function pickFolder() {
  const { filePaths } = await dialog.showOpenDialog(win, { properties: ['openDirectory', 'createDirectory'], message: 'Choose a folder to work in', buttonLabel: 'Choose' });
  return filePaths[0] ?? null;
}
ipcMain.handle('pick-folder', pickFolder);
ipcMain.on('tabs', (_, tabs) => buildMenu(tabs));

app.on('activate', show);
app.on('before-quit', async (e) => {
  if (quitting) return;
  e.preventDefault();
  const running = (await sessions().catch(() => [])).filter((s) => s.status !== 'Ended').length;
  if (running) {
    show();
    const { response } = await dialog.showMessageBox(win, { type: 'warning', message: `Quit and end ${running === 1 ? 'the running terminal' : `${running} running terminals`}?`, detail: 'Anything still working in them stops.', buttons: ['Quit', 'Cancel'], defaultId: 0, cancelId: 1 });
    if (response) return;
  }
  quitting = true;
  win?.hide();
  await endAll();
  app.exit(); // quit() would wait for every helper program, even one that hangs
});

// Not a top-level await: Electron only becomes ready once this file has finished loading.
app.whenReady().then(async () => {
  nativeTheme.themeSource = 'dark';
  session.defaultSession.setPermissionRequestHandler((_, permission, answer) => answer(permission === 'clipboard-sanitized-write'));
  if (process.platform !== 'win32') await useShellSettings();
  process.env.NO_OPEN = '1';
  try {
    const { ready, events, endAll: end } = await import('../server.js');
    endAll = end;
    await ready;
    buildMenu();
    createWindow();
    events.on('alert', notify);
  } catch (e) {
    dialog.showErrorBox('Aether OS could not start', e.code === 'EADDRINUSE' ? 'Another copy is already running, such as the older Personal OS app or the browser version. Quit it, then open Aether OS again.' : String(e.stack ?? e));
    app.exit(1);
  }
});
