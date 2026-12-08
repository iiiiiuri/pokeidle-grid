// Bônus da Twitch e da Kick: vínculo, bônus ativos e lives oficiais no ar.
//
// Só LÊ o que o jogo já manda para a conta (eu.twitch / eu.kick, pelo estado que a /hunt recebe).
// O app NÃO assiste live, não junta pontos e não resgata nada: quem assiste é você, no navegador,
// logado na sua conta. Assistir escondido ou com várias contas infla audiência e é contra as regras
// da Twitch e da Kick (e o vínculo do jogo é para sempre: não vale arriscar).

const PLATS = {
  twitch: { nome: 'Twitch', url: (id) => `https://www.twitch.tv/${encodeURIComponent(id)}` },
  kick: { nome: 'Kick', url: (id) => `https://kick.com/${encodeURIComponent(id)}` },
};
const TIPOS = { xp: 'XP', captura: 'Capture Boost', shiny: 'Shiny Boost' };
const validId = (id) => /^[\w-]{1,40}$/.test(String(id || ''));

function streamUrl(plat, id) {
  if (!PLATS[plat] || !validId(id)) return null;
  return PLATS[plat].url(id);
}

// Pedaço do resumo lido na página (entra no SNAPSHOT_JS de supplies.js).
const SNAPSHOT_PART = `
    streams: Object.fromEntries(['twitch', 'kick'].map((p) => {
      const x = eu[p];
      if (!x) return [p, null];
      return [p, {
        vinculado: !!(x.vinculado ?? x.login),
        pct: Number(x.pct) || 0,
        minutos: Number(x.minutos) || 0,
        bonus: Object.fromEntries(Object.entries(x.bonus || {}).map(([k, v]) => [k, Number(v) || 0])),
        aoVivo: (Array.isArray(x.oficiais) ? x.oficiais : []).filter((o) => o && o.aoVivo && o.ativo)
          .map((o) => ({ id: String(o.login || o.slug || ''), nome: String(o.nome || o.login || o.slug || '') })),
      }];
    })),`;

const fmtTempo = (ms) => {
  const min = Math.max(0, Math.round(ms / 60000));
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  const m = min % 60;
  return m ? `${h}h${String(m).padStart(2, '0')}` : `${h}h`;
};

/** Resumo de uma plataforma para a tela: vínculo, bônus ativos (com o fim) e lives no ar. */
function summarize(p, now = Date.now()) {
  if (!p) return null;
  const ativos = Object.entries(p.bonus || {})
    .filter(([, ate]) => ate > now)
    .map(([tipo, ate]) => ({ tipo, nome: TIPOS[tipo] || tipo, ate }))
    .sort((a, b) => a.ate - b.ate);
  return { vinculado: p.vinculado, pct: p.pct, ativos, aoVivo: p.aoVivo || [] };
}

/**
 * Acompanha os bônus de uma conta: avisa uma vez quando um bônus está para acabar
 * (`warnMin` minutos antes) e uma vez quando acaba. Um resgate novo (o fim muda) vale de novo.
 */
class BonusWatcher {
  constructor() {
    this.seen = {}; // "twitch:xp" -> { ate, warned, ended }
  }

  update(streams, warnMin, now = Date.now()) {
    const alerts = [];
    for (const [plat, p] of Object.entries(streams || {})) {
      if (!p?.vinculado) continue;
      const live = (p.aoVivo || []).length;
      for (const [tipo, ate] of Object.entries(p.bonus || {})) {
        if (!ate) continue;
        const k = `${plat}:${tipo}`;
        let s = this.seen[k];
        if (!s || ate - s.ate > 2 * 60000) {
          // Primeira vez que vemos este bônus, ou foi resgatado de novo (o fim andou mais de 2 min).
          // Já acabado não avisa.
          s = this.seen[k] = { ate, warned: false, ended: ate <= now };
        } else {
          s.ate = ate; // pequenas diferenças de relógio não contam como resgate novo
        }
        const nome = `${TIPOS[tipo] || tipo} +${p.pct}% (${PLATS[plat].nome})`;
        const dica = live ? ` Tem live oficial no ar: dá para resgatar de novo.` : '';
        if (!s.warned && !s.ended && warnMin > 0 && ate - now <= warnMin * 60000) {
          s.warned = true;
          alerts.push({ key: `${k}-fim`, title: `${TIPOS[tipo] || tipo} da ${PLATS[plat].nome} acabando`, text: `O bônus ${nome} acaba em ${fmtTempo(ate - now)}.${dica}`, priority: 3, tags: ['hourglass'] });
        }
        if (!s.ended && ate <= now) {
          s.ended = true;
          s.warned = true;
          alerts.push({ key: `${k}-acabou`, title: `${TIPOS[tipo] || tipo} da ${PLATS[plat].nome} acabou`, text: `O bônus ${nome} acabou.${dica}`, priority: 3, tags: ['hourglass_flowing_sand'] });
        }
      }
    }
    return alerts;
  }
}

/** Lives oficiais no ar, juntando o que todas as contas veem. Avisa quando uma entra no ar. */
class LiveWatcher {
  constructor() {
    this.onAir = new Map(); // "twitch:canal" -> { plat, id, nome, desde }
    this.primed = false;
  }

  update(allStreams, now = Date.now()) {
    const cur = new Map();
    for (const streams of allStreams) {
      for (const [plat, p] of Object.entries(streams || {})) {
        for (const o of p?.aoVivo || []) {
          if (!validId(o.id)) continue;
          const k = `${plat}:${o.id.toLowerCase()}`;
          cur.set(k, this.onAir.get(k) || { plat, id: o.id, nome: o.nome || o.id, desde: now });
        }
      }
    }
    const started = this.primed ? [...cur.entries()].filter(([k]) => !this.onAir.has(k)).map(([, v]) => v) : [];
    this.onAir = cur;
    // Só começa a avisar depois da primeira leitura com dados (abrir o app no meio da live não avisa).
    if (allStreams.some((s) => s && (s.twitch || s.kick))) this.primed = true;
    return started.map((l) => ({
      key: `live-${l.plat}-${l.id.toLowerCase()}`,
      title: `${l.nome} ao vivo na ${PLATS[l.plat].nome}`,
      text: `🔴 ${l.nome} entrou ao vivo na ${PLATS[l.plat].nome}. Assista logado na conta vinculada para juntar pontos do canal e resgatar o bônus.`,
      priority: 3,
      tags: ['red_circle'],
      click: streamUrl(l.plat, l.id),
    }));
  }

  list() {
    return [...this.onAir.values()].map((l) => ({ ...l, plat: l.plat, url: streamUrl(l.plat, l.id) }));
  }
}

module.exports = { SNAPSHOT_PART, summarize, BonusWatcher, LiveWatcher, streamUrl, PLATS, TIPOS, fmtTempo };
