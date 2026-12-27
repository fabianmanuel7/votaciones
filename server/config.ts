import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  COUNTDOWN_MS,
  ROULETTE_MS,
  TAP_WINDOW_MS,
} from '../shared/constants';

const here = path.dirname(fileURLToPath(import.meta.url));
export const PROJECT_ROOT = path.resolve(here, '..');

export interface TimingConfig {
  countdownMs: number;
  tapWindowMs: number;
  rouletteMs: number;
}

export interface AppConfig {
  projectRoot: string;
  dataDir: string;
  dbPath: string;
  photosDir: string;
  backupsDir: string;
  distDir: string;
  port: number;
  host: string;
  adminPinHash: string;
  testMode: boolean;
  timing: TimingConfig;
  botDelayMinMs: number;
  botDelayMaxMs: number;
  seedCategoriesPath: string;
  quiet: boolean;
  /** Para pruebas: permite desactivar backups si se desea. */
  backupsEnabled: boolean;
}

export interface ConfigOverrides {
  projectRoot?: string;
  dataDir?: string;
  port?: number;
  host?: string;
  adminPin?: string;
  adminPinHash?: string;
  testMode?: boolean;
  timing?: Partial<TimingConfig>;
  botDelayMinMs?: number;
  botDelayMaxMs?: number;
  quiet?: boolean;
  backupsEnabled?: boolean;
  distDir?: string;
}

interface ConfigFile {
  adminPinHash?: string;
  port?: number;
}

export function hashPin(pin: string): string {
  return createHash('sha256').update(pin, 'utf8').digest('hex');
}

export function hashToken(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex');
}

function readConfigFile(dataDir: string): ConfigFile {
  const file = path.join(dataDir, 'config.json');
  if (!existsSync(file)) return {};
  try {
    const parsed = JSON.parse(readFileSync(file, 'utf8')) as ConfigFile;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function defaultAdminPin(): string {
  return process.env.ADMIN_PIN?.trim() || '2468';
}

export function loadConfig(overrides: ConfigOverrides = {}): AppConfig {
  const cliArgs = process.argv.slice(2);
  const cliTest = cliArgs.includes('--test') || process.env.TEST_MODE === '1';
  const testMode = overrides.testMode ?? cliTest;

  const projectRoot = overrides.projectRoot ?? PROJECT_ROOT;
  const dataDir =
    overrides.dataDir ??
    process.env.DATA_DIR ??
    path.join(projectRoot, 'data', testMode ? 'pruebas' : '');

  const configFile = readConfigFile(dataDir);
  const envPort = process.env.PORT ? Number(process.env.PORT) : undefined;
  const port =
    overrides.port ??
    (Number.isFinite(envPort) && envPort! > 0 ? envPort! : undefined) ??
    (Number.isFinite(configFile.port) && configFile.port! > 0 ? configFile.port! : undefined) ??
    (testMode ? 3100 : 3000);

  let adminPinHash: string;
  if (overrides.adminPinHash) {
    adminPinHash = overrides.adminPinHash;
  } else if (overrides.adminPin) {
    adminPinHash = hashPin(overrides.adminPin);
  } else if (process.env.ADMIN_PIN) {
    adminPinHash = hashPin(process.env.ADMIN_PIN);
  } else if (configFile.adminPinHash) {
    adminPinHash = configFile.adminPinHash;
  } else {
    adminPinHash = hashPin(defaultAdminPin());
  }

  const timing: TimingConfig = {
    countdownMs: overrides.timing?.countdownMs ?? COUNTDOWN_MS,
    tapWindowMs: overrides.timing?.tapWindowMs ?? TAP_WINDOW_MS,
    rouletteMs: overrides.timing?.rouletteMs ?? ROULETTE_MS,
  };

  const photosDir = path.join(dataDir, 'fotos');
  const backupsDir = path.join(dataDir, 'backups');
  const dbPath = path.join(dataDir, 'evento.sqlite');
  const distDir = overrides.distDir ?? path.join(projectRoot, 'dist');

  if (!overrides.quiet) {
    mkdirSync(dataDir, { recursive: true });
    mkdirSync(photosDir, { recursive: true });
    mkdirSync(backupsDir, { recursive: true });
  }

  return {
    projectRoot,
    dataDir,
    dbPath,
    photosDir,
    backupsDir,
    distDir,
    port,
    host: overrides.host ?? process.env.HOST ?? '0.0.0.0',
    adminPinHash,
    testMode,
    timing,
    botDelayMinMs: overrides.botDelayMinMs ?? 120,
    botDelayMaxMs: overrides.botDelayMaxMs ?? 450,
    seedCategoriesPath: path.join(projectRoot, 'server', 'seed', 'categories.json'),
    quiet: overrides.quiet ?? false,
    backupsEnabled: overrides.backupsEnabled ?? true,
  };
}
