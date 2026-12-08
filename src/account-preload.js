// Modo economia de cada conta. Um jogo idle não precisa redesenhar 60 vezes por segundo.
// 1. Limita o requestAnimationFrame da página a no máximo N quadros por segundo.
// 2. Opcionalmente pausa as animações CSS decorativas em loop infinito (brilhos, halos, estrelas).
//    Animações que terminam (transições, efeitos de uma vez) continuam normais.
// A lógica do jogo continua igual: ele só desenha menos. Não lê nem altera nada do jogo além disso.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.executeInMainWorld({
  func: () => {
    const nativeRAF = window.requestAnimationFrame.bind(window);
    let interval = 0; // ms entre quadros; 0 = sem limite
    let queue = new Map();
    let nextId = 1;
    let scheduled = false;
    let last = 0;

    const run = (ts) => {
      scheduled = false;
      if (!queue.size) return;
      const wait = interval - (ts - last);
      if (interval && wait > 1) {
        // Ainda cedo: dorme até o próximo quadro permitido (sem acordar a cada vsync).
        scheduled = true;
        setTimeout(() => nativeRAF(run), wait - 1);
        return;
      }
      last = ts;
      const cbs = queue;
      queue = new Map();
      for (const cb of cbs.values()) {
        try { cb(ts); } catch (e) { setTimeout(() => { throw e; }); }
      }
    };

    window.requestAnimationFrame = function requestAnimationFrame(cb) {
      const id = nextId++;
      queue.set(id, cb);
      if (!scheduled) { scheduled = true; nativeRAF(run); }
      return id;
    };
    window.cancelAnimationFrame = function cancelAnimationFrame(id) { queue.delete(id); };

    // Animações CSS em loop infinito: pausadas por nós ficam aqui para voltar depois.
    let pauseLoops = false;
    const pausedByUs = new Set();
    const isLoop = (a) => a instanceof CSSAnimation && a.effect?.getTiming().iterations === Infinity;
    const syncLoops = () => {
      if (pauseLoops) {
        for (const a of pausedByUs) if (!a.effect?.target?.isConnected) pausedByUs.delete(a);
        for (const a of document.getAnimations()) {
          if (a.playState === 'running' && isLoop(a)) { a.pause(); pausedByUs.add(a); }
        }
      } else if (pausedByUs.size) {
        for (const a of pausedByUs) if (a.playState === 'paused') a.play();
        pausedByUs.clear();
      }
    };
    setInterval(syncLoops, 1000);

    Object.defineProperty(window, '__pokeidleGridFps', {
      value: (cfg) => {
        interval = cfg.fps > 0 ? 1000 / cfg.fps : 0;
        pauseLoops = !!cfg.pauseLoops;
        syncLoops();
      },
      enumerable: false,
    });
  },
});

const apply = (cfg) => contextBridge.executeInMainWorld({
  func: (c) => window.__pokeidleGridFps(c),
  args: [cfg],
});

apply(ipcRenderer.sendSync('fps-get'));
ipcRenderer.on('fps', (_e, cfg) => apply(cfg));
