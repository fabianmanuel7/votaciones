#!/usr/bin/env node
/**
 * Configura el PIN del panel y el puerto del servidor.
 * Uso: node scripts/setup.mjs --pin 1234 [--port 3000]
 */
import { createHash, randomInt } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token === '--pin') args.pin = argv[++i];
    else if (token === '--port') args.port = argv[++i];
    else if (token === '--test-port') args.testPort = argv[++i];
    else if (token === '--help' || token === '-h') args.help = true;
  }
  return args;
}

const args = parseArgs(process.argv.slice(2));
if (args.help) {
  console.log('Uso: node scripts/setup.mjs --pin <PIN de 4 a 8 dígitos> [--port 3000] [--test-port 3100]');
  process.exit(0);
}

let pin = args.pin;
let generated = false;
if (!pin) {
  pin = String(randomInt(100000, 999999));
  generated = true;
}
if (!/^\d{4,8}$/.test(pin)) {
  console.error('El PIN debe tener entre 4 y 8 dígitos numéricos.');
  process.exit(1);
}

function parsePort(raw, fallback) {
  const n = Number(raw);
  if (raw === undefined) return fallback;
  if (!Number.isInteger(n) || n < 1 || n > 65535) {
    console.error(`Puerto inválido: ${raw}`);
    process.exit(1);
  }
  return n;
}

const port = parsePort(args.port, 3000);
const testPort = parsePort(args.testPort, 3100);
const pinHash = createHash('sha256').update(pin, 'utf8').digest('hex');

function writeConfig(dir, configPort) {
  mkdirSync(dir, { recursive: true });
  mkdirSync(path.join(dir, 'fotos'), { recursive: true });
  mkdirSync(path.join(dir, 'backups'), { recursive: true });
  const file = path.join(dir, 'config.json');
  writeFileSync(
    file,
    `${JSON.stringify(
      {
        adminPinHash: pinHash,
        port: configPort,
        updatedAt: new Date().toISOString(),
      },
      null,
      2,
    )}\n`,
    'utf8',
  );
  return file;
}

const mainConfig = writeConfig(path.join(root, 'data'), port);
const testConfig = writeConfig(path.join(root, 'data', 'pruebas'), testPort);

console.log('Configuración guardada:');
console.log(`  Evento real : ${mainConfig} (puerto ${port})`);
console.log(`  Modo prueba : ${testConfig} (puerto ${testPort})`);
if (generated) {
  console.log('');
  console.log(`  PIN generado: ${pin}`);
  console.log('  Anótalo: no se vuelve a mostrar. Puedes cambiarlo ejecutando de nuevo este script.');
}
