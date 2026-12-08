// Integração com o sistema: bandeja, impedir suspensão e iniciar junto com o sistema.
const { app, Tray, Menu, nativeImage, powerSaveBlocker } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');

// ---------- Impedir que o PC durma ----------
let blockerId = null;
function setPreventSleep(on) {
  if (on && blockerId === null) blockerId = powerSaveBlocker.start('prevent-app-suspension');
  if (!on && blockerId !== null) { powerSaveBlocker.stop(blockerId); blockerId = null; }
}

// ---------- Iniciar com o sistema (padrão XDG: ~/.config/autostart) ----------
const autostartFile = () => path.join(os.homedir(), '.config', 'autostart', 'pokeidle-grid.desktop');

function launchCommand() {
  if (process.env.APPIMAGE) return `"${process.env.APPIMAGE}"`;
  return `"${process.execPath}" "${app.getAppPath()}"`; // rodando do código
}

function setAutostart(on) {
  const file = autostartFile();
  if (!on) { fs.rmSync(file, { force: true }); return; }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, [
    '[Desktop Entry]',
    'Type=Application',
    'Name=Pokeidle Grid',
    'Comment=Abre o Pokeidle Grid ao entrar no sistema',
    `Exec=${launchCommand()}`,
    'Icon=pokeidle-grid',
    'X-GNOME-Autostart-enabled=true',
    'Terminal=false',
    '',
  ].join('\n'));
}
const isAutostart = () => fs.existsSync(autostartFile());

// ---------- Bandeja ----------
let tray = null;
function createTray({ onShow, onReport, onQuit }) {
  if (tray) return tray;
  const icon = nativeImage.createFromPath(path.join(__dirname, 'icon.png')).resize({ width: 22, height: 22 });
  tray = new Tray(icon);
  tray.setToolTip('Pokeidle Grid');
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Mostrar Pokeidle Grid', click: onShow },
    { label: 'Relatório flutuante', click: onReport },
    { type: 'separator' },
    { label: 'Sair', click: onQuit },
  ]));
  tray.on('click', onShow);
  return tray;
}

module.exports = { setPreventSleep, setAutostart, isAutostart, createTray };
