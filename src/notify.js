// Avisos no Discord por webhook (o Discord no celular mostra como notificação).
// O endereço do webhook é seu: fica só no config.json local e só é usado para enviar estes avisos.
const { net, Notification } = require('electron');

const COOLDOWN_MS = 10 * 60 * 1000;
const last = new Map();

function validWebhook(url) {
  return /^https:\/\/(discord\.com|discordapp\.com|canary\.discord\.com|ptb\.discord\.com)\/api\/webhooks\/\d+\/[\w-]+$/.test(String(url || '').trim());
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

// key evita repetir o mesmo aviso em menos de 10 minutos.
function notify(config, key, text) {
  const now = Date.now();
  if (last.has(key) && now - last.get(key) < COOLDOWN_MS) return;
  last.set(key, now);
  if (config.notify?.desktop !== false && Notification.isSupported()) {
    new Notification({ title: 'Pokeidle Grid', body: text, silent: false }).show();
  }
  if (config.notify?.discordWebhook) {
    sendDiscord(config.notify.discordWebhook, `🟨 **Pokeidle Grid** · ${text}`).catch((e) => console.error('Discord:', e.message));
  }
}

module.exports = { notify, sendDiscord, validWebhook };
