const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('grid', {
  onState: (fn) => ipcRenderer.on('state', (_e, s) => fn(s)),
  onMetrics: (fn) => ipcRenderer.on('metrics', (_e, m) => fn(m)),
  layout: (mode, idx) => ipcRenderer.send('layout', mode, idx),
  reload: (idx) => ipcRenderer.send('reload', idx),
  rename: (idx, name) => ipcRenderer.send('rename', idx, name),
  toggle: (idx) => ipcRenderer.send('toggle', idx),
  support: () => ipcRenderer.send('support'),
  update: () => ipcRenderer.send('update'),
  fpsMode: (m) => ipcRenderer.send('fps-mode', m),
  openSettings: () => ipcRenderer.send('open-settings'),
  toggleReport: () => ipcRenderer.send('toggle-report'),
});
