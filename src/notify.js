// Avisos: notificação no computador, no Discord (webhook) e no celular pelo ntfy.
// Os endereços (webhook, servidor e tópico do ntfy) são seus: ficam só no config.json local e só
// são usados para enviar estes avisos.
const { net, Notification } = require('electron');

const COOLDOWN_MS = 10 * 60 * 1000;
const last = new Map();

function validWebhook(url) {
  return /^https:\/\/(discord\.com|discordapp\.com|canary\.discord\.com|ptb\.discord\.com)\/api\/webhooks\/\d+\/[\w-]+$/.test(String(url || '').trim());
}

// Tópico do ntfy: letras, números, - e _ (é o que o ntfy aceita).
const validTopic = (t) => /^[\w-]{1,64}$/.test(String(t || '').trim());
function validServer(url) {
  try {
    const u = new URL(String(url || '').trim());
    return u.protocol === 'https:' || (u.protocol === 'http:' && /^(localhost|127\.0\.0\.1|100\.\d+\.\d+\.\d+|[\w-]+\.ts\.net)$/.test(u.hostname));
  } catch {
    return false;
  }
}

async function sendDiscord(webhook, text) {
  if (!validWebhook(webhook)) throw new Error('Webhook do Discord inválido');
  const res = await net.fetch(webhook.trim(), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'Pokeidle Grid', content: text.slice(0, 1900), allowed_mentions: { parse: [] } }),
  });
  if (!res.ok) throw new Error(`Discord respondeu ${res.status}`);
}

// Publica em JSON (aceita acentos e emoji no título, o que os cabeçalhos HTTP não aceitam).
// priority: 1 (mínima) … 5 (urgente). tags viram emoji no celular (ex.: "warning").
async function sendNtfy(n, { title, text, priority = 3, tags = [], click }) {
  const server = String(n?.server || '').trim().replace(/\/+$/, '');
  const topic = String(n?.topic || '').trim();
  if (!validServer(server)) throw new Error('Servidor do ntfy inválido (use https://)');
  if (!validTopic(topic)) throw new Error('Tópico do ntfy inválido: use letras, números, - ou _');
  const headers = { 'Content-Type': 'application/json' };
  if (n.token) headers.Authorization = `Bearer ${String(n.token).trim()}`;
  const res = await net.fetch(server, {
    method: 'POST',
    headers,
    body: JSON.stringify({ topic, title: String(title).slice(0, 200), message: String(text).slice(0, 3500), priority, tags, ...(click ? { click } : {}) }),
  });
  if (!res.ok) {
    const why = res.status === 401 || res.status === 403 ? ' (precisa de token para esse tópico)' : res.status === 429 ? ' (limite de mensagens, tente mais tarde)' : '';
    throw new Error(`ntfy respondeu ${res.status}${why}`);
  }
}

/**
 * Manda o aviso por todos os canais ligados.
 * key evita repetir o mesmo aviso em menos de `cooldownMs` (padrão 10 min).
 * opts: { title, priority (1–5), tags, cooldownMs }
 */
function notify(config, key, text, opts = {}) {
  const now = Date.now();
  const cooldown = opts.cooldownMs ?? COOLDOWN_MS;
  if (last.has(key) && now - last.get(key) < cooldown) return false;
  last.set(key, now);
  const title = opts.title || 'Pokeidle Grid';
  const n = config.notify || {};
  if (n.desktop !== false && Notification.isSupported()) {
    new Notification({ title, body: text, silent: false }).show();
  }
  if (n.discordWebhook) {
    sendDiscord(n.discordWebhook, `🟨 **${title}** · ${text}`).catch((e) => console.error('Discord:', e.message));
  }
  if (n.ntfy?.enabled && n.ntfy.topic) {
    sendNtfy(n.ntfy, { title, text, priority: opts.priority, tags: opts.tags, click: opts.click }).catch((e) => console.error('ntfy:', e.message));
  }
  return true;
}

// Para um aviso voltar a valer na hora (ex.: os itens foram repostos e acabaram de novo).
const clearKey = (key) => last.delete(key);

module.exports = { notify, clearKey, sendDiscord, sendNtfy, validWebhook, validTopic, validServer };
