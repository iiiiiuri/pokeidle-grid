// Controle pelo celular, só pela sua rede Tailscale.
// - O servidor escuta SOMENTE no IP do Tailscale deste PC (100.x.y.z). Nunca em 0.0.0.0, nunca na rede local.
//   Quem não está na sua rede Tailscale não consegue nem chegar à porta.
// - Pede senha. O login vira um cookie (HttpOnly, SameSite=Strict) derivado da senha: trocar a senha desloga tudo.
// - Ações (recarregar, ligar/desligar, economia) exigem o cookie e um cabeçalho próprio, contra cliques forjados.
// - O tráfego do Tailscale já vai criptografado (WireGuard) entre os seus aparelhos.
const http = require('http');
const os = require('os');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFile } = require('child_process');

const COOKIE = 'pg_auth';
const MAX_FAILS = 5;
const FAIL_WINDOW_MS = 10 * 60 * 1000;

function tailscaleIPv4() {
  for (const [name, list] of Object.entries(os.networkInterfaces())) {
    for (const a of list || []) {
      if (a.family !== 'IPv4' || a.internal) continue;
      const [x, y] = a.address.split('.').map(Number);
      // 100.64.0.0/10 é a faixa do Tailscale (CGNAT).
      if (name.startsWith('tailscale') || (x === 100 && y >= 64 && y <= 127)) return a.address;
    }
  }
  return null;
}

// Nome MagicDNS do PC (ex.: iuri-laptop.tailxxxx.ts.net), se o comando tailscale existir.
function tailscaleName() {
  return new Promise((resolve) => {
    execFile('tailscale', ['status', '--json'], { timeout: 4000 }, (err, out) => {
      if (err) return resolve(null);
      try { resolve(JSON.parse(out).Self.DNSName.replace(/\.$/, '') || null); } catch { resolve(null); }
    });
  });
}

const newPassword = () => crypto.randomBytes(9).toString('base64url'); // 12 caracteres
const tokenFor = (password) => crypto.createHmac('sha256', password).update('pokeidle-grid-remote-v1').digest('base64url');

function safeEqual(a, b) {
  const x = Buffer.from(String(a)), y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

function readCookie(req, name) {
  for (const part of String(req.headers.cookie || '').split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === name) return v.join('=');
  }
  return null;
}

function readBody(req, limit = 4096) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', (c) => { data += c; if (data.length > limit) { reject(new Error('grande demais')); req.destroy(); } });
    req.on('end', () => resolve(data));
    req.on('error', reject);
  });
}

const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
  'Cache-Control': 'no-store',
};

function send(res, status, body, type = 'application/json; charset=utf-8', extra = {}) {
  res.writeHead(status, { 'Content-Type': type, ...SECURITY_HEADERS, ...extra });
  res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
}

// hooks: getConfig(), getState(), capture(i) -> Buffer JPEG, action(name, arg)
function createRemote(hooks) {
  let server = null;
  let boundTo = null;
  let lastError = null;
  const fails = new Map(); // ip -> [timestamps]
  const page = fs.readFileSync(path.join(__dirname, 'remote.html'), 'utf8');

  const cfg = () => hooks.getConfig().remote;
  const authed = (req) => {
    const c = readCookie(req, COOKIE);
    return !!c && !!cfg().password && safeEqual(c, tokenFor(cfg().password));
  };
  const tooMany = (ip) => (fails.get(ip) || []).filter((t) => Date.now() - t < FAIL_WINDOW_MS).length >= MAX_FAILS;

  async function handle(req, res) {
    const url = new URL(req.url, 'http://x');
    const ip = req.socket.remoteAddress;
    // Só aceita o endereço do próprio PC na rede Tailscale (IP ou nome .ts.net), contra DNS rebinding.
    const host = String(req.headers.host || '').replace(/:\d+$/, '');
    if (host !== boundTo?.split(':')[0] && !/^[a-z0-9-]+\.[a-z0-9-]+\.ts\.net$/i.test(host)) {
      return send(res, 421, { error: 'Endereço não permitido' });
    }

    if (req.method === 'GET' && url.pathname === '/') {
      return send(res, 200, page, 'text/html; charset=utf-8', {
        'Content-Security-Policy': "default-src 'self'; img-src 'self' blob:; style-src 'unsafe-inline'; script-src 'unsafe-inline'; frame-ancestors 'none'",
      });
    }

    if (req.method === 'POST' && url.pathname === '/api/login') {
      if (tooMany(ip)) return send(res, 429, { error: 'Muitas tentativas. Espere 10 minutos.' });
      let pass = '';
      try { pass = JSON.parse(await readBody(req)).password || ''; } catch {}
      if (!cfg().password || !safeEqual(pass, cfg().password)) {
        fails.set(ip, [...(fails.get(ip) || []), Date.now()]);
        return send(res, 401, { error: 'Senha errada' });
      }
      fails.delete(ip);
      const cookie = `${COOKIE}=${tokenFor(cfg().password)}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${60 * 60 * 24 * 90}`;
      return send(res, 200, { ok: true }, undefined, { 'Set-Cookie': cookie });
    }

    if (!authed(req)) return send(res, 401, { error: 'Entre com a senha' });

    // Ações só com o cabeçalho próprio (um site qualquer não consegue mandar ele por formulário).
    if (req.method === 'POST' && req.headers['x-pokeidle-grid'] !== '1') return send(res, 403, { error: 'Pedido recusado' });

    if (req.method === 'GET' && url.pathname === '/api/state') return send(res, 200, hooks.getState());

    let m;
    if (req.method === 'GET' && (m = /^\/api\/shot\/(\d)$/.exec(url.pathname))) {
      const jpg = await hooks.capture(Number(m[1]));
      if (!jpg) return send(res, 404, { error: 'Sem imagem' });
      return send(res, 200, jpg, 'image/jpeg');
    }
    if (req.method === 'POST' && (m = /^\/api\/(reload|toggle)\/(\d|all)$/.exec(url.pathname))) {
      hooks.action(m[1], m[2] === 'all' ? 'all' : Number(m[2]));
      return send(res, 200, { ok: true });
    }
    if (req.method === 'POST' && url.pathname === '/api/fps') {
      let mode = '';
      try { mode = JSON.parse(await readBody(req)).mode; } catch {}
      hooks.action('fps', mode);
      return send(res, 200, { ok: true });
    }
    if (req.method === 'POST' && url.pathname === '/api/logout') {
      return send(res, 200, { ok: true }, undefined, { 'Set-Cookie': `${COOKIE}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0` });
    }
    return send(res, 404, { error: 'Não encontrado' });
  }

  function stop() {
    if (server) { server.close(); server.closeAllConnections?.(); }
    server = null;
    boundTo = null;
  }

  // Liga/desliga conforme a configuração. Chamado ao abrir, ao mudar a config e de tempos em tempos
  // (o Tailscale pode conectar depois do app).
  function sync() {
    const c = cfg();
    const ip = c.enabled ? tailscaleIPv4() : null;
    const want = ip ? `${ip}:${c.port}` : null;
    if (want === boundTo) return;
    stop();
    lastError = c.enabled && !ip ? 'Tailscale não encontrado neste PC (está conectado?)' : null;
    if (!want) return;
    const s = http.createServer((req, res) => {
      handle(req, res).catch((e) => { try { send(res, 500, { error: e.message }); } catch {} });
    });
    s.on('error', (e) => { lastError = e.code === 'EADDRINUSE' ? `A porta ${c.port} já está em uso` : e.message; stop(); });
    s.listen(c.port, ip, () => { boundTo = want; lastError = null; });
    server = s;
  }

  setInterval(sync, 60 * 1000);

  return {
    sync,
    stop,
    async info() {
      const c = cfg();
      const ip = tailscaleIPv4();
      const name = ip ? await tailscaleName() : null;
      return {
        enabled: c.enabled,
        running: !!boundTo,
        ip,
        port: c.port,
        urls: boundTo ? [name && `http://${name}:${c.port}`, `http://${ip}:${c.port}`].filter(Boolean) : [],
        error: lastError,
      };
    },
  };
}

module.exports = { createRemote, newPassword };
