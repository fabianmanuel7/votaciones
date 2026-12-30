#!/usr/bin/env node
/**
 * Arma el ZIP listo para el evento: código, dist compilado, node_modules (con ffmpeg)
 * y cloudflared.exe incluido, sin data/ ni archivos personales.
 * Uso: node scripts/empaquetar.mjs [--sin-cloudflared] [--conservar]
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { ensureCloudflared } from './lib/cloudflared.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const skipCloudflared = process.argv.includes('--sin-cloudflared');
const keepStaging = process.argv.includes('--conservar');

const pkg = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'));
const version = String(pkg.version || '1.0.0');
const folderName = `premiacion-finca-v${version}`;
const releaseDir = path.join(root, 'release');
const staging = path.join(releaseDir, folderName);
const zipPath = path.join(releaseDir, `${folderName}.zip`);

if (!existsSync(path.join(root, 'dist', 'index.html'))) {
  console.error('Falta dist/index.html. Ejecuta primero: npm run build');
  process.exit(1);
}
if (!existsSync(path.join(root, 'node_modules', 'tsx', 'dist', 'cli.mjs'))) {
  console.error('Falta node_modules. Ejecuta primero: npm install');
  process.exit(1);
}

let cloudflared = null;
if (!skipCloudflared) {
  try {
    cloudflared = await ensureCloudflared(root);
  } catch (err) {
    console.error(err instanceof Error ? err.message : String(err));
    console.error('Puedes generar el ZIP sin cloudflared usando --sin-cloudflared.');
    process.exit(1);
  }
}

rmSync(staging, { recursive: true, force: true });
mkdirSync(staging, { recursive: true });
mkdirSync(releaseDir, { recursive: true });

const excludedPrefixes = [
  '.git/',
  'node_modules/',
  'dist/',
  'data/',
  'tools/',
  'release/',
  'test-results/',
  'playwright-report/',
  'wa-sin-leido/',
];

const listed = execFileSync(
  'git',
  ['ls-files', '-z', '--cached', '--others', '--exclude-standard'],
  { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 },
);
const files = listed
  .split('\0')
  .filter(Boolean)
  .filter((rel) => !excludedPrefixes.some((prefix) => rel.startsWith(prefix)))
  .filter((rel) => !rel.startsWith('wa-sin-leido'));

let copied = 0;
for (const rel of files) {
  const source = path.join(root, rel);
  if (!existsSync(source) || !statSync(source).isFile()) continue;
  const dest = path.join(staging, rel);
  mkdirSync(path.dirname(dest), { recursive: true });
  cpSync(source, dest);
  copied += 1;
}

cpSync(path.join(root, 'dist'), path.join(staging, 'dist'), { recursive: true });
cpSync(path.join(root, 'node_modules'), path.join(staging, 'node_modules'), { recursive: true });

if (cloudflared) {
  const toolsDir = path.join(staging, 'tools');
  mkdirSync(toolsDir, { recursive: true });
  cpSync(cloudflared, path.join(toolsDir, 'cloudflared.exe'));
}

writeFileSync(
  path.join(staging, 'LEEME-RELEASE.txt'),
  [
    `Premiación en la Finca v${version} — paquete listo para usar`,
    '',
    'Requisitos en el portátil: Windows 10/11 y Node.js 24 LTS instalado.',
    'No necesitas internet ni ejecutar instalar.bat: el ZIP ya trae dist/ y node_modules/.',
    '',
    'Antes del evento:',
    '  1. Descomprime este ZIP en una carpeta, por ejemplo C:\\Premiacion.',
    '  2. Haz doble clic en cambiar-pin.bat y define el PIN del panel (anótalo).',
    '',
    'El día del evento:',
    '  - Sin internet (router local, lo normal):',
    '      iniciar.bat  -> abre el panel y los celulares entran por WiFi con el QR.',
    '      iniciar-pruebas.bat -> ensayo con base separada, puerto 3100, PIN 2468.',
    '  - Si llega a haber internet (opcional):',
    '      iniciar-con-internet.bat -> servidor + túnel Cloudflare.',
    '      Imprime la URL https://... que muestra la ventana o el QR en el panel (QR y red).',
    '      El modo local con el router sigue funcionando al mismo tiempo.',
    '',
    'Guía completa: MANUAL.md (y README.md).',
    '',
  ].join('\r\n'),
  'utf8',
);

rmSync(zipPath, { force: true });
const tar = spawnSync(
  'tar',
  ['-a', '-c', '-f', zipPath, '-C', releaseDir, folderName],
  { stdio: 'inherit', windowsHide: true },
);
if (process.platform === 'win32' && tar.status !== 0) {
  console.error('No se pudo crear el ZIP con tar.exe.');
  process.exit(1);
}
if (process.platform !== 'win32') {
  const zip = spawnSync('zip', ['-r', zipPath, folderName], { cwd: releaseDir, stdio: 'inherit' });
  if (zip.status !== 0) {
    console.error('No se pudo crear el ZIP con zip.');
    process.exit(1);
  }
}

if (!keepStaging) rmSync(staging, { recursive: true, force: true });

const sizeMb = (statSync(zipPath).size / (1024 * 1024)).toFixed(1);
console.log('');
console.log(`ZIP listo: ${zipPath}`);
console.log(`Archivos de proyecto copiados: ${copied}`);
console.log(`Tamaño: ${sizeMb} MB (incluye node_modules, dist y cloudflared)`);
