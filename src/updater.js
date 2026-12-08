// Atualização: procura versões novas nas Releases deste repositório no GitHub (e só lá).
// Verifica sozinho ao abrir e a cada 6 h, mas só baixa e instala quando o usuário clica.
// O arquivo baixado é conferido pelo hash SHA-512 publicado junto com a release (latest-linux.yml).
const { app } = require('electron');

const CHECK_EVERY_MS = 6 * 60 * 60 * 1000;

function createUpdater(onChange) {
  const state = { status: 'idle', current: app.getVersion(), version: null, percent: 0, error: null };
  const set = (patch) => { Object.assign(state, patch); onChange({ ...state }); };

  // Só o AppImage sabe se substituir. Rodando do código (npm start) não há o que atualizar.
  if (!process.env.APPIMAGE) {
    set({ status: 'unsupported' });
    return { state: () => ({ ...state }), action: () => {} };
  }

  const { autoUpdater } = require('electron-updater');
  autoUpdater.autoDownload = false;
  autoUpdater.autoInstallOnAppQuit = false;
  autoUpdater.allowPrerelease = false;

  autoUpdater.on('checking-for-update', () => set({ status: 'checking', error: null }));
  autoUpdater.on('update-not-available', () => set({ status: 'latest' }));
  autoUpdater.on('update-available', (info) => set({ status: 'available', version: info.version }));
  autoUpdater.on('download-progress', (p) => set({ status: 'downloading', percent: Math.round(p.percent) }));
  autoUpdater.on('update-downloaded', (info) => set({ status: 'ready', version: info.version }));
  autoUpdater.on('error', (err) => {
    // Sem internet ou GitHub fora do ar: mostra o erro e deixa tentar de novo.
    const prev = state.status === 'downloading' ? 'available' : 'error';
    set({ status: prev, error: String(err?.message || err).split('\n')[0] });
  });

  const check = () => autoUpdater.checkForUpdates().catch(() => {});
  setTimeout(check, 10_000);
  setInterval(() => { if (['idle', 'latest', 'error'].includes(state.status)) check(); }, CHECK_EVERY_MS);

  // Um botão só: o que ele faz depende do estado.
  function action() {
    switch (state.status) {
      case 'idle': case 'latest': case 'error': return check();
      case 'available': set({ status: 'downloading', percent: 0 }); return autoUpdater.downloadUpdate().catch(() => {});
      case 'ready': return autoUpdater.quitAndInstall(false, true);
      default: return undefined; // checking / downloading: espera
    }
  }

  return { state: () => ({ ...state }), action };
}

module.exports = { createUpdater };
