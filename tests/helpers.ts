import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AdminCommand } from '../shared/types';
import { loadConfig, type AppConfig, type TimingConfig } from '../server/config';
import type { SeedCategory } from '../server/db';
import { GameEngine } from '../server/engine';

export const TEST_SEED: SeedCategory[] = [
  {
    id: 'cat-todos',
    name: 'Categoría todos',
    voters: 'todos',
    nominees: 'todos',
    position: 1,
    finalistsCount: 2,
    enabled: true,
  },
  {
    id: 'cat-jovenes',
    name: 'Categoría jóvenes',
    voters: 'jovenes',
    nominees: 'todos',
    position: 2,
    finalistsCount: 2,
    enabled: true,
  },
  {
    id: 'cat-mayores',
    name: 'Categoría mayores',
    voters: 'mayores',
    nominees: 'todos',
    position: 3,
    finalistsCount: 2,
    enabled: true,
  },
];

export interface TestEnv {
  config: AppConfig;
  dir: string;
  cleanup: () => void;
}

export interface TestConfigOptions {
  seed?: SeedCategory[];
  timing?: Partial<TimingConfig>;
  testMode?: boolean;
  adminPin?: string;
  backupsEnabled?: boolean;
  botDelayMinMs?: number;
  botDelayMaxMs?: number;
}

export function createTestEnv(options: TestConfigOptions = {}): TestEnv {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'premiacion-test-'));
  mkdirSync(dir, { recursive: true });
  const config = loadConfig({
    dataDir: dir,
    adminPin: options.adminPin ?? '1234',
    testMode: options.testMode ?? true,
    quiet: true,
    backupsEnabled: options.backupsEnabled ?? false,
    timing: {
      countdownMs: 40,
      tapWindowMs: 140,
      rouletteMs: 50,
      ...options.timing,
    },
    botDelayMinMs: options.botDelayMinMs ?? 5,
    botDelayMaxMs: options.botDelayMaxMs ?? 15,
  });
  const seed = options.seed ?? TEST_SEED;
  const seedPath = path.join(dir, 'seed.json');
  writeFileSync(seedPath, JSON.stringify(seed), 'utf8');
  config.seedCategoriesPath = seedPath;
  return {
    config,
    dir,
    cleanup: () => {
      try {
        rmSync(dir, { recursive: true, force: true });
      } catch {
        /* Windows puede mantener algún archivo unos ms */
      }
    },
  };
}

export function jpeg(tag: string): Buffer {
  return Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from(tag, 'utf8')]);
}

export interface Registered {
  id: string;
  token: string;
  name: string;
  age: number;
}

export function addParticipant(
  engine: GameEngine,
  name: string,
  age: number,
  options: { connect?: boolean } = {},
): Registered {
  const result = engine.registerParticipant({
    name,
    age,
    photo: jpeg(`foto-${name}`),
    thumb: jpeg(`thumb-${name}`),
  });
  if (options.connect !== false) engine.setConnected(result.participantId, true);
  return { id: result.participantId, token: result.token, name, age };
}

export type AdminCommandInput = AdminCommand extends infer C
  ? C extends { expectedVersion: number }
    ? Omit<C, 'expectedVersion'>
    : never
  : never;

export function admin(engine: GameEngine, cmd: AdminCommandInput): { version: number } {
  return engine.executeAdminCommand({
    ...cmd,
    expectedVersion: engine.getVersion(),
  } as AdminCommand);
}

export function startSurvey(engine: GameEngine): void {
  admin(engine, { type: 'phase:start_survey' });
}

export function submitAll(
  engine: GameEngine,
  voterId: string,
  categoryId: string,
  picks: [string, string, string],
): void {
  engine.submitSurvey(voterId, { categoryId, picks });
}

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function waitFor(
  predicate: () => boolean,
  timeoutMs = 2500,
  stepMs = 10,
): Promise<void> {
  const start = Date.now();
  while (!predicate()) {
    if (Date.now() - start > timeoutMs) throw new Error('waitFor: tiempo agotado');
    await sleep(stepMs);
  }
}
