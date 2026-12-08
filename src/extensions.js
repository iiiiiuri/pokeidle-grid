// Biblioteca de extensões do app.
// Fontes, nesta ordem: o navegador do próprio usuário (Chrome, Chromium, Brave...) e a Chrome Web Store.
// Ficam em <userData>/extensions/<id>. Cada conta escolhe quais carregar.
const { app, net } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const AdmZip = require('adm-zip');

const HUNT_ID = 'mhnplloljgchpfpcpbhmcokmnefodjnh';
const DAY = 24 * 60 * 60 * 1000;

const baseDir = () => path.join(app.getPath('userData'), 'extensions');
const metaPath = () => path.join(baseDir(), 'library.json');

function cmpVersion(a, b) {
  const pa = String(a).split(/[._]/).map(Number), pb = String(b).split(/[._]/).map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] || 0) - (pb[i] || 0);
    if (d) return d;
  }
  return 0;
}

function readManifest(dir) {
  try { return JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8')); } catch { return null; }
}

// Nome real da extensão (alguns manifestos usam __MSG_nome__ com tradução em _locales).
function displayName(dir, m) {
  const msg = /^__MSG_(.+)__$/.exec(m.name || '');
  if (!msg) return m.name;
  for (const loc of [m.default_locale, 'pt_BR', 'en'].filter(Boolean)) {
    try {
      const all = JSON.parse(fs.readFileSync(path.join(dir, '_locales', loc, 'messages.json'), 'utf8'));
      const hit = Object.entries(all).find(([k]) => k.toLowerCase() === msg[1].toLowerCase());
      if (hit) return hit[1].message;
    } catch {}
  }
  return m.name;
}

function loadMeta() {
  try { return JSON.parse(fs.readFileSync(metaPath(), 'utf8')); } catch { return {}; }
}
function saveMeta(meta) {
  fs.mkdirSync(baseDir(), { recursive: true });
  fs.writeFileSync(metaPath(), JSON.stringify(meta, null, 2));
}

// Procura a versão mais nova da extensão nos perfis dos navegadores Chromium instalados.
function findInBrowsers(id) {
  const roots = [
    '.config/google-chrome', '.config/google-chrome-beta', '.config/chromium',
    '.config/BraveSoftware/Brave-Browser', '.config/vivaldi', '.config/microsoft-edge',
    'snap/chromium/common/chromium', '.var/app/com.google.Chrome/config/google-chrome',
    '.var/app/org.chromium.Chromium/config/chromium', '.var/app/com.brave.Browser/config/BraveSoftware/Brave-Browser',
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
        const m = readManifest(dir);
        if (m && (!best || cmpVersion(m.version, best.version) > 0)) best = { dir, version: m.version };
      }
    }
  }
  return best;
}

// Aceita o id (32 letras a-p) ou qualquer link da Chrome Web Store.
function parseId(input) {
  const m = /([a-p]{32})/.exec(String(input || ''));
  return m ? m[1] : null;
}

// Baixa o .crx da Chrome Web Store (o mesmo endereço que o Chrome usa) e extrai para dest.
async function downloadFromWebStore(id, dest) {
  const url = 'https://clients2.google.com/service/update2/crx?response=redirect&acceptformat=crx2,crx3'
    + `&prodversion=${process.versions.chrome}&x=id%3D${id}%26installsource%3Dondemand%26uc`;
  const res = await net.fetch(url);
  if (!res.ok) throw new Error(`Chrome Web Store respondeu ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length < 16 || buf.toString('latin1', 0, 4) !== 'Cr24') throw new Error('Extensão não encontrada na Chrome Web Store');
  const ver = buf.readUInt32LE(4);
  let zipStart;
  if (ver === 3) zipStart = 12 + buf.readUInt32LE(8);
  else if (ver === 2) zipStart = 16 + buf.readUInt32LE(8) + buf.readUInt32LE(12);
  else throw new Error(`Formato .crx desconhecido (v${ver})`);
  const tmp = `${dest}.tmp-${process.pid}`;
  fs.rmSync(tmp, { recursive: true, force: true });
  new AdmZip(buf.subarray(zipStart)).extractAllTo(tmp, true);
  fs.rmSync(path.join(tmp, '_metadata'), { recursive: true, force: true });
  if (!readManifest(tmp)) { fs.rmSync(tmp, { recursive: true, force: true }); throw new Error('Pacote sem manifest.json'); }
  fs.rmSync(dest, { recursive: true, force: true });
  fs.renameSync(tmp, dest);
}

function copyFromBrowser(found, dest) {
  fs.rmSync(dest, { recursive: true, force: true });
  fs.cpSync(found.dir, dest, { recursive: true });
  fs.rmSync(path.join(dest, '_metadata'), { recursive: true, force: true });
}

// Garante a extensão na biblioteca, pegando a versão mais nova entre a local, a do navegador e a da loja.
// refreshStore: consulta a Chrome Web Store mesmo tendo cópia local (no máximo 1x por dia).
async function ensure(id, { refreshStore = false } = {}) {
  const meta = loadMeta();
  const dest = path.join(baseDir(), id);
  let m = readManifest(dest);
  const found = findInBrowsers(id);
  if (found && (!m || cmpVersion(found.version, m.version) > 0)) {
    copyFromBrowser(found, dest);
    m = readManifest(dest);
    meta[id] = { ...(meta[id] || {}), source: 'navegador' };
  }
  const stale = !meta[id]?.checkedAt || Date.now() - meta[id].checkedAt > DAY;
  if (!m || (refreshStore && stale && !found)) {
    try {
      const tmpDest = `${dest}.store`;
      await downloadFromWebStore(id, tmpDest);
      const sm = readManifest(tmpDest);
      if (!m || cmpVersion(sm.version, m.version) > 0) {
        fs.rmSync(dest, { recursive: true, force: true });
        fs.renameSync(tmpDest, dest);
        m = sm;
        meta[id] = { ...(meta[id] || {}), source: 'Chrome Web Store' };
      } else {
        fs.rmSync(tmpDest, { recursive: true, force: true });
      }
      meta[id] = { ...(meta[id] || {}), checkedAt: Date.now() };
    } catch (err) {
      if (!m) { saveMeta(meta); throw err; }
    }
  }
  meta[id] = { ...(meta[id] || {}), name: displayName(dest, m), version: m.version };
  saveMeta(meta);
  return { id, dir: dest, ...meta[id] };
}

function list() {
  const meta = loadMeta();
  return Object.entries(meta)
    .filter(([id]) => readManifest(path.join(baseDir(), id)))
    .map(([id, v]) => ({ id, dir: path.join(baseDir(), id), ...v }));
}

function remove(id) {
  const meta = loadMeta();
  delete meta[id];
  saveMeta(meta);
  fs.rmSync(path.join(baseDir(), id), { recursive: true, force: true });
}

// Migra cópias antigas (versões até 0.3: pasta extensions/<id> sem library.json).
function migrate() {
  const meta = loadMeta();
  let changed = false;
  try {
    for (const d of fs.readdirSync(baseDir())) {
      const dir = path.join(baseDir(), d);
      const m = readManifest(dir);
      if (m && !meta[d] && /^[a-p]{32}$/.test(d)) {
        meta[d] = { name: displayName(dir, m), version: m.version, source: 'navegador' };
        changed = true;
      }
    }
  } catch {}
  if (changed) saveMeta(meta);
}

module.exports = { HUNT_ID, ensure, list, remove, parseId, migrate };
