// Ponte das janelas de Configurações e Relatório com o processo principal.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('grid', {
  onState: (fn) => ipcRenderer.on('state', (_e, s) => fn(s)),
  onMetrics: (fn) => ipcRenderer.on('metrics', (_e, m) => fn(m)),
  getSettings: () => ipcRenderer.invoke('settings:get'),
  setSettings: (patch) => ipcRenderer.invoke('settings:set', patch),
  addExtension: (input) => ipcRenderer.invoke('ext:add', input),
  removeExtension: (id) => ipcRenderer.invoke('ext:remove', id),
  testDiscord: () => ipcRenderer.invoke('notify:test', 'discord'),
  testNtfy: () => ipcRenderer.invoke('notify:test', 'ntfy'),
  remoteInfo: () => ipcRenderer.invoke('remote:info'),
  setRemote: (patch) => ipcRenderer.invoke('remote:set', patch),
  showMain: (idx) => ipcRenderer.send('show-main', idx),
  reload: (idx) => ipcRenderer.send('reload', idx),
  onGoto: (fn) => ipcRenderer.on('goto', (_e, s) => fn(s)),
  openStream: (plat, id) => ipcRenderer.send('open-stream', plat, id),
  setFps: (mode) => ipcRenderer.invoke('fps:set', mode),
  openLink: (key) => ipcRenderer.send('open-link', key),
  toggle: (idx) => ipcRenderer.send('toggle', idx),
  move: (idx, dir) => ipcRenderer.send('move', idx, dir),
});
