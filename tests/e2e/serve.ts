import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { buildApp } from '../../server/app';
import { loadConfig } from '../../server/config';
import type { SeedCategory } from '../../server/db';

const E2E_PORT = Number(process.env.E2E_PORT || 3199);
const E2E_ADMIN_PIN = process.env.E2E_ADMIN_PIN || '2468';

const E2E_SEED: SeedCategory[] = [
  {
    id: 'cat-todos',
    name: 'El / La alma de la fiesta',
    description: 'Si no ha llegado, el ambiente no prende; donde entra, se arma la rumba.',
    voters: 'todos',
    nominees: 'todos',
    position: 1,
    finalistsCount: 3,
    enabled: true,
  },
  {
    id: 'cat-jovenes',
    name: 'El / La influencer',
    description: 'No da dos pasos sin grabar historia, selfie o mandar el resumen del evento.',
    voters: 'jovenes',
    nominees: 'todos',
    position: 2,
    finalistsCount: 3,
    enabled: true,
  },
  {
    id: 'cat-mayores',
    name: 'El / La Piolín de WhatsApp',
    description: 'Manda imágenes con flores, brillos y «bendecido día» todos los días a las 6 a.m.',
    voters: 'mayores',
    nominees: 'todos',
    position: 3,
    finalistsCount: 3,
    enabled: true,
  },
];

async function main(): Promise<void> {
  const dataDir = mkdtempSync(path.join(os.tmpdir(), 'premiacion-e2e-'));
  mkdirSync(path.join(dataDir, 'fotos'), { recursive: true });
  mkdirSync(path.join(dataDir, 'backups'), { recursive: true });

  const seedPath = path.join(dataDir, 'seed.json');
  writeFileSync(seedPath, JSON.stringify(E2E_SEED, null, 2), 'utf8');

  const config = loadConfig({
    dataDir,
    port: E2E_PORT,
    host: '127.0.0.1',
    adminPin: E2E_ADMIN_PIN,
    testMode: true,
    quiet: true,
    backupsEnabled: false,
    botDelayMinMs: 25,
    botDelayMaxMs: 60,
    timing: {
      countdownMs: 3000,
      tapWindowMs: 10000,
      rouletteMs: 3000,
    },
  });
  config.seedCategoriesPath = seedPath;

  const built = await buildApp(config, {
    serveStatic: true,
    enableBots: true,
    autoStart: true,
  });

  await built.app.listen({ port: config.port, host: config.host });
  console.log(`[e2e] Servidor listo en http://127.0.0.1:${config.port} (datos: ${dataDir})`);

  let shuttingDown = false;
  const shutdown = async (): Promise<void> => {
    if (shuttingDown) return;
    shuttingDown = true;
    try {
      await built.close();
    } finally {
      try {
        rmSync(dataDir, { recursive: true, force: true });
      } catch {
        /* Windows puede retener algún descriptor unos ms */
      }
    }
    process.exit(0);
  };

  process.on('SIGINT', () => void shutdown());
  process.on('SIGTERM', () => void shutdown());
}

main().catch((err) => {
  console.error('[e2e] Error fatal iniciando servidor de pruebas:', err);
  process.exit(1);
});
