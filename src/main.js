// Pokeidle Grid — até 4 contas de jogos idle de navegador numa janela só, cada uma com sessão isolada.
const {
  app, BaseWindow, BrowserWindow, WebContentsView, session, ipcMain, shell, Menu, screen, net,
} = require('electron');
const path = require('path');
const fs = require('fs');
const { createUpdater } = require('./updater');
const extensions = require('./extensions');
const monitor = require('./monitor');
const system = require('./system');
const { notify, sendDiscord, sendNtfy, validWebhook, validTopic, validServer } = require('./notify');
const supplies = require('./supplies');
const streams = require('./streams');
const lives = new streams.LiveWatcher();
const { createRemote, newPassword } = require('./remote');
const QRCode = require('qrcode');

const GAME_URL = 'https://pokeidle.io/app';
const TOOLBAR_H = 40;
const GAP = 2;
// O jogo permite no máximo 4 contas por jogador. Passar disso pode dar banimento permanente.
const N = 4;
const LAYOUTS = ['grid', 'columns', 'rows', 'spotlight', 'focus'];
const HEADER_H = 28;
// Cores das contas (para reconhecer cada uma de relance).
const ACCOUNT_COLORS = ['#4f6ef7', '#ffcb3d', '#3ecf6e', '#e8569b', '#a78bfa', '#22c3d6', '#f0883e', '#f05252'];
const ACCENTS = ['#4f6ef7', '#8b5cf6', '#10b981', '#f59e0b', '#ef4444', '#ec4899', '#06b6d4'];
const ZOOMS = [0.5, 0.6, 0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5];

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
const REPO_URL = 'https://github.com/iiiiiuri/pokeidle-grid';

// ---------- Configuração ----------

const configPath = () => path.join(app.getPath('userData'), 'config.json');

function defaults() {
  return {
    accounts: Array.from({ length: N }, (_, i) => ({
      name: `Pokeidle${i + 1}`, enabled: true, url: GAME_URL, extensions: [extensions.HUNT_ID],
      color: ACCOUNT_COLORS[i], zoom: 1,
    })),
    order: Array.from({ length: N }, (_, i) => i),
    layout: 'grid',
    lastLayout: 'grid',
    focus: 0,
    ui: { accent: ACCENTS[0], compactToolbar: false, tileHeader: true, gap: 4, showShortcuts: true },
    fpsMode: 'economia',
    lite: true,
    bounds: { width: 1600, height: 960 },
    system: { closeToTray: false, preventSleep: false, autoReloadMin: 0 },
    notify: {
      desktop: true, discordWebhook: '', accountDown: true,
      supplies: true, lowBalls: 100, lowItems: 10, internet: true,
      bonus: true, bonusWarnMin: 10, lives: true,
      ntfy: { enabled: false, server: 'https://ntfy.sh', topic: '', token: '' },
    },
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
    notify: { ...def.notify, ...c.notify, ntfy: { ...def.notify.ntfy, ...c.notify?.ntfy } },
    report: { ...def.report, ...c.report },
    remote: { ...def.remote, ...c.remote },
    ui: { ...def.ui, ...c.ui },
    order: validOrder(c.order) ? c.order : def.order,
    accounts: def.accounts.map((a, i) => ({ ...a, ...(c.accounts || [])[i] })),
  };
}

function validOrder(o) {
  return Array.isArray(o) && o.length === N && [...o].sort().every((v, i) => v === i);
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
const headers = []; // cabeçalho em cima de cada conta (nome, status, botões)
const loadedExt = Array.from({ length: N }, () => new Map()); // id da biblioteca -> id no Electron
const runtime = Array.from({ length: N }, () => ({ status: 'off', lastReload: Date.now(), since: Date.now(), watch: new supplies.Watcher(), bonus: new streams.BonusWatcher(), streams: null }));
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

// Contas ligadas, na ordem escolhida pelo usuário.
const enabledIdx = () => config.order.filter((i) => config.accounts[i].enabled);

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

// Zoom da conta: dir +1/-1 anda na escala, 0 volta a 100%.
function zoomAccount(i, dir) {
  const a = config.accounts[i];
  if (!a) return;
  const cur = ZOOMS.reduce((best, z) => (Math.abs(z - a.zoom) < Math.abs(best - a.zoom) ? z : best), 1);
  const k = ZOOMS.indexOf(cur);
  a.zoom = dir === 0 ? 1 : ZOOMS[Math.max(0, Math.min(ZOOMS.length - 1, k + dir))];
  views[i]?.webContents.setZoomFactor(a.zoom);
  saveConfig();
  sendState();
}

function moveAccount(i, dir) {
  const k = config.order.indexOf(i);
  const j = k + dir;
  if (k < 0 || j < 0 || j >= N) return;
  [config.order[k], config.order[j]] = [config.order[j], config.order[k]];
  saveConfig();
  layout();
  sendState();
}

// ---------- Layout ----------

// Retângulos de cada conta para o layout atual.
function tileRects(active, x0, y0, W, H, gap) {
  const n = active.length;
  const rects = {};
  const put = (idx, x, y, w, h) => { rects[idx] = { x: Math.round(x), y: Math.round(y), width: Math.round(w), height: Math.round(h) }; };
  if (!n) return rects;
  let mode = config.layout;
  if (mode === 'focus' && !active.includes(config.focus)) mode = config.lastLayout === 'focus' ? 'grid' : config.lastLayout;
  if (mode === 'focus') { put(config.focus, x0, y0, W, H); return rects; }
  if (mode === 'spotlight' && n > 1) {
    const main = active.includes(config.focus) ? config.focus : active[0];
    const rest = active.filter((i) => i !== main);
    const sideW = Math.max(260, Math.round(W * 0.28));
    const mainW = W - sideW - gap;
    put(main, x0, y0, mainW, H);
    const h = (H - gap * (rest.length - 1)) / rest.length;
    rest.forEach((idx, k) => put(idx, x0 + mainW + gap, y0 + k * (h + gap), sideW, h));
    return rects;
  }
  let cols, rows;
  if (mode === 'columns') { cols = n; rows = 1; }
  else if (mode === 'rows') { cols = 1; rows = n; }
  else { cols = n === 1 ? 1 : 2; rows = Math.ceil(n / cols); }
  const w = (W - gap * (cols - 1)) / cols;
  const h = (H - gap * (rows - 1)) / rows;
  active.forEach((idx, k) => {
    const c = k % cols, r = Math.floor(k / cols);
    // Na grade com 3 contas, a última ocupa a linha inteira.
    const span = mode === 'grid' && n === 3 && k === 2 ? 2 : 1;
    put(idx, x0 + c * (w + gap), y0 + r * (h + gap), w * span + gap * (span - 1), h);
  });
  return rects;
}

function layout() {
  if (!win) return;
  const { width, height } = win.getContentBounds();
  toolbar.setBounds({ x: 0, y: 0, width, height: TOOLBAR_H });
  const gap = Number(config.ui.gap) || 0;
  const rects = tileRects(enabledIdx(), 0, TOOLBAR_H + gap, width, height - TOOLBAR_H - gap, gap);
  const hh = config.ui.tileHeader ? HEADER_H : 0;
  for (let i = 0; i < N; i++) {
    const r = rects[i];
    const v = views[i], hd = headers[i];
    if (!v) continue;
    if (!r) { v.setVisible(false); hd?.setVisible(false); continue; }
    v.setVisible(true);
    v.setBounds({ x: r.x, y: r.y + hh, width: r.width, height: Math.max(0, r.height - hh) });
    if (hd) {
      hd.setVisible(!!hh);
      if (hh) hd.setBounds({ x: r.x, y: r.y, width: r.width, height: hh });
    }
  }
  applyFps();
  updateTitle();
}

function updateTitle() {
  if (!win) return;
  const on = enabledIdx();
  const playing = on.filter((i) => runtime[i].status === 'ok').length;
  win.setTitle(on.length ? `Pokeidle Grid · ${playing}/${on.length} jogando` : 'Pokeidle Grid');
}

function setLayout(mode, idx) {
  if (mode === 'unfocus') mode = config.lastLayout && config.lastLayout !== 'focus' ? config.lastLayout : 'grid';
  if (!LAYOUTS.includes(mode)) return;
  if (mode === 'focus' && config.layout !== 'focus') config.lastLayout = config.layout;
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
    accounts: config.accounts.map((a, i) => ({ ...a, status: runtime[i].status, supplies: runtime[i].watch.summary(),
      streams: runtime[i].streams && { twitch: streams.summarize(runtime[i].streams.twitch), kick: streams.summarize(runtime[i].streams.kick) },
    })),
    lives: lives.list(),
    layout: config.layout,
    lastLayout: config.lastLayout,
    focus: config.focus,
    order: config.order,
    ui: config.ui,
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
  for (const w of [toolbar?.webContents, reportWin?.webContents, settingsWin?.webContents, ...headers.map((h) => h?.webContents)]) {
    if (w && !w.isDestroyed()) w.send('state', s);
  }
  updateTitle();
}

// ---------- Atalhos ----------

function handleShortcut(event, input, idx) {
  if (input.type !== 'keyDown') return;
  const ctrl = input.control || input.meta;
  const k = input.key.toLowerCase();
  if (ctrl && /^[1-4]$/.test(input.key)) setLayout('focus', config.order[Number(input.key) - 1]); // Ctrl+N = N-ésima na tela
  else if (ctrl && k === 'g') setLayout('grid');
  else if (ctrl && k === 'l') setLayout('columns');
  else if (ctrl && k === 'k') setLayout('spotlight', typeof idx === 'number' ? idx : config.focus);
  else if (ctrl && k === ',') openSettings();
  else if (input.key === 'Escape' && config.layout === 'focus') setLayout('unfocus');
  else if (ctrl && (k === '=' || k === '+') && typeof idx === 'number') zoomAccount(idx, +1);
  else if (ctrl && k === '-' && typeof idx === 'number') zoomAccount(idx, -1);
  else if (ctrl && k === '0' && typeof idx === 'number') zoomAccount(idx, 0);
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
    const o = (title, tags, priority = 4) => ({ title: `${name} · ${title}`, tags, priority });
    if (status === 'crashed') notify(config, `crash${i}`, `⚠️ ${name} parou (a página fechou). Recarregando sozinha.`, o('parou', ['warning']));
    if (status === 'unresponsive') notify(config, `hang${i}`, `⚠️ ${name} travou e não responde.`, o('travou', ['warning']));
    if (status === 'login' && prev === 'ok') notify(config, `login${i}`, `🔒 ${name} saiu da conta (caiu no login). Entre de novo para voltar a farmar.`, o('caiu no login', ['lock'], 5));
    if (status === 'error') notify(config, `err${i}`, `⚠️ ${name} não conseguiu carregar o jogo.`, o('não carregou', ['warning']));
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

// Menu da conta (botão direito na conta ou ⋯ no cabeçalho).
function accountMenu(i, _parent, p) {
  const wc = views[i]?.webContents;
  if (!wc) return;
  const a = config.accounts[i];
  const focused = config.layout === 'focus' && config.focus === i;
  const items = [
    { label: a.name, enabled: false },
    { type: 'separator' },
    { label: 'Recarregar', accelerator: 'F5', click: () => reloadAccount(i) },
    { label: 'Voltar ao jogo', click: () => wc.loadURL(a.url) },
    { label: focused ? 'Sair do foco' : 'Focar esta conta', accelerator: focused ? 'Esc' : `CmdOrCtrl+${i + 1}`,
      click: () => (focused ? setLayout('unfocus') : setLayout('focus', i)) },
    { label: 'Destacar esta conta', accelerator: 'CmdOrCtrl+K', click: () => setLayout('spotlight', i) },
    { type: 'separator' },
    { label: 'Zoom', submenu: [
      ...ZOOMS.map((z) => ({ label: `${Math.round(z * 100)}%`, type: 'radio', checked: Math.abs((a.zoom || 1) - z) < 0.001,
        click: () => { a.zoom = z; wc.setZoomFactor(z); saveConfig(); sendState(); } })),
    ] },
    { label: 'Mover para a esquerda', enabled: config.order.indexOf(i) > 0, click: () => moveAccount(i, -1) },
    { label: 'Mover para a direita', enabled: config.order.indexOf(i) < N - 1, click: () => moveAccount(i, +1) },
    { type: 'separator' },
    ...(p ? [
      { label: 'Copiar', role: 'copy', enabled: p.editFlags.canCopy },
      { label: 'Colar', role: 'paste', enabled: p.editFlags.canPaste },
      { type: 'separator' },
    ] : []),
    { label: a.enabled ? 'Desligar conta' : 'Ligar conta', click: () => toggleAccount(i) },
    { label: 'Configurações da conta…', click: () => openSettings(`conta-${i}`) },
    { label: 'Ferramentas de desenvolvedor', click: () => wc.toggleDevTools() },
  ];
  Menu.buildFromTemplate(items).popup();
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
  wc.on('dom-ready', () => {
    wc.setZoomFactor(config.accounts[i].zoom || 1);
    if (config.accounts[i].enabled) setTimeout(() => checkAccount(i), 1500);
  });
  wc.on('did-stop-loading', () => config.accounts[i].enabled && checkAccount(i));
  wc.on('did-fail-load', (_e, code, _d, _u, isMain) => { if (isMain && code !== -3 && config.accounts[i].enabled) setStatus(i, 'error'); });
  wc.on('render-process-gone', (_e, d) => {
    if (d.reason === 'clean-exit') return;
    setStatus(i, 'crashed');
    setTimeout(() => config.accounts[i].enabled && reloadAccount(i), 5000);
  });
  wc.on('unresponsive', () => setStatus(i, 'unresponsive'));
  wc.on('responsive', () => checkAccount(i));
  wc.on('context-menu', (_e, p) => accountMenu(i, null, p));
  win.contentView.addChildView(v);
  views[i] = v;

  const hd = new WebContentsView({
    webPreferences: { preload: path.join(__dirname, 'toolbar-preload.js'), contextIsolation: true, sandbox: true },
  });
  hd.setBackgroundColor('#17191e');
  hd.webContents.on('before-input-event', (e, input) => handleShortcut(e, input, i));
  hd.webContents.loadFile(path.join(__dirname, 'header.html'), { query: { i: String(i) } });
  hd.webContents.on('did-finish-load', sendState);
  win.contentView.addChildView(hd);
  headers[i] = hd;
}

// Conta logada? Olha se a página está mostrando um campo de senha (tela de login).
// Na tela de login = um campo de senha VISÍVEL. O pokeidle deixa o formulário de login escondido
// na página o tempo todo, então só "existir" um campo de senha não quer dizer nada.
const LOGIN_VISIBLE_JS = `[...document.querySelectorAll('input[type="password"]')].some((e) =>
  e.checkVisibility ? e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) : e.offsetParent !== null)`;

async function checkAccount(i) {
  const wc = views[i]?.webContents;
  if (!wc || wc.isDestroyed() || !config.accounts[i].enabled) return;
  if (['crashed', 'unresponsive'].includes(runtime[i].status)) return;
  try {
    const login = await wc.executeJavaScript(LOGIN_VISIBLE_JS, true);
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
  const targets = [toolbar?.webContents, reportWin?.webContents, settingsWin?.webContents, ...headers.map((h) => h?.webContents)];
  for (const w of targets) if (w && !w.isDestroyed()) w.send('metrics', s.metrics);
}

// Itens da hunt e se a conta está caçando (lido do estado que a /hunt recebe; nada é enviado ao jogo).
async function tickSupplies() {
  const limits = { lowBalls: Number(config.notify.lowBalls) || 0, lowItems: Number(config.notify.lowItems) || 0 };
  let changed = false;
  for (const i of enabledIdx()) {
    const wc = views[i]?.webContents;
    if (!wc || wc.isDestroyed() || runtime[i].status !== 'ok') continue;
    let snap;
    try { snap = await wc.executeJavaScript(supplies.SNAPSHOT_JS, true); } catch { continue; }
    const w = runtime[i].watch;
    const before = JSON.stringify([w.summary(), runtime[i].streams]);
    const alerts = config.notify.supplies ? w.update(snap, limits) : (w.update(snap, limits), []);
    runtime[i].streams = snap?.streams || null;
    if (JSON.stringify([w.summary(), runtime[i].streams]) !== before) changed = true;
    const bonusAlerts = runtime[i].bonus.update(runtime[i].streams, Number(config.notify.bonusWarnMin) || 0);
    if (config.notify.bonus) alerts.push(...bonusAlerts);
    const name = config.accounts[i].name;
    for (const a of alerts) {
      notify(config, `sup${i}-${a.key}`, `${name}: ${a.text}`, { title: `${name} · ${a.title}`, priority: a.priority, tags: a.tags, cooldownMs: 60 * 1000 });
    }
  }
  // Lives oficiais: são as mesmas para todas as contas, então o aviso é um só.
  const before = JSON.stringify(lives.list());
  const started = lives.update(enabledIdx().map((i) => runtime[i].streams));
  if (JSON.stringify(lives.list()) !== before) changed = true;
  if (config.notify.lives) {
    for (const a of started) notify(config, a.key, a.text, { title: a.title, priority: a.priority, tags: a.tags, click: a.click, cooldownMs: 60 * 60 * 1000 });
  }
  if (changed) sendState();
}

// Internet: avisa quando volta (enquanto está fora, nenhum aviso sai) e recarrega quem não carregou.
let offlineSince = 0;
function tickInternet() {
  const online = net.isOnline();
  if (!online) { offlineSince ||= Date.now(); return; }
  if (!offlineSince) return;
  const min = Math.round((Date.now() - offlineSince) / 60000);
  const at = new Date(offlineSince).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  offlineSince = 0;
  const stuck = enabledIdx().filter((i) => ['error', 'crashed', 'unresponsive', 'loading'].includes(runtime[i].status));
  stuck.forEach(reloadAccount);
  if (config.notify.internet && min >= 1) {
    const extra = stuck.length ? ` Recarreguei: ${stuck.map((i) => config.accounts[i].name).join(', ')}.` : '';
    notify(config, 'internet', `🌐 A internet caiu às ${at} e voltou depois de ${min} min.${extra}`, { title: 'internet voltou', tags: ['globe_with_meridians'], priority: 3 });
  }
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

function openSettings(section) {
  const go = () => section && settingsWin.webContents.send('goto', String(section));
  if (settingsWin) { settingsWin.show(); settingsWin.focus(); go(); return; }
  settingsWin = new BrowserWindow({
    width: 920, height: 720, minWidth: 720, minHeight: 480,
    title: 'Configurações · Pokeidle Grid', backgroundColor: '#17191e',
    autoHideMenuBar: true, icon: path.join(__dirname, 'icon.png'),
    webPreferences: { preload: path.join(__dirname, 'panel-preload.js'), contextIsolation: true, sandbox: true },
  });
  settingsWin.loadFile(path.join(__dirname, 'settings.html'));
  settingsWin.webContents.on('did-finish-load', () => { sendState(); go(); });
  settingsWin.on('closed', () => { settingsWin = null; });
}

function openReport() {
  if (reportWin) { reportWin.show(); return; }
  const b = config.report.bounds;
  const wa = screen.getPrimaryDisplay().workArea;
  reportWin = new BrowserWindow({
    width: b?.width || 340, height: b?.height || 300,
    x: b?.x ?? wa.x + wa.width - 360, y: b?.y ?? wa.y + 20,
    title: 'Relatório · Pokeidle Grid', backgroundColor: '#17191e', alwaysOnTop: true, icon: path.join(__dirname, 'icon.png'),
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
  system.installDesktopIntegration(path.join(__dirname, 'icon.png'), path.join(__dirname, 'ui', 'logo.svg'));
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
  setInterval(tickSupplies, 30000);
  setInterval(tickInternet, 10000);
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
  // Print da janela inteira em cada layout: junta as views num canvas da janela de configurações.
  const before = { layout: config.layout, lastLayout: config.lastLayout, focus: config.focus };
  for (const mode of LAYOUTS) {
    setLayout(mode, enabledIdx()[0]);
    await new Promise((r) => setTimeout(r, 1500));
    const parts = [];
    for (const v of [toolbar, ...headers, ...views]) {
      if (!v || v.webContents.isDestroyed() || v.getVisible?.() === false) continue;
      const b = v.getBounds();
      if (!b.width || !b.height) continue;
      parts.push({ b, url: (await v.webContents.capturePage()).toDataURL() });
    }
    const [w, h] = win.getContentSize();
    const png = await settingsWin.webContents.executeJavaScript(`(async () => {
      const c = document.createElement('canvas'); c.width = ${w}; c.height = ${h};
      const g = c.getContext('2d'); g.fillStyle = '#121317'; g.fillRect(0, 0, c.width, c.height);
      for (const p of ${JSON.stringify(parts)}) {
        const im = new Image(); im.src = p.url; await im.decode();
        g.drawImage(im, p.b.x, p.b.y, p.b.width, p.b.height);
      }
      return c.toDataURL('image/png');
    })()`);
    fs.writeFileSync(path.join(dir, `janela-${mode}.png`), Buffer.from(png.split(',')[1], 'base64'));
  }
  Object.assign(config, before);
  saveConfig();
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
function setFpsMode(mode) {
  if (!FPS_MODES[mode]) return false;
  config.fpsMode = mode;
  saveConfig();
  applyFps();
  sendState();
  return true;
}
ipcMain.on('fps-mode', (_e, mode) => setFpsMode(mode));
ipcMain.handle('fps:set', (_e, mode) => ({ ok: setFpsMode(mode) }));
// Só abre endereços conhecidos: a página não escolhe a URL.
const LINKS = {
  repo: REPO_URL,
  transparency: REPO_URL + '#transparência',
  releases: REPO_URL + '/releases',
  support: SUPPORT_URL,
};
ipcMain.on('open-link', (_e, key) => { if (LINKS[key]) shell.openExternal(LINKS[key]); });
// Abre a live no seu navegador (onde você está logado na Twitch/Kick). Só twitch.tv e kick.com.
ipcMain.on('open-stream', (_e, plat, id) => { const u = streams.streamUrl(plat, id); if (u) shell.openExternal(u); });
ipcMain.on('lives-menu', () => {
  const list = lives.list();
  const items = list.length
    ? list.map((l) => ({ label: `${l.nome} · ${streams.PLATS[l.plat].nome}`, click: () => shell.openExternal(l.url) }))
    : [{ label: 'Nenhuma live oficial no ar agora', enabled: false }];
  items.push({ type: 'separator' }, { label: 'Como funciona o bônus…', click: () => openSettings('lives') });
  Menu.buildFromTemplate(items).popup();
});
ipcMain.on('update', () => updater?.action());
ipcMain.on('support', () => shell.openExternal(SUPPORT_URL));
ipcMain.on('open-settings', (_e, section) => openSettings(section));
ipcMain.on('zoom', (_e, idx, dir) => zoomAccount(idx, dir));
ipcMain.on('move', (_e, idx, dir) => moveAccount(idx, dir));
ipcMain.on('account-menu', (e, idx) => accountMenu(idx, BrowserWindow.fromWebContents(e.sender)));
ipcMain.on('toggle-report', () => toggleReport());
ipcMain.on('show-main', (_e, idx) => { showMain(); if (typeof idx === 'number') setLayout('focus', idx); });

// Configurações
ipcMain.handle('settings:get', () => ({
  config: {
    ...config,
    system: { ...config.system, autostart: system.isAutostart() },
  },
  defaults: { url: GAME_URL, huntId: extensions.HUNT_ID, colors: ACCOUNT_COLORS, accents: ACCENTS, zooms: ZOOMS, version: app.getVersion() },
  state: publicState(),
}));

ipcMain.handle('settings:set', async (_e, patch) => {
  const out = { ok: true };
  if (patch.lite !== undefined) config.lite = !!patch.lite;
  if (patch.ui) {
    const u = patch.ui;
    if (u.accent !== undefined && /^#[0-9a-f]{6}$/i.test(u.accent)) config.ui.accent = u.accent;
    if (u.compactToolbar !== undefined) config.ui.compactToolbar = !!u.compactToolbar;
    if (u.tileHeader !== undefined) config.ui.tileHeader = !!u.tileHeader;
    if (u.showShortcuts !== undefined) config.ui.showShortcuts = !!u.showShortcuts;
    if (u.gap !== undefined) config.ui.gap = Math.max(0, Math.min(16, Number(u.gap) || 0));
  }
  if (patch.layout !== undefined && LAYOUTS.includes(patch.layout)) {
    if (patch.layout === 'focus' && config.layout !== 'focus') config.lastLayout = config.layout;
    config.layout = patch.layout;
  }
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
    if (n.supplies !== undefined) config.notify.supplies = !!n.supplies;
    if (n.internet !== undefined) config.notify.internet = !!n.internet;
    if (n.bonus !== undefined) config.notify.bonus = !!n.bonus;
    if (n.lives !== undefined) config.notify.lives = !!n.lives;
    if (n.bonusWarnMin !== undefined) config.notify.bonusWarnMin = Math.max(0, Math.min(240, Math.round(Number(n.bonusWarnMin) || 0)));
    if (n.lowBalls !== undefined) config.notify.lowBalls = Math.max(0, Math.min(100000, Math.round(Number(n.lowBalls) || 0)));
    if (n.lowItems !== undefined) config.notify.lowItems = Math.max(0, Math.min(100000, Math.round(Number(n.lowItems) || 0)));
    if (n.ntfy) {
      const t = { ...config.notify.ntfy, ...n.ntfy };
      t.server = String(t.server || 'https://ntfy.sh').trim().replace(/\/+$/, '');
      t.topic = String(t.topic || '').trim();
      t.token = String(t.token || '').trim();
      t.enabled = !!t.enabled;
      if (!validServer(t.server)) return { ok: false, error: 'Servidor do ntfy inválido. Use https:// (ex.: https://ntfy.sh).' };
      if (t.topic && !validTopic(t.topic)) return { ok: false, error: 'Tópico do ntfy inválido: use só letras, números, - ou _.' };
      if (t.enabled && !t.topic) return { ok: false, error: 'Escreva o tópico do ntfy antes de ligar.' };
      config.notify.ntfy = t;
    }
    if (n.discordWebhook !== undefined) {
      const w = String(n.discordWebhook).trim();
      if (w && !validWebhook(w)) return { ok: false, error: 'Webhook do Discord inválido. Copie em Discord → Configurações do canal → Integrações → Webhooks.' };
      config.notify.discordWebhook = w;
    }
  }
  if (patch.account) {
    const { idx, name, url, extensions: exts, color, zoom } = patch.account;
    const a = config.accounts[idx];
    if (!a) return { ok: false, error: 'Conta inválida' };
    let reload = false;
    if (color !== undefined && /^#[0-9a-f]{6}$/i.test(color)) a.color = color;
    if (zoom !== undefined && ZOOMS.includes(Number(zoom))) {
      a.zoom = Number(zoom);
      views[idx]?.webContents.setZoomFactor(a.zoom);
    }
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

ipcMain.handle('notify:test', async (_e, channel) => {
  try {
    if (channel === 'ntfy') {
      if (!config.notify.ntfy.topic) return { ok: false, error: 'Salve o tópico do ntfy primeiro.' };
      const name = config.accounts[enabledIdx()[0] ?? 0].name;
      await sendNtfy(config.notify.ntfy, { title: 'Pokeidle Grid · teste', text: `✅ Teste: os avisos vão chegar aqui, sempre com o nome da conta (ex.: "${name}: as pokébolas acabaram").`, priority: 3, tags: ['white_check_mark'] });
      return { ok: true };
    }
    if (!config.notify.discordWebhook) return { ok: false, error: 'Salve um webhook do Discord primeiro.' };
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
