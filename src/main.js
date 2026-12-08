// Pokeidle Grid — até 4 contas de jogos idle de navegador numa janela só, cada uma com sessão isolada.
const {
  app, BaseWindow, BrowserWindow, WebContentsView, session, ipcMain, shell, Menu, screen,
} = require('electron');
const path = require('path');
const fs = require('fs');
const { createUpdater } = require('./updater');
const extensions = require('./extensions');
const monitor = require('./monitor');
const system = require('./system');
const { notify, sendDiscord, validWebhook } = require('./notify');
const { createRemote, newPassword } = require('./remote');
const QRCode = require('qrcode');

const GAME_URL = 'https://pokeidle.io/app';
const TOOLBAR_H = 40;
const GAP = 2;
// O jogo permite no máximo 4 contas por jogador. Passar disso pode dar banimento permanente.
const N = 4;
const LAYOUTS = ['grid', 'columns', 'focus'];

// Modos de economia, para a conta ativa (com o foco) e para as outras visíveis.
// fps: limite de quadros por segundo (0 = sem limite). pauseLoops: pausa animações decorativas em loop.
const FPS_MODES = {
  normal: { active: { fps: 0, pauseLoops: false }, other: { fps: 0, pauseLoops: false } },
  economia: { active: { fps: 30, pauseLoops: false }, other: { fps: 30, pauseLoops: true } },
  maxima: { active: { fps: 15, pauseLoops: true }, other: { fps: 5, pauseLoops: true } },
};
// Modo leve: conta fora da tela desenha 1 quadro por segundo, sem animações e sem som. O jogo segue rodando.
const LITE = { fps: 1, pauseLoops: true };

const SUPPORT_URL = require('../package.json').funding.url;

// ---------- Configuração ----------

const configPath = () => path.join(app.getPath('userData'), 'config.json');

function defaults() {
  return {
    accounts: Array.from({ length: N }, (_, i) => ({
      name: `Pokeidle${i + 1}`, enabled: true, url: GAME_URL, extensions: [extensions.HUNT_ID],
    })),
    layout: 'grid',
    focus: 0,
    fpsMode: 'economia',
    lite: true,
    bounds: { width: 1600, height: 960 },
    system: { closeToTray: false, preventSleep: false, autoReloadMin: 0 },
    notify: { desktop: true, discordWebhook: '', accountDown: true },
    report: { open: false, bounds: null },
    remote: { enabled: false, port: 7420, password: '' },
  };
}

function loadConfig() {
  const def = defaults();
  let c = {};
  try { c = JSON.parse(fs.readFileSync(configPath(), 'utf8')); } catch {}
  return {
    ...def,
    ...c,
    system: { ...def.system, ...c.system },
    notify: { ...def.notify, ...c.notify },
    report: { ...def.report, ...c.report },
    remote: { ...def.remote, ...c.remote },
    accounts: def.accounts.map((a, i) => ({ ...a, ...(c.accounts || [])[i] })),
  };
}

let config;
function saveConfig() {
  fs.mkdirSync(path.dirname(configPath()), { recursive: true });
  fs.writeFileSync(configPath(), JSON.stringify(config, null, 2));
}

const safeUrl = (u) => {
  try { const x = new URL(String(u).trim()); return x.protocol === 'https:' ? x.href : null; } catch { return null; }
};
const originOf = (u) => { try { return new URL(u).origin; } catch { return null; } };

// ---------- Estado ----------

let win, toolbar, settingsWin = null, reportWin = null;
let quitting = false;
const views = [];
const loadedExt = Array.from({ length: N }, () => new Map()); // id da biblioteca -> id no Electron
const runtime = Array.from({ length: N }, () => ({ status: 'off', lastReload: Date.now(), since: Date.now() }));
let updater = null;
let activeIdx = 0; // conta com o foco do teclado (ou a conta focada no modo foco)
let lastMetrics = null;
let remote = null;
const shotCache = new Map(); // conta -> { at, jpg }

// Print da conta para o celular: no máximo 1 a cada 10 s por conta, JPEG pequeno.
async function captureAccount(i) {
  const v = views[i];
  if (!v || !config.accounts[i]?.enabled || v.webContents.isDestroyed()) return null;
  const hit = shotCache.get(i);
  if (hit && Date.now() - hit.at < 10000) return hit.jpg;
  try {
    let img = await v.webContents.capturePage(undefined, { stayHidden: true });
    if (img.isEmpty()) return hit?.jpg || null;
    const { width } = img.getSize();
    if (width > 720) img = img.resize({ width: 720, quality: 'good' });
    const jpg = img.toJPEG(65);
    shotCache.set(i, { at: Date.now(), jpg });
    return jpg;
  } catch {
    return hit?.jpg || null;
  }
}

function remoteAction(name, arg) {
  if (name === 'reload') {
    if (arg === 'all') enabledIdx().forEach(reloadAccount);
    else if (views[arg] && config.accounts[arg].enabled) reloadAccount(arg);
  } else if (name === 'toggle' && config.accounts[arg]) {
    toggleAccount(arg);
  } else if (name === 'fps' && FPS_MODES[arg]) {
    config.fpsMode = arg;
    saveConfig();
    applyFps();
    sendState();
  }
}

const enabledIdx = () => config.accounts.map((a, i) => i).filter((i) => config.accounts[i].enabled);

function isVisible(i) {
  if (!config.accounts[i].enabled || !win?.isVisible() || win.isMinimized()) return false;
  if (config.layout === 'focus' && enabledIdx().includes(config.focus)) return i === config.focus;
  return true;
}

function fpsFor(i) {
  if (config.lite && !isVisible(i)) return LITE;
  const m = FPS_MODES[config.fpsMode] || FPS_MODES.normal;
  return i === activeIdx ? m.active : m.other;
}

function applyFps() {
  views.forEach((v, i) => {
    if (!v || v.webContents.isDestroyed()) return;
    v.webContents.send('fps', fpsFor(i));
    v.webContents.setAudioMuted(config.lite && !isVisible(i));
  });
}

function setActive(i) {
  if (activeIdx === i) return;
  activeIdx = i;
  applyFps();
}

// ---------- Layout ----------

function layout() {
  if (!win) return;
  const { width, height } = win.getContentBounds();
  toolbar.setBounds({ x: 0, y: 0, width, height: TOOLBAR_H });
  const H = height - TOOLBAR_H;
  const active = enabledIdx();

  views.forEach((v) => v && v.setVisible(false));
  if (active.length) {
    if (config.layout === 'focus' && active.includes(config.focus)) {
      const v = views[config.focus];
      v.setVisible(true);
      v.setBounds({ x: 0, y: TOOLBAR_H, width, height: H });
    } else {
      // Grade: 1 = cheia, 2 = lado a lado, 3-4 = 2x2. Colunas: todas lado a lado.
      const cols = config.layout === 'columns' ? active.length : (active.length === 1 ? 1 : 2);
      const rows = Math.ceil(active.length / cols);
      const w = Math.floor((width - GAP * (cols - 1)) / cols);
      const h = Math.floor((H - GAP * (rows - 1)) / rows);
      active.forEach((idx, k) => {
        const c = k % cols, r = Math.floor(k / cols);
        views[idx].setVisible(true);
        views[idx].setBounds({ x: c * (w + GAP), y: TOOLBAR_H + r * (h + GAP), width: w, height: h });
      });
    }
  }
  applyFps();
}

function setLayout(mode, idx) {
  if (!LAYOUTS.includes(mode)) return;
  config.layout = mode;
  if (typeof idx === 'number') config.focus = idx;
  if (mode === 'focus') setActive(config.focus);
  saveConfig();
  layout();
  sendState();
  if (mode === 'focus') views[config.focus]?.webContents.focus();
}

// ---------- Estado para a barra, o relatório e as configurações ----------

function publicState() {
  return {
    accounts: config.accounts.map((a, i) => ({ ...a, status: runtime[i].status })),
    layout: config.layout,
    focus: config.focus,
    fpsMode: config.fpsMode,
    lite: config.lite,
    update: updater ? updater.state() : null,
    metrics: lastMetrics,
    reportOpen: !!reportWin,
    extensions: extensions.list().map(({ dir, ...e }) => e),
  };
}

function sendState() {
  const s = publicState();
  for (const w of [toolbar?.webContents, reportWin?.webContents, settingsWin?.webContents]) {
    if (w && !w.isDestroyed()) w.send('state', s);
  }
}

// ---------- Atalhos ----------

function handleShortcut(event, input, idx) {
  if (input.type !== 'keyDown') return;
  const ctrl = input.control || input.meta;
  const k = input.key.toLowerCase();
  if (ctrl && /^[1-4]$/.test(input.key)) setLayout('focus', Number(input.key) - 1);
  else if (ctrl && k === 'g') setLayout('grid');
  else if (ctrl && k === 'l') setLayout('columns');
  else if (ctrl && k === ',') openSettings();
  else if (input.key === 'F5' && typeof idx === 'number') reloadAccount(idx);
  else if (ctrl && input.shift && k === 'i' && typeof idx === 'number') views[idx].webContents.toggleDevTools();
  else return;
  event.preventDefault();
}

// ---------- Contas ----------

function setStatus(i, status) {
  const r = runtime[i];
  if (r.status === status) return;
  const prev = r.status;
  r.status = status;
  r.since = Date.now();
  const name = config.accounts[i].name;
  if (config.notify.accountDown) {
    if (status === 'crashed') notify(config, `crash${i}`, `⚠️ ${name} parou (a página fechou). Recarregando sozinha.`);
    if (status === 'unresponsive') notify(config, `hang${i}`, `⚠️ ${name} travou e não responde.`);
    if (status === 'login' && prev === 'ok') notify(config, `login${i}`, `🔒 ${name} saiu da conta (caiu no login).`);
    if (status === 'error') notify(config, `err${i}`, `⚠️ ${name} não conseguiu carregar o jogo.`);
  }
  sendState();
}

function reloadAccount(i) {
  runtime[i].lastReload = Date.now();
  views[i]?.webContents.reload();
}

async function syncExtensions(i) {
  const ses = views[i].webContents.session;
  const want = new Set(config.accounts[i].extensions || []);
  const lib = new Map(extensions.list().map((e) => [e.id, e]));
  let changed = false;
  for (const [libId, elId] of loadedExt[i]) {
    if (!want.has(libId) || !lib.has(libId)) {
      try { ses.extensions.removeExtension(elId); } catch {}
      loadedExt[i].delete(libId);
      changed = true;
    }
  }
  for (const id of want) {
    if (loadedExt[i].has(id) || !lib.has(id)) continue;
    try {
      const ext = await ses.extensions.loadExtension(lib.get(id).dir, { allowFileAccess: false });
      loadedExt[i].set(id, ext.id);
      changed = true;
    } catch (err) {
      console.error(`Falha ao carregar ${id} na conta ${i + 1}:`, err.message);
    }
  }
  return changed;
}

function createAccountView(i) {
  // O user agent fica o padrão do Electron, igual em página, iframes e workers.
  // Trocar só em parte deixa a identidade inconsistente e faz o Cloudflare recusar a verificação.
  const ses = session.fromPartition(`persist:conta${i + 1}`);
  const v = new WebContentsView({
    webPreferences: {
      session: ses,
      preload: path.join(__dirname, 'account-preload.js'),
      backgroundThrottling: false, // o jogo continua rodando com a conta escondida ou fora de foco
      contextIsolation: true,
      sandbox: true,
    },
  });
  v.setBackgroundColor('#111');
  const wc = v.webContents;
  wc.on('before-input-event', (e, input) => handleShortcut(e, input, i));
  wc.on('focus', () => setActive(i));
  // Links do próprio jogo ficam na conta; o resto abre no navegador padrão.
  wc.setWindowOpenHandler(({ url }) => {
    if (originOf(url) === originOf(config.accounts[i].url)) wc.loadURL(url);
    else if (/^https?:/.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  wc.on('did-start-loading', () => config.accounts[i].enabled && setStatus(i, 'loading'));
  wc.on('dom-ready', () => config.accounts[i].enabled && setTimeout(() => checkAccount(i), 1500));
  wc.on('did-stop-loading', () => config.accounts[i].enabled && checkAccount(i));
  wc.on('did-fail-load', (_e, code, _d, _u, isMain) => { if (isMain && code !== -3 && config.accounts[i].enabled) setStatus(i, 'error'); });
  wc.on('render-process-gone', (_e, d) => {
    if (d.reason === 'clean-exit') return;
    setStatus(i, 'crashed');
    setTimeout(() => config.accounts[i].enabled && reloadAccount(i), 5000);
  });
  wc.on('unresponsive', () => setStatus(i, 'unresponsive'));
  wc.on('responsive', () => checkAccount(i));
  wc.on('context-menu', (_e, p) => {
    Menu.buildFromTemplate([
      { label: config.accounts[i].name, enabled: false },
      { type: 'separator' },
      { label: 'Recarregar (F5)', click: () => reloadAccount(i) },
      { label: 'Voltar ao jogo', click: () => wc.loadURL(config.accounts[i].url) },
      { label: config.layout === 'focus' ? 'Voltar à grade (Ctrl+G)' : `Focar esta conta (Ctrl+${i + 1})`,
        click: () => (config.layout === 'focus' ? setLayout('grid') : setLayout('focus', i)) },
      { type: 'separator' },
      { label: 'Copiar', role: 'copy', enabled: p.editFlags.canCopy },
      { label: 'Colar', role: 'paste', enabled: p.editFlags.canPaste },
      { type: 'separator' },
      { label: 'Configurações da conta…', click: () => openSettings() },
      { label: 'Ferramentas de desenvolvedor', click: () => wc.toggleDevTools() },
    ]).popup();
  });
  win.contentView.addChildView(v);
  views[i] = v;
}

// Conta logada? Olha se a página está mostrando um campo de senha (tela de login).
async function checkAccount(i) {
  const wc = views[i]?.webContents;
  if (!wc || wc.isDestroyed() || !config.accounts[i].enabled) return;
  if (['crashed', 'unresponsive'].includes(runtime[i].status)) return;
  try {
    const login = await wc.executeJavaScript('!!document.querySelector(\'input[type="password"]\')', true);
    setStatus(i, login ? 'login' : 'ok');
  } catch { /* página trocando */ }
}

function startAccount(i) {
  const a = config.accounts[i];
  if (a.enabled) {
    runtime[i].lastReload = Date.now();
    views[i].webContents.loadURL(a.url);
  } else {
    views[i].webContents.loadURL('about:blank'); // desliga a conta sem apagar o login
    setStatus(i, 'off');
  }
}

// ---------- Rotinas ----------

function tickMonitor() {
  lastMetrics = monitor.sample(config.accounts.map((a, i) => ({ name: a.name, wc: views[i]?.webContents })));
  const s = { metrics: lastMetrics };
  for (const w of [toolbar?.webContents, reportWin?.webContents]) if (w && !w.isDestroyed()) w.send('metrics', s.metrics);
}

function tickAutoReload() {
  const min = Number(config.system.autoReloadMin) || 0;
  if (min <= 0) return;
  const inUse = win?.isFocused() ? activeIdx : -1; // a conta que você está usando não recarrega
  for (const i of enabledIdx()) {
    if (i === inUse) continue;
    if (Date.now() - runtime[i].lastReload >= min * 60 * 1000) reloadAccount(i);
  }
}

// ---------- Janelas auxiliares ----------

function openSettings() {
  if (settingsWin) { settingsWin.show(); settingsWin.focus(); return; }
  settingsWin = new BrowserWindow({
    width: 720, height: 760, title: 'Configurações · Pokeidle Grid', backgroundColor: '#1b1d22',
    autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, 'panel-preload.js'), contextIsolation: true, sandbox: true },
  });
  settingsWin.loadFile(path.join(__dirname, 'settings.html'));
  settingsWin.webContents.on('did-finish-load', sendState);
  settingsWin.on('closed', () => { settingsWin = null; });
}

function openReport() {
  if (reportWin) { reportWin.show(); return; }
  const b = config.report.bounds;
  const wa = screen.getPrimaryDisplay().workArea;
  reportWin = new BrowserWindow({
    width: b?.width || 340, height: b?.height || 300,
    x: b?.x ?? wa.x + wa.width - 360, y: b?.y ?? wa.y + 20,
    title: 'Relatório · Pokeidle Grid', backgroundColor: '#1b1d22', alwaysOnTop: true,
    autoHideMenuBar: true, minimizable: false, maximizable: false, skipTaskbar: true,
    webPreferences: { preload: path.join(__dirname, 'panel-preload.js'), contextIsolation: true, sandbox: true },
  });
  reportWin.setAlwaysOnTop(true, 'floating');
  reportWin.loadFile(path.join(__dirname, 'report.html'));
  reportWin.webContents.on('did-finish-load', () => { sendState(); tickMonitor(); });
  const save = () => { config.report.bounds = reportWin.getBounds(); saveConfig(); };
  reportWin.on('moved', save);
  reportWin.on('resized', save);
  reportWin.on('closed', () => {
    reportWin = null;
    if (!quitting) { config.report.open = false; saveConfig(); sendState(); }
  });
  config.report.open = true;
  saveConfig();
  sendState();
}

function toggleReport() {
  if (reportWin) reportWin.close(); else openReport();
}

function showMain() {
  if (!win) return;
  win.show();
  if (win.isMinimized()) win.restore();
  win.focus();
  layout();
}

function applySystem() {
  system.setPreventSleep(!!config.system.preventSleep);
  if (config.system.closeToTray) {
    system.createTray({ onShow: showMain, onReport: openReport, onQuit: () => { quitting = true; app.quit(); } });
  }
}

// ---------- Janela principal ----------

async function createWindow() {
  config = loadConfig();
  extensions.migrate();
  win = new BaseWindow({
    width: config.bounds.width,
    height: config.bounds.height,
    title: 'Pokeidle Grid',
    backgroundColor: '#111',
    ...(fs.existsSync(path.join(__dirname, 'icon.png')) ? { icon: path.join(__dirname, 'icon.png') } : {}),
  });
  win.setMenuBarVisibility(false);
  if (config.maximized) win.maximize();

  toolbar = new WebContentsView({
    webPreferences: { preload: path.join(__dirname, 'toolbar-preload.js'), contextIsolation: true, sandbox: true },
  });
  toolbar.webContents.on('before-input-event', (e, input) => handleShortcut(e, input));
  win.contentView.addChildView(toolbar);
  toolbar.webContents.loadFile(path.join(__dirname, 'toolbar.html'));
  toolbar.webContents.on('did-finish-load', sendState);

  // Extensões: garante as que alguma conta usa (navegador primeiro, Chrome Web Store se faltar).
  const wanted = new Set(config.accounts.flatMap((a) => a.extensions || []));
  for (const id of wanted) {
    try { await extensions.ensure(id, { refreshStore: true }); } catch (err) { console.error(`Extensão ${id}:`, err.message); }
  }

  for (let i = 0; i < N; i++) {
    createAccountView(i);
    await syncExtensions(i);
    startAccount(i);
  }

  updater = createUpdater(sendState);
  remote = createRemote({
    getConfig: () => config,
    getState: () => ({
      accounts: config.accounts.map((a, i) => ({ name: a.name, enabled: a.enabled, status: runtime[i].status })),
      metrics: lastMetrics,
      fpsMode: config.fpsMode,
    }),
    capture: captureAccount,
    action: remoteAction,
  });
  remote.sync();
  layout();
  sendState();
  applySystem();
  if (config.report.open) openReport();

  for (const ev of ['resize', 'maximize', 'unmaximize', 'show', 'hide', 'minimize', 'restore']) win.on(ev, layout);
  const remember = () => {
    config.maximized = win.isMaximized();
    if (!config.maximized) {
      const b = win.getBounds();
      config.bounds = { width: b.width, height: b.height };
    }
    saveConfig();
  };
  win.on('resized', remember);
  win.on('close', (e) => {
    remember();
    if (config.system.closeToTray && !quitting) {
      e.preventDefault(); // fechar só esconde: as contas continuam rodando
      win.hide();
      return;
    }
    quitting = true;
    reportWin?.close();
    settingsWin?.close();
  });
  win.on('closed', () => app.quit());

  setInterval(tickMonitor, 2000);
  setInterval(() => enabledIdx().forEach(checkAccount), 20000);
  setInterval(tickAutoReload, 60000);
  if (process.env.POKEIDLE_GRID_SELFTEST) selfTest(process.env.POKEIDLE_GRID_SELFTEST);
}

// Diagnóstico: POKEIDLE_GRID_SELFTEST=<pasta> salva prints e verifica se o /hunt rodou em cada conta.
async function selfTest(dir) {
  await new Promise((r) => setTimeout(r, 15000));
  fs.mkdirSync(dir, { recursive: true });
  const res = [];
  for (let i = 0; i < N; i++) {
    const wc = views[i].webContents;
    const hunt = await wc.executeJavaScript('typeof window.__pokeidleHunt').catch((e) => 'erro: ' + e.message);
    res.push({ conta: i + 1, url: wc.getURL(), hunt, status: runtime[i].status, bounds: views[i].getBounds(), visible: views[i].getVisible?.() });
    fs.writeFileSync(path.join(dir, `conta${i + 1}.png`), (await wc.capturePage()).toPNG());
  }
  fs.writeFileSync(path.join(dir, 'toolbar.png'), (await toolbar.webContents.capturePage()).toPNG());
  openReport();
  openSettings();
  await new Promise((r) => setTimeout(r, 3000));
  fs.writeFileSync(path.join(dir, 'report.png'), (await reportWin.webContents.capturePage()).toPNG());
  fs.writeFileSync(path.join(dir, 'settings.png'), (await settingsWin.webContents.capturePage()).toPNG());
  console.log('SELFTEST', JSON.stringify({ ext: extensions.list().map(({ dir: _d, ...e }) => e), metrics: lastMetrics, res }, null, 1));
  quitting = true;
  app.quit();
}

// ---------- IPC ----------

ipcMain.on('layout', (_e, mode, idx) => setLayout(mode, idx));
ipcMain.on('reload', (_e, idx) => {
  if (idx === 'all') enabledIdx().forEach(reloadAccount);
  else if (views[idx]) reloadAccount(idx);
});
ipcMain.on('rename', (_e, idx, name) => {
  name = String(name).trim().slice(0, 30);
  if (name && config.accounts[idx]) config.accounts[idx].name = name;
  saveConfig();
  sendState();
});
function toggleAccount(idx) {
  const a = config.accounts[idx];
  if (!a) return;
  a.enabled = !a.enabled;
  startAccount(idx);
  if (!a.enabled && config.layout === 'focus' && config.focus === idx) config.layout = 'grid';
  saveConfig();
  layout();
  sendState();
}
ipcMain.on('toggle', (_e, idx) => toggleAccount(idx));
ipcMain.on('fps-get', (e) => {
  const i = views.findIndex((v) => v && v.webContents === e.sender);
  e.returnValue = i >= 0 ? fpsFor(i) : FPS_MODES.normal.active;
});
ipcMain.on('fps-mode', (_e, mode) => {
  if (!FPS_MODES[mode]) return;
  config.fpsMode = mode;
  saveConfig();
  applyFps();
  sendState();
});
ipcMain.on('update', () => updater?.action());
ipcMain.on('support', () => shell.openExternal(SUPPORT_URL));
ipcMain.on('open-settings', () => openSettings());
ipcMain.on('toggle-report', () => toggleReport());
ipcMain.on('show-main', (_e, idx) => { showMain(); if (typeof idx === 'number') setLayout('focus', idx); });

// Configurações
ipcMain.handle('settings:get', () => ({
  config: {
    ...config,
    system: { ...config.system, autostart: system.isAutostart() },
  },
  defaults: { url: GAME_URL, huntId: extensions.HUNT_ID },
  state: publicState(),
}));

ipcMain.handle('settings:set', async (_e, patch) => {
  const out = { ok: true };
  if (patch.lite !== undefined) config.lite = !!patch.lite;
  if (patch.system) {
    const s = patch.system;
    if (s.closeToTray !== undefined) config.system.closeToTray = !!s.closeToTray;
    if (s.preventSleep !== undefined) config.system.preventSleep = !!s.preventSleep;
    if (s.autoReloadMin !== undefined) config.system.autoReloadMin = Math.max(0, Math.min(1440, Number(s.autoReloadMin) || 0));
    if (s.autostart !== undefined) system.setAutostart(!!s.autostart);
  }
  if (patch.notify) {
    const n = patch.notify;
    if (n.desktop !== undefined) config.notify.desktop = !!n.desktop;
    if (n.accountDown !== undefined) config.notify.accountDown = !!n.accountDown;
    if (n.discordWebhook !== undefined) {
      const w = String(n.discordWebhook).trim();
      if (w && !validWebhook(w)) return { ok: false, error: 'Webhook do Discord inválido. Copie em Discord → Configurações do canal → Integrações → Webhooks.' };
      config.notify.discordWebhook = w;
    }
  }
  if (patch.account) {
    const { idx, name, url, extensions: exts } = patch.account;
    const a = config.accounts[idx];
    if (!a) return { ok: false, error: 'Conta inválida' };
    let reload = false;
    if (name !== undefined && String(name).trim()) a.name = String(name).trim().slice(0, 30);
    if (url !== undefined) {
      const u = safeUrl(url);
      if (!u) return { ok: false, error: 'O endereço precisa começar com https://' };
      if (u !== a.url) { a.url = u; reload = true; }
    }
    if (Array.isArray(exts)) {
      a.extensions = exts.filter((id) => /^[a-p]{32}$/.test(id));
      if (await syncExtensions(idx)) reload = true;
    }
    if (reload && a.enabled) startAccount(idx);
  }
  saveConfig();
  applySystem();
  layout();
  sendState();
  return out;
});

async function remoteInfo() {
  const info = await remote.info();
  const qr = info.urls[0] ? await QRCode.toDataURL(info.urls[0], { margin: 1, width: 220 }) : null;
  return { ...info, password: config.remote.password, qr };
}
ipcMain.handle('remote:info', () => remoteInfo());
ipcMain.handle('remote:set', async (_e, patch) => {
  if (patch.enabled !== undefined) {
    config.remote.enabled = !!patch.enabled;
    if (config.remote.enabled && !config.remote.password) config.remote.password = newPassword();
  }
  if (patch.port !== undefined) {
    const port = Number(patch.port);
    if (!Number.isInteger(port) || port < 1024 || port > 65535) return { ok: false, error: 'Porta entre 1024 e 65535' };
    config.remote.port = port;
  }
  if (patch.newPassword) config.remote.password = newPassword(); // desloga todos os celulares
  saveConfig();
  remote.sync();
  await new Promise((r) => setTimeout(r, 300));
  return { ok: true, info: await remoteInfo() };
});

ipcMain.handle('ext:add', async (_e, input) => {
  const id = extensions.parseId(input);
  if (!id) return { ok: false, error: 'Cole o link da extensão na Chrome Web Store (ou o id de 32 letras).' };
  try {
    const e = await extensions.ensure(id);
    sendState();
    return { ok: true, ext: { id: e.id, name: e.name, version: e.version, source: e.source } };
  } catch (err) {
    return { ok: false, error: err.message };
  }
});

ipcMain.handle('ext:remove', async (_e, id) => {
  config.accounts.forEach((a) => { a.extensions = (a.extensions || []).filter((x) => x !== id); });
  for (let i = 0; i < N; i++) if (await syncExtensions(i)) startAccount(i);
  extensions.remove(id);
  saveConfig();
  sendState();
  return { ok: true };
});

ipcMain.handle('notify:test', async () => {
  if (!config.notify.discordWebhook) return { ok: false, error: 'Salve um webhook do Discord primeiro.' };
  try {
    await sendDiscord(config.notify.discordWebhook, '✅ Teste do **Pokeidle Grid**: os avisos vão chegar aqui.');
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err.message };
  }
});

// ---------- App ----------

app.setName('Pokeidle Grid');
if (!app.requestSingleInstanceLock()) {
  app.quit(); // já está aberto: a outra instância mostra a janela
} else {
  app.on('second-instance', showMain);
  app.whenReady().then(createWindow);
  app.on('before-quit', () => { quitting = true; });
  app.on('window-all-closed', () => { if (!config?.system.closeToTray || quitting) app.quit(); });
}
