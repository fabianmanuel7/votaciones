#!/usr/bin/env node
/**
 * Espera a que el servidor local responda y abre el panel en el navegador.
 * Uso: node scripts/open-admin.mjs [--test]
 */
import { spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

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

const port = readPort();
const adminUrl = `http://localhost:${port}/admin`;
const appUrl = `http://localhost:${port}/`;
const healthUrl = `http://127.0.0.1:${port}/api/health`;

async function waitForServer() {
  const deadline = Date.now() + 20000;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(healthUrl, { signal: AbortSignal.timeout(1500) });
      if (res.ok) return true;
    } catch {
      /* aún arrancando */
    }
    await new Promise((resolve) => setTimeout(resolve, 400));
  }
  return false;
}

const ready = await waitForServer();
console.log('');
console.log(`  App participantes: ${appUrl}`);
console.log(`  Panel admin      : ${adminUrl}`);
if (isTest) console.log('  Modo             : PRUEBA (datos en data/pruebas)');
if (!ready) {
  console.log('  El servidor aún no responde. Cuando termine de arrancar, abre la dirección del panel.');
} else if (process.platform === 'win32') {
  try {
    const child = spawn('cmd', ['/c', 'start', '', adminUrl], {
      detached: true,
      stdio: 'ignore',
      windowsHide: true,
    });
    child.unref();
  } catch {
    /* el usuario puede abrir la URL manualmente */
  }
}
