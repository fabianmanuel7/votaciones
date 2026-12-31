import Database from 'better-sqlite3';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import type { NomineesRule, VoterGroup } from '../shared/constants';
import type { AppConfig } from './config';

export type Db = Database.Database;

export interface SeedCategory {
  id: string;
  name: string;
  description?: string;
  voters: VoterGroup;
  nominees: NomineesRule;
  position: number;
  finalistsCount: number;
  enabled: boolean;
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS participant (
  id TEXT PRIMARY KEY,
  token_hash TEXT,
  name TEXT NOT NULL,
  age INTEGER NOT NULL,
  photo TEXT NOT NULL,
  thumb TEXT NOT NULL,
  victory_audio TEXT,
  intro_audio TEXT,
  joined_at INTEGER NOT NULL,
  active INTEGER NOT NULL DEFAULT 1,
  is_bot INTEGER NOT NULL DEFAULT 0,
  no_phone INTEGER NOT NULL DEFAULT 0
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_participant_active_name
  ON participant(lower(name)) WHERE active = 1;

CREATE TABLE IF NOT EXISTS category (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  voters TEXT NOT NULL DEFAULT 'todos',
  nominees TEXT NOT NULL DEFAULT 'todos',
  position INTEGER NOT NULL,
  finalists_count INTEGER NOT NULL DEFAULT 6,
  enabled INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS survey_pick (
  voter_id TEXT NOT NULL REFERENCES participant(id) ON DELETE CASCADE,
  category_id TEXT NOT NULL REFERENCES category(id) ON DELETE CASCADE,
  rank INTEGER NOT NULL CHECK(rank BETWEEN 1 AND 3),
  picked_id TEXT NOT NULL REFERENCES participant(id) ON DELETE CASCADE,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (voter_id, category_id, rank),
  UNIQUE (voter_id, category_id, picked_id)
);
CREATE INDEX IF NOT EXISTS idx_survey_category ON survey_pick(category_id);

CREATE TABLE IF NOT EXISTS finalist (
  category_id TEXT NOT NULL REFERENCES category(id) ON DELETE CASCADE,
  participant_id TEXT NOT NULL REFERENCES participant(id) ON DELETE CASCADE,
  position INTEGER NOT NULL,
  source TEXT NOT NULL DEFAULT 'puntos',
  PRIMARY KEY (category_id, participant_id),
  UNIQUE (category_id, position)
);

CREATE TABLE IF NOT EXISTS vote (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  category_id TEXT NOT NULL REFERENCES category(id) ON DELETE CASCADE,
  round INTEGER NOT NULL,
  voter_id TEXT NOT NULL REFERENCES participant(id) ON DELETE CASCADE,
  choice_id TEXT NOT NULL REFERENCES participant(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  archived INTEGER NOT NULL DEFAULT 0
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_vote_active_unique
  ON vote(category_id, round, voter_id) WHERE archived = 0;
CREATE INDEX IF NOT EXISTS idx_vote_category_round ON vote(category_id, round, archived);

CREATE TABLE IF NOT EXISTS tiebreak_score (
  category_id TEXT NOT NULL REFERENCES category(id) ON DELETE CASCADE,
  round INTEGER NOT NULL,
  attempt INTEGER NOT NULL,
  voter_id TEXT NOT NULL REFERENCES participant(id) ON DELETE CASCADE,
  team_id TEXT NOT NULL REFERENCES participant(id) ON DELETE CASCADE,
  taps INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (category_id, round, attempt, voter_id)
);

CREATE TABLE IF NOT EXISTS winner (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  category_id TEXT NOT NULL REFERENCES category(id) ON DELETE CASCADE,
  round INTEGER NOT NULL,
  participant_id TEXT NOT NULL REFERENCES participant(id) ON DELETE CASCADE,
  method TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  archived INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_winner_category ON winner(category_id, archived);

CREATE TABLE IF NOT EXISTS game_state (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  phase TEXT NOT NULL,
  category_id TEXT,
  round INTEGER NOT NULL DEFAULT 0,
  version INTEGER NOT NULL DEFAULT 1,
  data TEXT NOT NULL DEFAULT '{}',
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS event_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at INTEGER NOT NULL,
  actor TEXT NOT NULL,
  action TEXT NOT NULL,
  detail TEXT
);
CREATE INDEX IF NOT EXISTS idx_event_log_at ON event_log(at);

CREATE TABLE IF NOT EXISTS admin_session (
  token_hash TEXT PRIMARY KEY,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS recovery_request (
  participant_id TEXT PRIMARY KEY REFERENCES participant(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL
);
`;

export function loadSeedCategories(config: AppConfig): SeedCategory[] {
  const file = config.seedCategoriesPath;
  if (!existsSync(file)) return [];
  const raw = JSON.parse(readFileSync(file, 'utf8')) as SeedCategory[];
  if (!Array.isArray(raw)) return [];
  return raw.map((c, index) => ({
    id: String(c.id),
    name: String(c.name),
    description: typeof c.description === 'string' ? c.description : '',
    voters: (['todos', 'jovenes', 'mayores'].includes(c.voters) ? c.voters : 'todos') as VoterGroup,
    nominees: (['todos', 'grupo'].includes(c.nominees) ? c.nominees : 'todos') as NomineesRule,
    position: Number.isFinite(c.position) ? c.position : index + 1,
    finalistsCount: Number.isFinite(c.finalistsCount) ? c.finalistsCount : 6,
    enabled: c.enabled !== false,
  }));
}

export function insertSeedCategories(db: Db, config: AppConfig): void {
  const seed = loadSeedCategories(config);
  const insert = db.prepare(
    `INSERT INTO category (id, name, description, voters, nominees, position, finalists_count, enabled)
     VALUES (@id, @name, @description, @voters, @nominees, @position, @finalistsCount, @enabled)`,
  );
  for (const c of seed) {
    insert.run({
      id: c.id,
      name: c.name,
      description: c.description ?? '',
      voters: c.voters,
      nominees: c.nominees,
      position: c.position,
      finalistsCount: c.finalistsCount,
      enabled: c.enabled ? 1 : 0,
    });
  }
}

export function openDatabase(config: AppConfig, options: { fileMustExist?: boolean } = {}): Db {
  if (!config.quiet) {
    mkdirSync(config.dataDir, { recursive: true });
  }
  mkdirSync(path.dirname(config.dbPath), { recursive: true });
  const db = new Database(config.dbPath, { fileMustExist: options.fileMustExist ?? false });
  db.pragma('journal_mode = WAL');
  db.pragma('synchronous = FULL');
  db.pragma('foreign_keys = ON');
  db.pragma('busy_timeout = 5000');
  db.exec(SCHEMA);

  // Migración segura para bases creadas antes de añadir nota de voz.
  const participantCols = db.prepare('PRAGMA table_info(participant)').all() as Array<{
    name: string;
  }>;
  if (!participantCols.some((col) => col.name === 'victory_audio')) {
    db.exec('ALTER TABLE participant ADD COLUMN victory_audio TEXT');
  }
  if (!participantCols.some((col) => col.name === 'intro_audio')) {
    db.exec('ALTER TABLE participant ADD COLUMN intro_audio TEXT');
  }

  if (!participantCols.some((col) => col.name === 'no_phone')) {
    db.exec('ALTER TABLE participant ADD COLUMN no_phone INTEGER NOT NULL DEFAULT 0');
  }

  // Migración segura para bases creadas antes de añadir la descripción de categoría.
  const categoryCols = db.prepare('PRAGMA table_info(category)').all() as Array<{
    name: string;
  }>;
  if (!categoryCols.some((col) => col.name === 'description')) {
    db.exec("ALTER TABLE category ADD COLUMN description TEXT NOT NULL DEFAULT ''");
  }

  // Limpieza segura: bases viejas podían guardar más finalistas que el cupo configurado.
  const overLimitFinalists = db
    .prepare(
      `SELECT f.category_id AS categoryId, f.participant_id AS participantId
       FROM finalist f
       JOIN category c ON c.id = f.category_id
       WHERE f.position > c.finalists_count`,
    )
    .all() as Array<{ categoryId: string; participantId: string }>;
  if (overLimitFinalists.length > 0) {
    const deleteFinalist = db.prepare(
      'DELETE FROM finalist WHERE category_id = ? AND participant_id = ?',
    );
    db.transaction(() => {
      for (const row of overLimitFinalists) {
        deleteFinalist.run(row.categoryId, row.participantId);
      }
    })();
  }

  const categoryCount = (db.prepare('SELECT COUNT(*) AS n FROM category').get() as { n: number }).n;
  if (categoryCount === 0) {
    insertSeedCategories(db, config);
  }

  const state = db.prepare('SELECT id FROM game_state WHERE id = 1').get();
  if (!state) {
    db.prepare(
      `INSERT INTO game_state (id, phase, category_id, round, version, data, updated_at)
       VALUES (1, 'LOBBY', NULL, 0, 1, '{}', ?)`,
    ).run(Date.now());
  }

  return db;
}

export function seedCategoriesFromConfig(db: Db, config: AppConfig): void {
  insertSeedCategories(db, config);
}
