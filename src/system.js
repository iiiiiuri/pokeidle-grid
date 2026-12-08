// Integração com o sistema: bandeja, impedir suspensão e iniciar junto com o sistema.
const { app, Tray, Menu, nativeImage, powerSaveBlocker } = require('electron');
const { execFile } = require('child_process');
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

// ---------- Ícone e atalho no menu de apps ----------
// Sem isso o GNOME mostra a engrenagem genérica: o ícone precisa estar no tema "hicolor" em vários
// tamanhos, o cache de ícones atualizado e o atalho (.desktop) com o mesmo nome de janela do app.
// Só roda no AppImage (rodando do código não mexe no sistema). Reescreve só o que mudou.
function installDesktopIntegration(pngPath, svgPath) {
  if (process.platform !== 'linux' || !process.env.APPIMAGE) return;
  const share = path.join(os.homedir(), '.local', 'share');
  const hicolor = path.join(share, 'icons', 'hicolor');
  const writeIfChanged = (file, data) => {
    try { if (Buffer.compare(fs.readFileSync(file), Buffer.from(data)) === 0) return false; } catch {}
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, data);
    return true;
  };
  let iconsChanged = false;
  try {
    const src = nativeImage.createFromPath(pngPath);
    for (const size of [16, 22, 24, 32, 48, 64, 128, 256, 512]) {
      const png = src.resize({ width: size, height: size, quality: 'best' }).toPNG();
      iconsChanged = writeIfChanged(path.join(hicolor, `${size}x${size}`, 'apps', 'pokeidle-grid.png'), png) || iconsChanged;
    }
    iconsChanged = writeIfChanged(path.join(hicolor, 'scalable', 'apps', 'pokeidle-grid.svg'), fs.readFileSync(svgPath)) || iconsChanged;
  } catch (e) { console.error('Ícones:', e.message); }

  const desktop = [
    '[Desktop Entry]',
    'Type=Application',
    'Name=Pokeidle Grid',
    'GenericName=Multicontas para jogos idle',
    'Comment=Até 4 contas do pokeidle.io lado a lado',
    `Exec="${process.env.APPIMAGE}" %U`,
    'Icon=pokeidle-grid',
    'Categories=Game;',
    'Keywords=pokeidle;idle;multi;contas;',
    `StartupWMClass=${app.getName()}`,
    'StartupNotify=true',
    'Terminal=false',
    '',
  ].join('\n');
  const desktopChanged = writeIfChanged(path.join(share, 'applications', 'pokeidle-grid.desktop'), desktop);

  const run = (cmd, args) => execFile(cmd, args, { timeout: 10000 }, () => {});
  if (iconsChanged) {
    try { fs.utimesSync(hicolor, new Date(), new Date()); } catch {}
    if (fs.existsSync(path.join(hicolor, 'icon-theme.cache'))) run('gtk-update-icon-cache', ['-f', '-t', hicolor]);
  }
  if (desktopChanged) run('update-desktop-database', [path.join(share, 'applications')]);
}

module.exports = { setPreventSleep, setAutostart, isAutostart, createTray, installDesktopIntegration };
