const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('grid', {
  onState: (fn) => ipcRenderer.on('state', (_e, s) => fn(s)),
  layout: (mode, idx) => ipcRenderer.send('layout', mode, idx),
  reload: (idx) => ipcRenderer.send('reload', idx),
  rename: (idx, name) => ipcRenderer.send('rename', idx, name),
  toggle: (idx) => ipcRenderer.send('toggle', idx),
  support: () => ipcRenderer.send('support'),
  update: () => ipcRenderer.send('update'),
  fpsMode: (m) => ipcRenderer.send('fps-mode', m),
});
