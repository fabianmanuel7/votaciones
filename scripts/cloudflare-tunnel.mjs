#!/usr/bin/env node
/**
 * Túnel Cloudflare para usar la app desde internet si llega a haber señal en la finca.
 * El servidor local sigue escuchando en la red del router: esto solo agrega una URL pública.
 *
 * Uso:
 *   node scripts/cloudflare-tunnel.mjs [--test]
 *
 * Por defecto usa un túnel rápido (URL https://algo.trycloudflare.com, sin cuenta).
 * Opcional, con túnel nombrado de Cloudflare:
 *   - token en CLOUDFLARE_TUNNEL_TOKEN o en data/cloudflare-tunnel.txt (o data/pruebas/...)
 *   - URL pública en CLOUDFLARE_PUBLIC_URL o en data/cloudflare-url.txt
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import QRCode from 'qrcode';
import { ensureCloudflared } from './lib/cloudflared.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const isTest = process.argv.includes('--test');

function readPort() {
  if (process.env.PORT && Number.isFinite(Number(process.env.PORT))) {
    return Number(process.env.PORT);
  }
  const configCandidates = isTest
    ? [path.join(root, 'data', 'pruebas', 'config.json'), path.join(root, 'data', 'config.json')]
    : [path.join(root, 'data', 'config.json')];
  for (const file of configCandidates) {
    if (!existsSync(file)) continue;
    try {
      const parsed = JSON.parse(readFileSync(file, 'utf8'));
      if (Number.isFinite(parsed.port) && parsed.port > 0) return parsed.port;
    } catch {
      /* ignora configuración corrupta */
    }
  }
  return isTest ? 3100 : 3000;
}

function readFirstLine(file) {
  try {
    if (!existsSync(file)) return null;
    const line = readFileSync(file, 'utf8')
      .split(/\r?\n/)
      .map((item) => item.trim())
      .find((item) => item && !item.startsWith('#'));
    return line || null;
  } catch {
    return null;
  }
}

const port = readPort();
const dataDir = path.join(root, 'data', isTest ? 'pruebas' : '');
const tunnelFile = path.join(dataDir, 'tunel.json');

function tunnelToken() {
  return (
    process.env.CLOUDFLARE_TUNNEL_TOKEN?.trim() ||
    readFirstLine(path.join(dataDir, 'cloudflare-tunnel.txt')) ||
    ''
  );
}

function configuredPublicUrl() {
  const raw =
    process.env.CLOUDFLARE_PUBLIC_URL?.trim() ||
    readFirstLine(path.join(dataDir, 'cloudflare-url.txt')) ||
    '';
  return /^https?:\/\//i.test(raw) ? raw.replace(/\/+$/, '') : '';
}

function writeTunnelFile(url) {
  try {
    mkdirSync(dataDir, { recursive: true });
    writeFileSync(
      tunnelFile,
      `${JSON.stringify({ url, pid: process.pid, startedAt: Date.now() }, null, 2)}\n`,
      'utf8',
    );
  } catch {
    /* el panel simplemente no mostrará el QR público */
  }
}

function removeTunnelFile() {
  try {
    if (!existsSync(tunnelFile)) return;
    const current = JSON.parse(readFileSync(tunnelFile, 'utf8'));
    if (current?.pid === process.pid) unlinkSync(tunnelFile);
  } catch {
    /* nada que limpiar */
  }
}

async function hasInternet() {
  try {
    const res = await fetch('https://api.cloudflare.com/client/v4/ips', {
      signal: AbortSignal.timeout(6_000),
      headers: { 'User-Agent': 'premiacion-finca' },
    });
    return res.ok;
  } catch {
    return false;
  }
}

async function waitForLocalServer(timeoutMs = 20_000) {
  const deadline = Date.now() + timeoutMs;
  const url = `http://127.0.0.1:${port}/api/health`;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(1_500) });
      if (res.ok) return true;
    } catch {
      /* aún arrancando */
    }
    await new Promise((resolve) => setTimeout(resolve, 400));
  }
  return false;
}

async function announceUrl(url) {
  console.log('');
  console.log('==============================================');
  console.log('  TÚNEL CLOUDFLARE ACTIVO (necesita internet)');
  console.log('==============================================');
  console.log(`  URL pública : ${url}`);
  console.log(`  Red local   : sigue funcionando en el router (http://IP:${port}/)`);
  console.log('  También aparece en el panel: pestaña QR y red.');
  console.log('  Deja esta ventana abierta. Ctrl+C cierra solo el túnel.');
  console.log('');
  try {
    console.log(await QRCode.toString(url, { type: 'terminal', small: true }));
  } catch {
    /* sin QR en terminal; la URL ya se imprimió */
  }
}

async function main() {
  if (!(await hasInternet())) {
    console.error('');
    console.error('No hay internet en este momento.');
    console.error('Usa iniciar.bat para el modo offline con el router (funciona sin internet).');
    process.exitCode = 1;
    return;
  }

  let binary;
  try {
    binary = await ensureCloudflared(root);
  } catch (err) {
    console.error('');
    console.error(err instanceof Error ? err.message : String(err));
    console.error('Para el modo offline con el router usa iniciar.bat.');
    process.exitCode = 1;
    return;
  }

  if (!(await waitForLocalServer())) {
    console.error('');
    console.error(`El servidor local no responde en http://127.0.0.1:${port}/`);
    console.error('Inicia primero la app con iniciar.bat (o deja que este script la arranque desde el .bat).');
    process.exitCode = 1;
    return;
  }

  const token = tunnelToken();
  const fixedUrl = configuredPublicUrl();
  const args = token
    ? ['tunnel', '--no-autoupdate', 'run', '--token', token]
    : ['tunnel', '--no-autoupdate', '--url', `http://127.0.0.1:${port}`];

  console.log(
    token
      ? `Iniciando túnel de Cloudflare con token configurado hacia http://127.0.0.1:${port} ...`
      : `Iniciando túnel rápido de Cloudflare hacia http://127.0.0.1:${port} ...`,
  );

  let announced = false;
  let cleaned = false;
  let child = null;
  let pendingUrl = token ? fixedUrl : '';
  let ready = false;
  let pendingTimer = null;

  const announce = (url) => {
    if (announced || !url) return;
    announced = true;
    if (pendingTimer) {
      clearTimeout(pendingTimer);
      pendingTimer = null;
    }
    writeTunnelFile(url);
    void announceUrl(url);
  };

  const tryAnnounce = () => {
    if (ready && pendingUrl) announce(pendingUrl);
  };

  const cleanup = () => {
    if (cleaned) return;
    cleaned = true;
    if (pendingTimer) {
      clearTimeout(pendingTimer);
      pendingTimer = null;
    }
    removeTunnelFile();
    if (child && child.exitCode === null && !child.killed) {
      try {
        child.kill();
      } catch {
        /* ya cerró */
      }
    }
  };

  process.on('SIGINT', () => {
    cleanup();
    process.exit(130);
  });
  process.on('SIGTERM', () => {
    cleanup();
    process.exit(143);
  });
  process.on('exit', cleanup);

  child = spawn(binary, args, {
    cwd: root,
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  });

  if (token && fixedUrl) {
    // Si el log tarda en decir "Registered", muestra igual la URL configurada.
    pendingTimer = setTimeout(() => announce(fixedUrl), 8_000);
  }

  const handleChunk = (chunk) => {
    const text = chunk.toString('utf8');
    for (const line of text.split(/\r?\n/)) {
      if (!line.trim()) continue;
      console.log(line);
      if (/Registered tunnel connection/i.test(line)) {
        ready = true;
        tryAnnounce();
      }
      if (!pendingUrl) {
        const match = line.match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/i);
        if (match) {
          pendingUrl = match[0];
          // Respaldo: si el aviso de conexión no aparece, publica tras unos segundos.
          pendingTimer = setTimeout(() => announce(pendingUrl), 6_000);
          tryAnnounce();
        }
      }
    }
  };
  child.stdout?.on('data', handleChunk);
  child.stderr?.on('data', handleChunk);

  child.on('error', (err) => {
    cleanup();
    console.error('');
    console.error(`No se pudo iniciar cloudflared: ${err.message}`);
    console.error('Para el modo offline con el router usa iniciar.bat.');
    process.exitCode = 1;
  });

  child.on('exit', (code) => {
    cleanup();
    if (!announced) {
      console.error('');
      console.error('El túnel no llegó a conectarse. Revisa la conexión a internet.');
      console.error('El servidor local y el modo offline con el router siguen disponibles.');
    } else {
      console.error('');
      console.error('El túnel de Cloudflare se cerró. El servidor local sigue disponible en el router.');
    }
    process.exitCode = code && code !== 0 ? code : announced ? 0 : 1;
    process.exit();
  });
}

main().catch((err) => {
  console.error('Error inesperado:', err);
  process.exitCode = 1;
});
