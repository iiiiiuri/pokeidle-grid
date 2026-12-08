// Ponte da barra de cima e dos cabeçalhos das contas com o processo principal.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('grid', {
  onState: (fn) => ipcRenderer.on('state', (_e, s) => fn(s)),
  onMetrics: (fn) => ipcRenderer.on('metrics', (_e, m) => fn(m)),
  layout: (mode, idx) => ipcRenderer.send('layout', mode, idx),
  reload: (idx) => ipcRenderer.send('reload', idx),
  rename: (idx, name) => ipcRenderer.send('rename', idx, name),
  toggle: (idx) => ipcRenderer.send('toggle', idx),
  zoom: (idx, dir) => ipcRenderer.send('zoom', idx, dir),
  move: (idx, dir) => ipcRenderer.send('move', idx, dir),
  accountMenu: (idx) => ipcRenderer.send('account-menu', idx),
  openStream: (plat, id) => ipcRenderer.send('open-stream', plat, id),
  livesMenu: () => ipcRenderer.send('lives-menu'),
  support: () => ipcRenderer.send('support'),
  update: () => ipcRenderer.send('update'),
  fpsMode: (m) => ipcRenderer.send('fps-mode', m),
  openSettings: (section) => ipcRenderer.send('open-settings', section),
  toggleReport: () => ipcRenderer.send('toggle-report'),
});
