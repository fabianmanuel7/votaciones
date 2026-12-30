import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  createWriteStream,
  existsSync,
  mkdirSync,
  renameSync,
  rmSync,
  statSync,
} from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

const DOWNLOAD_URLS = {
  'win32-x64':
    'https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-windows-amd64.exe',
  'win32-arm64':
    'https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-windows-arm64.exe',
  'linux-x64':
    'https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-amd64',
  'linux-arm64':
    'https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-arm64',
};

export function cloudflaredBinaryName() {
  return process.platform === 'win32' ? 'cloudflared.exe' : 'cloudflared';
}

export function cloudflaredPath(root) {
  return path.join(root, 'tools', cloudflaredBinaryName());
}

/** Devuelve la ruta de cloudflared si ya está en tools/ o en CLOUDFLARED_PATH. */
export function findCloudflared(root) {
  const candidates = [process.env.CLOUDFLARED_PATH, cloudflaredPath(root)].filter(Boolean);
  for (const candidate of candidates) {
    try {
      if (existsSync(candidate) && statSync(candidate).size > 1024 * 1024) {
        return candidate;
      }
    } catch {
      /* sigue con el siguiente */
    }
  }
  return null;
}

/** Consigue cloudflared: lo usa si existe o lo descarga (necesita internet una vez). */
export async function ensureCloudflared(root, { log = console.log } = {}) {
  const existing = findCloudflared(root);
  if (existing) return existing;

  const key = `${process.platform}-${process.arch}`;
  const url = DOWNLOAD_URLS[key];
  if (!url) {
    throw new Error(
      `No hay descarga automática de cloudflared para ${key}. Descárgalo y guárdalo en ${cloudflaredPath(root)}.`,
    );
  }

  const dest = cloudflaredPath(root);
  const tmp = `${dest}.descargando`;
  mkdirSync(path.dirname(dest), { recursive: true });
  log('Descargando cloudflared desde Cloudflare (solo la primera vez)...');

  let res;
  try {
    res = await fetch(url, {
      redirect: 'follow',
      signal: AbortSignal.timeout(180_000),
      headers: { 'User-Agent': 'premiacion-finca' },
    });
  } catch (err) {
    throw new Error(
      `No se pudo descargar cloudflared (¿hay internet?). Detalle: ${err instanceof Error ? err.message : String(err)}`,
    );
  }
  if (!res.ok || !res.body) {
    throw new Error(`No se pudo descargar cloudflared (HTTP ${res.status}).`);
  }

  try {
    await pipeline(Readable.fromWeb(res.body), createWriteStream(tmp));
    if (statSync(tmp).size < 5 * 1024 * 1024) {
      throw new Error('La descarga de cloudflared quedó incompleta.');
    }
    rmSync(dest, { force: true });
    renameSync(tmp, dest);
    if (process.platform !== 'win32') chmodSync(dest, 0o755);
  } catch (err) {
    rmSync(tmp, { force: true });
    throw err;
  }

  const check = spawnSync(dest, ['--version'], {
    encoding: 'utf8',
    timeout: 15_000,
    windowsHide: true,
  });
  if (check.status !== 0) {
    rmSync(dest, { force: true });
    throw new Error('cloudflared se descargó pero no se pudo ejecutar en este equipo.');
  }
  log(`cloudflared listo en ${path.relative(root, dest)} (${check.stdout.trim().split(/\r?\n/)[0] ?? 'ok'})`);
  return dest;
}
