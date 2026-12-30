import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import ffmpegStatic from 'ffmpeg-static';
import { EngineError } from './engine';

export const MAX_CHANT_SECONDS = 3.5;
export const MAX_INTRO_SECONDS = 1.5;

const ffmpegPath = process.env.FFMPEG_PATH || (ffmpegStatic as unknown as string | null) || 'ffmpeg';

export function isChantConverterAvailable(): boolean {
  return ffmpegPath === 'ffmpeg' || existsSync(ffmpegPath);
}

function run(args: string[]): Promise<void> {
  return new Promise((resolve, reject) => {
    execFile(ffmpegPath, args, { timeout: 45_000, windowsHide: true }, (err) =>
      err ? reject(err) : resolve(),
    );
  });
}

/**
 * Convierte lo que mande el celular (audio o video) en un MP3 corto que
 * suena en cualquier equipo: mono y con el volumen nivelado.
 */
async function convertToMp3(input: Buffer, maxSeconds: number, label: string): Promise<Buffer> {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'cantico-'));
  const inPath = path.join(dir, 'entrada');
  const outPath = path.join(dir, 'audio.mp3');
  try {
    await writeFile(inPath, input);
    await run([
      '-hide_banner', '-loglevel', 'error', '-nostdin',
      // Solo archivos locales y contenedores de audio/video conocidos.
      '-protocol_whitelist', 'file',
      '-format_whitelist', 'mov,mp4,m4a,3gp,3g2,mj2,matroska,webm,ogg,mp3,wav,aac,amr,caf,flac',
      '-i', inPath,
      '-map', '0:a:0',
      '-t', String(maxSeconds),
      '-ac', '1',
      '-af', 'loudnorm=I=-14:TP=-1.5:LRA=11',
      '-ar', '44100',
      '-b:a', '128k',
      '-f', 'mp3',
      outPath,
    ]);
    return await readFile(outPath);
  } catch (err) {
    console.error(`[audio] No se pudo convertir ${label}:`, (err as Error).message);
    throw new EngineError(
      'INVALID_AUDIO',
      'No pudimos sacar el sonido de ese archivo. Graba de nuevo o continúa sin audio.',
    );
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

/** Cántico de victoria (máximo 3,5 s). */
export function toChantMp3(input: Buffer): Promise<Buffer> {
  return convertToMp3(input, MAX_CHANT_SECONDS, 'el cántico');
}

/** Frase corta de presentación al revelar finalistas (máximo 1,5 s). */
export function toIntroMp3(input: Buffer): Promise<Buffer> {
  return convertToMp3(input, MAX_INTRO_SECONDS, 'la presentación');
}
