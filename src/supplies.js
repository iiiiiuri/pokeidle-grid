// Itens da hunt (pokébolas, poções e revives) e se a conta está caçando.
//
// Só LÊ: usa o estado que a extensão /hunt já recebe do jogo (`__pokeidleHunt.on('estado')`).
// Nada é enviado ao jogo e nada é clicado; o aviso é só para você fazer a manutenção à mão.
// Sem a /hunt na conta, esses avisos ficam desligados (o resto do app funciona igual).

const { SNAPSHOT_PART } = require('./streams');

// Roda na página da conta. Na primeira vez, assina os eventos da /hunt (o último welcome e o último
// estado ficam guardados por ela, então chegam na hora); depois só devolve um resumo pequeno.
const SNAPSHOT_JS = `(() => {
  const P = window.__pokeidleHunt;
  if (!P || typeof P.on !== 'function') return { hunt: false };
  const w = (window.__pokeidleGridWatch ??= (() => {
    const w = { eu: null, at: 0, bolas: [], nossos: [], catalogo: null, itens: [] };
    const doTipo = (lista) => (lista || []).filter((i) => i && (i.category === 'heal' || i.category === 'revive'))
      .map((i) => ({ id: Number(i.id), nome: String(i.name || i.nome || 'Item ' + i.id), cat: i.category }));
    // Poções e revives comuns ficam no catálogo do jogo (/assets/items.json, o mesmo que o jogo
    // baixa); o welcome só traz os itens novos. Junta os dois, sem repetir.
    const juntar = () => {
      const m = new Map();
      for (const i of [...(w.catalogo || []), ...w.nossos]) m.set(i.id, i);
      w.itens = [...m.values()];
    };
    const baixar = (tentativa = 0) => fetch('/assets/items.json', { cache: 'force-cache' })
      .then((r) => r.json()).then((d) => { w.catalogo = doTipo(d.items); juntar(); })
      .catch(() => { if (tentativa < 5) setTimeout(() => baixar(tentativa + 1), 30000); });
    baixar();
    P.on('welcome', (m) => {
      w.bolas = (m.catalogoBolas || []).map((b) => ({ id: Number(b.id), nome: String(b.nome || b.name || 'Bola ' + b.id) }));
      w.nossos = doTipo(m.itensNossos);
      juntar();
    });
    P.on('estado', (eu) => { w.eu = eu; w.at = Date.now(); });
    return w;
  })());
  const eu = w.eu;
  if (!eu) return { hunt: true, eu: false };
  const a = eu.automation || {};
  const items = {};
  const ids = new Set([...w.itens.map((i) => i.id), ...(a.potionIds || []), ...(a.reviveIds || [])].map(Number));
  for (const id of ids) items[id] = Number(eu.items?.[id]) || 0;
  const balls = {};
  for (const [k, v] of Object.entries(eu.balls || {})) balls[k] = Number(v) || 0;
  return {
    hunt: true, eu: true, at: w.at, bolas: w.bolas, itens: w.itens, itensOk: !!w.catalogo, balls, items,
    auto: {
      ball: !!(a.autoBall || a.autoBallSemParar || a.autoBallAteCapturar),
      ballIds: (a.ballIds || []).map(Number),
      potion: !!a.autoPotion, potionIds: (a.potionIds || []).map(Number),
      revive: !!a.autoRevive, reviveIds: (a.reviveIds || []).map(Number),
      voltarHunt: !!a.autoVoltarHunt,
    },
    huntSlug: eu.huntSlug || null,
    noCentro: !!eu.noCentro,
    emOutroLugar: !!(eu.safari?.dentro || eu.torre || eu.casa?.dentro),${SNAPSHOT_PART}
  };
})()`;

/** Soma o que sobrou dos itens escolhidos (ou de todos daquele tipo, se nenhum foi escolhido). */
// Com itens escolhidos, conta pelo id (mesmo que o nome não esteja no catálogo).
function stock(ids, all, counts, rotulo) {
  const nome = new Map(all.map((x) => [x.id, x.nome]));
  const use = ids.length ? ids.map((id) => ({ id, nome: nome.get(id) || `${rotulo} ${id}` })) : all;
  const list = use.map((x) => ({ nome: x.nome, qtd: counts[x.id] || 0 }));
  return { total: list.reduce((s, x) => s + x.qtd, 0), list };
}

const fmt = (n) => n.toLocaleString('pt-BR');
const listar = (list) => list.filter((x) => x.qtd > 0).sort((a, b) => b.qtd - a.qtd).map((x) => `${x.nome} ${fmt(x.qtd)}`).join(', ');
const nomes = (list) => list.map((x) => x.nome).join(', ');

/**
 * O que está em falta agora. Devolve { kind: { level: 'ok'|'low'|'out', ... } } para cada item que
 * a automação do jogo está usando; tipos desligados na automação do jogo não entram.
 */
function evaluate(snap, limits) {
  const out = {};
  if (!snap?.eu) return out;
  // Sem o catálogo de itens do jogo não dá para saber o que é poção/revive: melhor não avisar
  // nada do que avisar errado.
  const itensOk = snap.itensOk !== false;
  const kinds = [
    ['bolas', true, 'Bola', snap.auto.ball, snap.auto.ballIds, snap.bolas, snap.balls, limits.lowBalls],
    ['pocoes', itensOk, 'Poção', snap.auto.potion, snap.auto.potionIds, snap.itens.filter((i) => i.cat === 'heal'), snap.items, limits.lowItems],
    ['revives', itensOk, 'Revive', snap.auto.revive, snap.auto.reviveIds, snap.itens.filter((i) => i.cat === 'revive'), snap.items, limits.lowItems],
  ];
  for (const [kind, ready, rotulo, on, ids, all, counts, low] of kinds) {
    if (!on || !ready || (!ids.length && !all.length)) continue;
    const s = stock(ids, all, counts, rotulo);
    out[kind] = { ...s, level: s.total <= 0 ? 'out' : s.total <= low ? 'low' : 'ok' };
  }
  return out;
}

const TEXTOS = {
  bolas: {
    out: (s) => ({ t: 'pokébolas acabaram', m: `As pokébolas da captura automática acabaram (${nomes(s.list)}). Os pokémon caídos não estão sendo capturados.` }),
    low: (s) => ({ t: `restam ${fmt(s.total)} pokébolas`, m: `Pokébolas acabando: ${listar(s.list)}.` }),
  },
  pocoes: {
    out: (s) => ({ t: 'poções acabaram', m: `As poções da cura automática acabaram (${nomes(s.list)}). O time não se cura durante a hunt.` }),
    low: (s) => ({ t: `restam ${fmt(s.total)} poções`, m: `Poções acabando: ${listar(s.list)}.` }),
  },
  revives: {
    out: (s) => ({ t: 'revives acabaram', m: `Os revives automáticos acabaram (${nomes(s.list)}). Pokémon desmaiado não volta sozinho.` }),
    low: (s) => ({ t: `restam ${fmt(s.total)} revives`, m: `Revives acabando: ${listar(s.list)}.` }),
  },
};

const RANK = { ok: 0, low: 1, out: 2 };
const CENTRO_MS = 3 * 60 * 1000;
const PAROU_MS = 10 * 60 * 1000;

/**
 * Acompanha uma conta. A cada leitura, decide quais avisos mandar: só quando a situação piora
 * (ok → acabando → acabou), e de novo depois que você repõe e volta a acabar.
 */
class Watcher {
  constructor() {
    this.levels = {};
    this.centroDesde = 0;
    this.semHuntDesde = 0;
    this.avisado = { centro: false, parou: false };
    this.last = null;
  }

  update(snap, limits, now = Date.now()) {
    const alerts = [];
    this.last = snap;
    if (!snap?.eu) return alerts;
    const ev = evaluate(snap, limits);
    for (const [kind, s] of Object.entries(ev)) {
      const prev = this.levels[kind] || 'ok';
      this.levels[kind] = s.level;
      if (s.level === 'ok') continue;
      if (RANK[s.level] > RANK[prev]) {
        const { t, m } = TEXTOS[kind][s.level](s);
        alerts.push({ key: `${kind}-${s.level}`, title: t, text: m, priority: s.level === 'out' ? 4 : 3, tags: s.level === 'out' ? ['rotating_light'] : ['warning'] });
      }
    }
    for (const kind of Object.keys(this.levels)) if (!ev[kind]) this.levels[kind] = 'ok'; // desligado na automação

    // Time no Centro Pokémon e a volta automática para a hunt desligada.
    if (snap.noCentro && !snap.auto.voltarHunt) {
      this.centroDesde ||= now;
      if (!this.avisado.centro && now - this.centroDesde >= CENTRO_MS) {
        this.avisado.centro = true;
        alerts.push({ key: 'centro', title: 'time parado no Centro', text: 'O time está no Centro Pokémon há mais de 3 min e não voltou para a hunt (a volta automática está desligada).', priority: 4, tags: ['hospital'] });
      }
    } else {
      this.centroDesde = 0;
      this.avisado.centro = false;
    }

    // Sem hunt escolhida (fora do Safari, da Torre e da Casa) por 10 min.
    if (!snap.huntSlug && !snap.emOutroLugar && !snap.noCentro) {
      this.semHuntDesde ||= now;
      if (!this.avisado.parou && now - this.semHuntDesde >= PAROU_MS) {
        this.avisado.parou = true;
        alerts.push({ key: 'parou', title: 'parou de caçar', text: 'A conta está sem hunt há mais de 10 min.', priority: 3, tags: ['zzz'] });
      }
    } else {
      this.semHuntDesde = 0;
      this.avisado.parou = false;
    }
    return alerts;
  }

  /** Resumo para a tela (cabeçalho, relatório e celular). */
  summary() {
    const s = this.last;
    if (!s) return null;
    if (!s.hunt) return { hunt: false };
    if (!s.eu) return { hunt: true, ready: false };
    return { hunt: true, ready: true, levels: { ...this.levels } };
  }
}

module.exports = { SNAPSHOT_JS, evaluate, Watcher };
