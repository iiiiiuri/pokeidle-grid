// Pokeidle Grid — até 4 contas do pokeidle.io numa janela só, cada uma com sessão isolada.
const { app, BaseWindow, WebContentsView, session, ipcMain, shell, Menu } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { createUpdater } = require('./updater');

const GAME_URL = 'https://pokeidle.io/app';
const TOOLBAR_H = 40;
const GAP = 2;
const N = 4;

// Modos de economia, para a conta ativa (com o foco) e para as outras.
// fps: limite de quadros por segundo (0 = sem limite). pauseLoops: pausa animações decorativas em loop.
const FPS_MODES = {
  normal: { active: { fps: 0, pauseLoops: false }, other: { fps: 0, pauseLoops: false } },
  economia: { active: { fps: 30, pauseLoops: false }, other: { fps: 30, pauseLoops: true } },
  maxima: { active: { fps: 15, pauseLoops: true }, other: { fps: 5, pauseLoops: true } },
};
// Link de apoio (vem do campo "funding" do package.json). Abre no navegador padrão.
const SUPPORT_URL = require('../package.json').funding.url;

// Extensões que tentamos importar do navegador do usuário (Chrome Web Store id -> nome).
const EXTENSIONS = {
  mhnplloljgchpfpcpbhmcokmnefodjnh: '/hunt for PokeIdle',
};

const configPath = () => path.join(app.getPath('userData'), 'config.json');

function loadConfig() {
  const def = {
    accounts: Array.from({ length: N }, (_, i) => ({ name: `Pokeidle${i + 1}`, enabled: true })),
    layout: 'grid',
    focus: 0,
    fpsMode: 'economia',
    bounds: { width: 1600, height: 960 },
  };
  try {
    const c = JSON.parse(fs.readFileSync(configPath(), 'utf8'));
    return { ...def, ...c, accounts: def.accounts.map((a, i) => ({ ...a, ...(c.accounts || [])[i] })) };
  } catch {
    return def;
  }
}

let config;
function saveConfig() {
  fs.mkdirSync(path.dirname(configPath()), { recursive: true });
  fs.writeFileSync(configPath(), JSON.stringify(config, null, 2));
}

// ---------- Extensões ----------

function cmpVersion(a, b) {
  const pa = a.split(/[._]/).map(Number), pb = b.split(/[._]/).map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] || 0) - (pb[i] || 0);
    if (d) return d;
  }
  return 0;
}

// Procura a versão mais nova da extensão nos perfis dos navegadores Chromium instalados.
function findInBrowsers(id) {
  const roots = [
    '.config/google-chrome', '.config/google-chrome-beta', '.config/chromium',
    '.config/BraveSoftware/Brave-Browser', '.config/vivaldi', '.config/microsoft-edge',
    'snap/chromium/common/chromium', '.var/app/com.google.Chrome/config/google-chrome',
  ].map((r) => path.join(os.homedir(), r));
  let best = null;
  for (const root of roots) {
    let profiles = [];
    try { profiles = fs.readdirSync(root); } catch { continue; }
    for (const p of profiles) {
      const extDir = path.join(root, p, 'Extensions', id);
      let versions = [];
      try { versions = fs.readdirSync(extDir); } catch { continue; }
      for (const v of versions) {
        const dir = path.join(extDir, v);
        if (!fs.existsSync(path.join(dir, 'manifest.json'))) continue;
        const ver = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8')).version;
        if (!best || cmpVersion(ver, best.version) > 0) best = { dir, version: ver };
      }
    }
  }
  return best;
}

// Copia a extensão para a pasta do app (só se a do navegador for mais nova) e devolve o caminho.
function prepareExtensions() {
  const out = [];
  const base = path.join(app.getPath('userData'), 'extensions');
  for (const [id, name] of Object.entries(EXTENSIONS)) {
    const dest = path.join(base, id);
    let local = null;
    try { local = JSON.parse(fs.readFileSync(path.join(dest, 'manifest.json'), 'utf8')).version; } catch {}
    const found = findInBrowsers(id);
    if (found && (!local || cmpVersion(found.version, local) > 0)) {
      fs.rmSync(dest, { recursive: true, force: true });
      fs.cpSync(found.dir, dest, { recursive: true });
      fs.rmSync(path.join(dest, '_metadata'), { recursive: true, force: true });
      local = found.version;
    }
    // Pastas extras: userData/extensions/<qualquer>/manifest.json também são carregadas.
    out.push({ id, name, dir: local ? dest : null, version: local });
  }
  try {
    for (const d of fs.readdirSync(base)) {
      if (EXTENSIONS[d]) continue;
      const dir = path.join(base, d);
      if (fs.existsSync(path.join(dir, 'manifest.json'))) {
        const m = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
        out.push({ id: d, name: m.name, dir, version: m.version });
      }
    }
  } catch {}
  return out;
}

async function loadExtensionsInto(ses, exts) {
  const api = ses.extensions || ses; // Electron novo: ses.extensions; antigo: ses.loadExtension
  const loaded = [];
  for (const e of exts) {
    if (!e.dir) continue;
    try {
      await api.loadExtension(e.dir, { allowFileAccess: false });
      loaded.push(e.name);
    } catch (err) {
      console.error(`Falha ao carregar ${e.name}:`, err.message);
    }
  }
  return loaded;
}

// ---------- Janela ----------

let win, toolbar;
const views = [];
let extStatus = [];
let updater = null;
let activeIdx = 0; // conta com o foco do teclado (ou a conta focada no modo foco)

function fpsFor(i) {
  const m = FPS_MODES[config.fpsMode] || FPS_MODES.normal;
  return i === activeIdx ? m.active : m.other;
}
function applyFps() {
  views.forEach((v, i) => v && !v.webContents.isDestroyed() && v.webContents.send('fps', fpsFor(i)));
}
function setActive(i) {
  if (activeIdx === i) return;
  activeIdx = i;
  applyFps();
}

function chromeLikeUA() {
  return session.defaultSession.getUserAgent()
    .replace(/\sElectron\/\S+/, '')
    .replace(new RegExp(`\\s${app.getName().replace(/\s/g, '.?')}\\/\\S+`, 'i'), '')
    .replace(/\spokeidle-grid\/\S+/i, '');
}

function layout() {
  if (!win) return;
  const { width, height } = win.getContentBounds();
  toolbar.setBounds({ x: 0, y: 0, width, height: TOOLBAR_H });
  const H = height - TOOLBAR_H;
  const active = views.map((v, i) => i).filter((i) => config.accounts[i].enabled);

  views.forEach((v) => v && v.setVisible(false));
  if (!active.length) return;

  if (config.layout === 'focus' && active.includes(config.focus)) {
    const v = views[config.focus];
    v.setVisible(true);
    v.setBounds({ x: 0, y: TOOLBAR_H, width, height: H });
    return;
  }

  // Grade: 1 conta = cheia, 2 = lado a lado, 3-4 = 2x2.
  const cols = active.length === 1 ? 1 : 2;
  const rows = active.length <= 2 ? 1 : 2;
  const w = Math.floor((width - GAP * (cols - 1)) / cols);
  const h = Math.floor((H - GAP * (rows - 1)) / rows);
  active.forEach((idx, k) => {
    const c = k % cols, r = Math.floor(k / cols);
    const v = views[idx];
    v.setVisible(true);
    v.setBounds({ x: c * (w + GAP), y: TOOLBAR_H + r * (h + GAP), width: w, height: h });
  });
}

function sendState() {
  if (!toolbar) return;
  toolbar.webContents.send('state', {
    accounts: config.accounts,
    layout: config.layout,
    focus: config.focus,
    extensions: extStatus,
    update: updater ? updater.state() : null,
    fpsMode: config.fpsMode,
  });
}

function setLayout(mode, idx) {
  config.layout = mode;
  if (typeof idx === 'number') config.focus = idx;
  if (mode === 'focus') setActive(config.focus);
  saveConfig();
  layout();
  sendState();
  if (mode === 'focus') views[config.focus]?.webContents.focus();
}

// Atalhos que funcionam com o foco em qualquer conta.
function handleShortcut(event, input, idx) {
  if (input.type !== 'keyDown') return;
  const ctrl = input.control || input.meta;
  if (ctrl && /^[1-4]$/.test(input.key)) {
    setLayout('focus', Number(input.key) - 1);
  } else if (ctrl && input.key.toLowerCase() === 'g') {
    setLayout('grid');
  } else if (input.key === 'F5' && typeof idx === 'number') {
    views[idx].webContents.reload();
  } else if (ctrl && input.shift && input.key.toLowerCase() === 'i' && typeof idx === 'number') {
    views[idx].webContents.toggleDevTools();
  } else {
    return;
  }
  event.preventDefault();
}

async function createAccountView(i, exts, ua) {
  const ses = session.fromPartition(`persist:conta${i + 1}`);
  ses.setUserAgent(ua);
  const loaded = await loadExtensionsInto(ses, exts);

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
  // Links para fora do jogo abrem no navegador padrão; janelas do próprio jogo ficam na conta.
  wc.setWindowOpenHandler(({ url }) => {
    if (/^https:\/\/([^/]+\.)?pokeidle\.io\//.test(url)) {
      wc.loadURL(url);
    } else if (/^https?:/.test(url)) {
      shell.openExternal(url);
    }
    return { action: 'deny' };
  });
  wc.on('context-menu', (_e, p) => {
    Menu.buildFromTemplate([
      { label: `${config.accounts[i].name}`, enabled: false },
      { type: 'separator' },
      { label: 'Recarregar (F5)', click: () => wc.reload() },
      { label: 'Voltar ao jogo', click: () => wc.loadURL(GAME_URL) },
      { label: config.layout === 'focus' ? 'Voltar à grade (Ctrl+G)' : `Focar esta conta (Ctrl+${i + 1})`,
        click: () => (config.layout === 'focus' ? setLayout('grid') : setLayout('focus', i)) },
      { type: 'separator' },
      { label: 'Copiar', role: 'copy', enabled: p.editFlags.canCopy },
      { label: 'Colar', role: 'paste', enabled: p.editFlags.canPaste },
      { type: 'separator' },
      { label: 'Ferramentas de desenvolvedor', click: () => wc.toggleDevTools() },
    ]).popup();
  });
  win.contentView.addChildView(v);
  views[i] = v;
  if (config.accounts[i].enabled) wc.loadURL(GAME_URL);
  return loaded;
}

async function createWindow() {
  config = loadConfig();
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

  const exts = prepareExtensions();
  const ua = chromeLikeUA();
  let loaded = [];
  for (let i = 0; i < N; i++) loaded = await createAccountView(i, exts, ua);
  extStatus = exts.map((e) => ({ name: e.name, version: e.version, ok: loaded.includes(e.name) }));

  updater = createUpdater(sendState);
  layout();
  sendState();
  win.on('resize', layout);
  win.on('maximize', layout);
  win.on('unmaximize', layout);
  const remember = () => {
    config.maximized = win.isMaximized();
    if (!config.maximized) {
      const b = win.getBounds();
      config.bounds = { width: b.width, height: b.height };
    }
    saveConfig();
  };
  win.on('resized', remember);
  win.on('close', remember);
  win.on('closed', () => app.quit());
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
    res.push({ conta: i + 1, url: wc.getURL(), hunt, bounds: views[i].getBounds(), visible: views[i].getVisible?.() });
    fs.writeFileSync(path.join(dir, `conta${i + 1}.png`), (await wc.capturePage()).toPNG());
  }
  fs.writeFileSync(path.join(dir, 'toolbar.png'), (await toolbar.webContents.capturePage()).toPNG());
  console.log('SELFTEST', JSON.stringify({ ext: extStatus, ua: views[0].webContents.getUserAgent(), res }, null, 1));
  app.quit();
}

ipcMain.on('layout', (_e, mode, idx) => setLayout(mode, idx));
ipcMain.on('reload', (_e, idx) => {
  if (idx === 'all') views.forEach((v, i) => config.accounts[i].enabled && v.webContents.reload());
  else views[idx]?.webContents.reload();
});
ipcMain.on('rename', (_e, idx, name) => {
  name = String(name).trim().slice(0, 30);
  if (name) config.accounts[idx].name = name;
  saveConfig();
  sendState();
});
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
ipcMain.on('toggle', (_e, idx) => {
  const a = config.accounts[idx];
  a.enabled = !a.enabled;
  const wc = views[idx].webContents;
  if (a.enabled) wc.loadURL(GAME_URL);
  else wc.loadURL('about:blank'); // desliga a conta sem apagar o login
  if (!a.enabled && config.layout === 'focus' && config.focus === idx) config.layout = 'grid';
  saveConfig();
  layout();
  sendState();
});

app.setName('Pokeidle Grid');
app.whenReady().then(createWindow);
app.on('window-all-closed', () => app.quit());
