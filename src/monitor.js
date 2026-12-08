// Monitor de CPU e RAM, separado por conta e pelo próprio app.
// Usa app.getAppMetrics() (os mesmos números do gerenciador de tarefas do Chrome).
// Cada conta soma o processo da página e os dos iframes dela (ex.: verificação do Cloudflare).
const { app } = require('electron');
const fs = require('fs');

// RAM real do processo em MB. No Linux usa o PSS (divide a memória compartilhada entre os processos,
// sem contar duas vezes). Fora do Linux, cai para o working set do Electron.
function ramMB(m) {
  try {
    const t = fs.readFileSync(`/proc/${m.pid}/smaps_rollup`, 'utf8');
    const pss = /^Pss:\s+(\d+)/m.exec(t);
    if (pss) return Number(pss[1]) / 1024;
  } catch {}
  return m.memory.workingSetSize / 1024;
}

function pidsOf(wc) {
  const pids = new Set();
  if (!wc || wc.isDestroyed()) return pids;
  try { pids.add(wc.getOSProcessId()); } catch {}
  try { for (const f of wc.mainFrame.framesInSubtree) pids.add(f.osProcessId); } catch {}
  pids.delete(0);
  return pids;
}

// accounts: [{ name, wc }]. Devolve CPU em % do processador inteiro (como o Electron mede) e RAM em MB.
function sample(accounts) {
  const metrics = app.getAppMetrics();
  const byPid = new Map(metrics.map((m) => [m.pid, m]));
  const used = new Set();
  const rows = accounts.map(({ name, wc }) => {
    let cpu = 0, ram = 0;
    for (const pid of pidsOf(wc)) {
      const m = byPid.get(pid);
      if (!m || used.has(pid)) continue;
      used.add(pid);
      cpu += m.cpu.percentCPUUsage;
      ram += ramMB(m);
    }
    return { name, cpu, ram };
  });
  let cpu = 0, ram = 0;
  for (const m of metrics) {
    if (used.has(m.pid)) continue;
    cpu += m.cpu.percentCPUUsage;
    ram += ramMB(m);
  }
  rows.push({ name: 'App (janela, vídeo, rede)', cpu, ram, app: true });
  const total = rows.reduce((t, r) => ({ cpu: t.cpu + r.cpu, ram: t.ram + r.ram }), { cpu: 0, ram: 0 });
  const round = (r) => ({ ...r, cpu: Math.round(r.cpu), ram: Math.round(r.ram) });
  return { rows: rows.map(round), total: round(total), cores: require('os').cpus().length };
}

module.exports = { sample };
