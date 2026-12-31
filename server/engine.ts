import { randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { EventEmitter } from 'node:events';
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type {
  Ack,
  AdminCategory,
  AdminCategoryStatus,
  AdminCommand,
  AdminLoginResponse,
  AdminNetworkAddress,
  AdminParticipant,
  AdminRecoveryRequest,
  AdminSnapshot,
  AdminTiebreak,
  GalleryItem,
  Me,
  PublicCategory,
  PublicCurrent,
  PublicParticipant,
  PublicRevealed,
  PublicSurvey,
  PublicTiebreak,
  RegisterResponse,
  RevealedCount,
  Snapshot,
  SurveyPicks,
  TiebreakProgress,
  TiebreakResult,
} from '../shared/types';
import {
  ADMIN_SESSION_MS,
  MAX_ACTIVE_PARTICIPANTS,
  MAX_FINALISTS,
  MAX_TAPS_PER_SECOND,
  MAX_TIEBREAK_ATTEMPTS,
  MIN_FINALISTS_COUNT,
  SURVEY_POINTS,
  isAgeInVoterGroup,
} from '../shared/constants';
import type {
  NomineesRule,
  Phase,
  TiebreakResolution,
  TiebreakStatus,
  VoterGroup,
  WinnerMethod,
} from '../shared/constants';
import { hashPin, hashToken, type AppConfig } from './config';
import {
  openDatabase,
  seedCategoriesFromConfig,
  type Db,
} from './db';
import {
  computeFinalists,
  computeTiebreakResult,
  computeVoteOutcome,
  pickRandom,
  shuffle,
  type Rng,
  type SurveyTally,
  type VoteRecord,
} from './logic';

export class EngineError extends Error {
  code: string;
  statusCode: number;

  constructor(code: string, message: string, statusCode = 400) {
    super(message);
    this.name = 'EngineError';
    this.code = code;
    this.statusCode = statusCode;
  }
}

export interface EngineOptions {
  now?: () => number;
  rng?: Rng;
}

interface ParticipantRow {
  id: string;
  token_hash: string | null;
  name: string;
  age: number;
  photo: string;
  thumb: string;
  victory_audio: string | null;
  intro_audio: string | null;
  joined_at: number;
  active: number;
  is_bot: number;
  /** 1 si el administrador la agregó: se puede nominar y votar por ella, pero no vota. */
  no_phone: number;
}

interface CategoryRow {
  id: string;
  name: string;
  description: string;
  voters: VoterGroup;
  nominees: NomineesRule;
  position: number;
  finalists_count: number;
  enabled: number;
}

interface GameStateRow {
  id: number;
  phase: Phase;
  category_id: string | null;
  round: number;
  version: number;
  data: string;
  updated_at: number;
}

interface TiebreakState {
  contenders: string[];
  teams: Record<string, string>;
  attempt: number;
  status: TiebreakStatus;
  baseCounts: Record<string, number>;
  launchAt?: number;
  startAt?: number;
  endAt?: number;
  rouletteEndsAt?: number;
  result?: TiebreakResult;
  resolvedBy?: TiebreakResolution;
  winnerIds?: string[];
  rouletteWinnerId?: string;
}

interface CurrentBallot {
  categoryId: string;
  round: number;
  ids: string[];
}

interface StateData {
  surveyStartedAt?: number;
  currentBallot?: CurrentBallot;
  votingOpenedAt?: number;
  votingClosedAt?: number;
  presentationStartedAt?: number;
  /** Cuántos finalistas se han mostrado ya en FINAL.PRESENTACION (de uno en uno). */
  revealedFinalistsCount?: number;
  tiebreak?: TiebreakState;
}

export interface ChangeInfo {
  version: number;
  phase: Phase;
  previousPhase: Phase;
  phaseChanged: boolean;
  categoryChanged: boolean;
  wiped?: boolean;
  reason: string;
}

interface CommitInfo extends ChangeInfo {
  previousPhase: Phase;
}

interface AfterCommitOptions {
  emitBefore?: () => void;
  backup?: boolean;
}

interface ConstraintRow {
  seq: number;
}

const MAX_TAP_BATCH_COUNT = 50;
const ADMIN_MAX_FAILURES_BEFORE_LOCK = 5;
const ADMIN_LOCK_BASE_MS = 60_000;
const ADMIN_LOCK_MAX_MS = 15 * 60_000;

function cleanName(raw: string): string {
  return raw.normalize('NFKC').replace(/\s+/g, ' ').trim();
}

function nameKey(name: string): string {
  return cleanName(name).toLocaleLowerCase('es');
}

function parseData(raw: string): StateData {
  try {
    const parsed = JSON.parse(raw || '{}') as StateData;
    if (parsed && typeof parsed === 'object') return parsed;
  } catch {
    /* datos corruptos: se ignoran */
  }
  return {};
}

export class GameEngine extends EventEmitter {
  readonly config: AppConfig;
  readonly db: Db;
  private readonly now: () => number;
  private readonly rng: () => number;
  private readonly connectedIds = new Set<string>();
  private readonly timers: {
    start?: NodeJS.Timeout;
    finish?: NodeJS.Timeout;
    roulette?: NodeJS.Timeout;
    progress?: NodeJS.Timeout;
  } = {};
  private readonly tapBuckets = new Map<string, { tokens: number; last: number }>();
  private readonly adminAttempts = new Map<string, { fails: number; lockedUntil: number }>();
  private backupChain: Promise<void> = Promise.resolve();
  private backupCounter = 0;
  private started = false;
  private disposed = false;

  constructor(config: AppConfig, db?: Db, options: EngineOptions = {}) {
    super();
    this.config = config;
    this.db = db ?? openDatabase(config);
    this.now = options.now ?? (() => Date.now());
    this.rng = options.rng ?? Math.random;
    // Asegura las filas base si la base se abrió sin pasar por openDatabase.
    const state = this.db.prepare('SELECT id FROM game_state WHERE id = 1').get();
    if (!state) {
      this.db
        .prepare(
          `INSERT INTO game_state (id, phase, category_id, round, version, data, updated_at)
           VALUES (1, 'LOBBY', NULL, 0, 1, '{}', ?)`,
        )
        .run(this.now());
    }
    const catCount = (
      this.db.prepare('SELECT COUNT(*) AS n FROM category').get() as { n: number }
    ).n;
    if (catCount === 0) seedCategoriesFromConfig(this.db, this.config);
  }

  /* ------------------------------------------------------------------ */
  /* Ciclo de vida                                                       */
  /* ------------------------------------------------------------------ */

  start(): void {
    if (this.started) return;
    this.started = true;
    this.syncTiebreakOnStart();
  }

  dispose(): void {
    this.disposed = true;
    this.clearAllTiebreakTimers();
    if (this.timers.progress) clearTimeout(this.timers.progress);
    this.timers.progress = undefined;
    this.removeAllListeners();
  }

  setConnected(participantId: string, connected: boolean): void {
    if (connected) this.connectedIds.add(participantId);
    else this.connectedIds.delete(participantId);
  }

  isParticipantConnected(participantId: string): boolean {
    return this.connectedIds.has(participantId);
  }

  clearConnections(): void {
    this.connectedIds.clear();
  }

  getVersion(): number {
    return this.getState().version;
  }

  nowMs(): number {
    return this.now();
  }

  getPhase(): Phase {
    return this.getState().phase;
  }

  getReactionParticipant(participantId: string): PublicParticipant | null {
    const row = this.getActiveParticipant(participantId);
    return row ? this.publicParticipant(row) : null;
  }

  getPhotoInfo(
    participantId: string,
    size: 'photo' | 'thumb',
  ): { absolutePath: string; contentType: string } | null {
    const row = this.getParticipant(participantId);
    if (!row) return null;
    const filename = path.basename(size === 'thumb' ? row.thumb : row.photo);
    const absolutePath = path.join(this.config.photosDir, filename);
    if (!existsSync(absolutePath)) return null;
    const ext = path.extname(filename).toLowerCase();
    const contentType =
      ext === '.svg' ? 'image/svg+xml; charset=utf-8' : ext === '.png' ? 'image/png' : 'image/jpeg';
    return { absolutePath, contentType };
  }

  getAudioInfo(
    participantId: string,
    kind: 'chant' | 'intro' = 'chant',
  ): { absolutePath: string; contentType: string } | null {
    const row = this.getParticipant(participantId);
    const file = kind === 'intro' ? row?.intro_audio : row?.victory_audio;
    if (!row || !file) return null;
    const filename = path.basename(file);
    const absolutePath = path.join(this.config.photosDir, filename);
    if (!existsSync(absolutePath)) return null;
    const ext = path.extname(filename).toLowerCase();
    const contentType =
      ext === '.webm'
        ? 'audio/webm'
        : ext === '.ogg'
          ? 'audio/ogg'
          : ext === '.m4a'
            ? 'audio/mp4'
            : ext === '.mp4'
              ? 'audio/mp4'
              : ext === '.mp3'
                ? 'audio/mpeg'
                : ext === '.wav'
                  ? 'audio/wav'
                  : ext === '.aac'
                    ? 'audio/aac'
                    : 'application/octet-stream';
    return { absolutePath, contentType };
  }

  /* ------------------------------------------------------------------ */
  /* Utilidades internas                                                  */
  /* ------------------------------------------------------------------ */

  private transact<T>(fn: () => T): T {
    return this.db.transaction(fn)();
  }

  private getState(): GameStateRow {
    return this.db
      .prepare(
        'SELECT id, phase, category_id, round, version, data, updated_at FROM game_state WHERE id = 1',
      )
      .get() as GameStateRow;
  }

  private getParticipant(id: string): ParticipantRow | undefined {
    return this.db
      .prepare(
        `SELECT id, token_hash, name, age, photo, thumb, victory_audio, intro_audio, joined_at, active, is_bot, no_phone
         FROM participant WHERE id = ?`,
      )
      .get(id) as ParticipantRow | undefined;
  }

  private getActiveParticipant(id: string): ParticipantRow | undefined {
    const row = this.getParticipant(id);
    return row && row.active === 1 ? row : undefined;
  }

  private getActiveParticipants(): ParticipantRow[] {
    return this.db
      .prepare(
        `SELECT id, token_hash, name, age, photo, thumb, victory_audio, intro_audio, joined_at, active, is_bot, no_phone
         FROM participant WHERE active = 1 ORDER BY joined_at ASC, id ASC`,
      )
      .all() as ParticipantRow[];
  }

  private getCategory(id: string): CategoryRow | undefined {
    return this.db
      .prepare(
        `SELECT id, name, description, voters, nominees, position, finalists_count, enabled
         FROM category WHERE id = ?`,
      )
      .get(id) as CategoryRow | undefined;
  }

  private getAllCategories(): CategoryRow[] {
    return this.db
      .prepare(
        `SELECT id, name, description, voters, nominees, position, finalists_count, enabled
         FROM category ORDER BY position ASC, id ASC`,
      )
      .all() as CategoryRow[];
  }

  private getEnabledCategories(): CategoryRow[] {
    return this.getAllCategories().filter((c) => c.enabled === 1);
  }

  private getActiveFinalists(categoryId: string): ParticipantRow[] {
    return this.db
      .prepare(
        `SELECT p.id, p.token_hash, p.name, p.age, p.photo, p.thumb, p.victory_audio, p.intro_audio, p.joined_at, p.active, p.is_bot, p.no_phone
         FROM finalist f
         JOIN participant p ON p.id = f.participant_id AND p.active = 1
         WHERE f.category_id = ?
         ORDER BY f.position ASC`,
      )
      .all(categoryId) as ParticipantRow[];
  }

  private getActiveWinners(categoryId: string): Array<{
    id: number;
    round: number;
    method: WinnerMethod;
    participant: ParticipantRow;
  }> {
    const rows = this.db
      .prepare(
        `SELECT w.id AS winner_id, w.round AS winner_round, w.method AS winner_method,
                p.id, p.token_hash, p.name, p.age, p.photo, p.thumb, p.victory_audio, p.intro_audio, p.joined_at, p.active, p.is_bot, p.no_phone
         FROM winner w
         JOIN participant p ON p.id = w.participant_id AND p.active = 1
         WHERE w.category_id = ? AND w.archived = 0
         ORDER BY w.id ASC`,
      )
      .all(categoryId) as Array<
      ParticipantRow & { winner_id: number; winner_round: number; winner_method: WinnerMethod }
    >;
    return rows.map((row) => ({
      id: row.winner_id,
      round: row.winner_round,
      method: row.winner_method,
      participant: {
        id: row.id,
        token_hash: row.token_hash,
        name: row.name,
        age: row.age,
        photo: row.photo,
        thumb: row.thumb,
        victory_audio: row.victory_audio,
        intro_audio: row.intro_audio,
        joined_at: row.joined_at,
        active: row.active,
        is_bot: row.is_bot,
        no_phone: row.no_phone,
      },
    }));
  }

  private hasAnyWinner(categoryId: string): boolean {
    const row = this.db
      .prepare('SELECT 1 AS x FROM winner WHERE category_id = ? LIMIT 1')
      .get(categoryId);
    return Boolean(row);
  }

  private hasActiveWinner(categoryId: string): boolean {
    return this.getActiveWinners(categoryId).length > 0;
  }

  private getActiveVotes(categoryId: string, round: number): VoteRecord[] {
    return this.db
      .prepare(
        `SELECT v.voter_id AS voterId, v.choice_id AS choiceId
         FROM vote v
         JOIN participant p ON p.id = v.voter_id AND p.active = 1
         WHERE v.category_id = ? AND v.round = ? AND v.archived = 0
         ORDER BY v.id ASC`,
      )
      .all(categoryId, round) as VoteRecord[];
  }

  private getActiveVote(voterId: string, categoryId: string, round: number): { choiceId: string } | undefined {
    return this.db
      .prepare(
        `SELECT choice_id AS choiceId FROM vote
         WHERE category_id = ? AND round = ? AND voter_id = ? AND archived = 0`,
      )
      .get(categoryId, round, voterId) as { choiceId: string } | undefined;
  }

  private getNextRoundForCategory(categoryId: string): number {
    const row = this.db
      .prepare(
        `SELECT MAX(r) AS maxRound FROM (
           SELECT round AS r FROM vote WHERE category_id = ?
           UNION ALL
           SELECT round AS r FROM winner WHERE category_id = ?
           UNION ALL
           SELECT round AS r FROM tiebreak_score WHERE category_id = ?
         )`,
      )
      .get(categoryId, categoryId, categoryId) as { maxRound: number | null };
    return (row.maxRound ?? 0) + 1;
  }

  private getSurveySubmittedCategoryIds(voterId: string): string[] {
    const rows = this.db
      .prepare(
        `SELECT DISTINCT sp.category_id AS categoryId
         FROM survey_pick sp
         JOIN category c ON c.id = sp.category_id AND c.enabled = 1
         WHERE sp.voter_id = ?
         ORDER BY c.position ASC, c.id ASC`,
      )
      .all(voterId) as Array<{ categoryId: string }>;
    return rows.map((r) => r.categoryId);
  }

  private getSurveyPicksForVoter(voterId: string): Record<string, SurveyPicks> {
    const rows = this.db
      .prepare(
        `SELECT sp.category_id AS categoryId, sp.rank AS rank, sp.picked_id AS pickedId
         FROM survey_pick sp
         JOIN category c ON c.id = sp.category_id AND c.enabled = 1
         WHERE sp.voter_id = ?
         ORDER BY sp.category_id ASC, sp.rank ASC`,
      )
      .all(voterId) as Array<{ categoryId: string; rank: number; pickedId: string }>;
    const grouped = new Map<string, string[]>();
    for (const row of rows) {
      const list = grouped.get(row.categoryId) ?? [];
      list[row.rank - 1] = row.pickedId;
      grouped.set(row.categoryId, list);
    }
    const picks: Record<string, SurveyPicks> = {};
    for (const [categoryId, list] of grouped) {
      if (list.length === 3 && list.every((id) => typeof id === 'string')) {
        picks[categoryId] = [list[0], list[1], list[2]];
      }
    }
    return picks;
  }

  private getSurveyCompletedMap(): Map<string, number> {
    const rows = this.db
      .prepare(
        `SELECT sp.voter_id AS voterId, COUNT(DISTINCT sp.category_id) AS n
         FROM survey_pick sp
         JOIN category c ON c.id = sp.category_id AND c.enabled = 1
         JOIN participant p ON p.id = sp.voter_id AND p.active = 1
         GROUP BY sp.voter_id`,
      )
      .all() as Array<{ voterId: string; n: number }>;
    return new Map(rows.map((r) => [r.voterId, r.n]));
  }

  private getSurveyTallies(categoryId: string): SurveyTally[] {
    const rows = this.db
      .prepare(
        `SELECT sp.picked_id AS participantId,
                SUM(CASE sp.rank WHEN 1 THEN 5 WHEN 2 THEN 3 ELSE 1 END) AS points,
                SUM(CASE WHEN sp.rank = 1 THEN 1 ELSE 0 END) AS top1,
                SUM(CASE WHEN sp.rank = 2 THEN 1 ELSE 0 END) AS top2
         FROM survey_pick sp
         JOIN participant v ON v.id = sp.voter_id AND v.active = 1
         JOIN participant p ON p.id = sp.picked_id AND p.active = 1
         WHERE sp.category_id = ?
         GROUP BY sp.picked_id`,
      )
      .all(categoryId) as SurveyTally[];
    return rows;
  }

  /**
   * Toques y base de cada equipo. La base son quienes votaron por ese finalista.
   * Quien se unió sin haber votado por un empatado solo cuenta si sube el
   * promedio, para que nadie pueda entrar al equipo rival a hundirlo.
   */
  private getTiebreakTally(
    categoryId: string,
    round: number,
    tb: TiebreakState,
  ): { taps: Record<string, number>; base: Record<string, number> } {
    const voters = new Set(this.getTiebreakVoterIds(categoryId, round, tb));
    const rows = this.db
      .prepare(
        `SELECT voter_id AS voterId, team_id AS teamId, taps
         FROM tiebreak_score
         WHERE category_id = ? AND round = ? AND attempt = ?`,
      )
      .all(categoryId, round, tb.attempt) as Array<{ voterId: string; teamId: string; taps: number }>;

    const taps: Record<string, number> = {};
    const base: Record<string, number> = { ...tb.baseCounts };
    for (const row of rows) {
      if (voters.has(row.voterId)) taps[row.teamId] = (taps[row.teamId] ?? 0) + row.taps;
    }
    const joiners = rows.filter((row) => !voters.has(row.voterId)).sort((a, b) => b.taps - a.taps);
    for (const row of joiners) {
      const teamTaps = taps[row.teamId] ?? 0;
      const teamBase = base[row.teamId] ?? 0;
      if (row.taps > 0 && (teamBase === 0 || row.taps * teamBase > teamTaps)) {
        taps[row.teamId] = teamTaps + row.taps;
        base[row.teamId] = teamBase + 1;
      }
    }
    return { taps, base };
  }

  private getTiebreakVoterIds(categoryId: string, round: number, tb: TiebreakState): string[] {
    const contenders = new Set(tb.contenders);
    return this.getActiveVotes(categoryId, round)
      .filter((vote) => contenders.has(vote.choiceId))
      .map((vote) => vote.voterId);
  }

  private getRevealedTiebreakTeams(
    categoryId: string,
    round: number,
    attempt: number,
    tiebreak: TiebreakState,
  ): Array<{ finalistId: string; players: Array<{ participant: PublicParticipant; taps: number }> }> {
    const scoreRows = this.db
      .prepare(
        `SELECT voter_id AS voterId, team_id AS teamId, taps
         FROM tiebreak_score
         WHERE category_id = ? AND round = ? AND attempt = ?`,
      )
      .all(categoryId, round, attempt) as Array<{
      voterId: string;
      teamId: string;
      taps: number;
    }>;
    const tapsByVoter = new Map<string, number>();
    const playersByTeam = new Map<string, Set<string>>();
    for (const finalistId of tiebreak.contenders) {
      playersByTeam.set(finalistId, new Set());
    }
    for (const [voterId, teamId] of Object.entries(tiebreak.teams)) {
      const set = playersByTeam.get(teamId);
      if (set) set.add(voterId);
    }
    for (const row of scoreRows) {
      tapsByVoter.set(row.voterId, row.taps);
      const set = playersByTeam.get(row.teamId);
      if (set) set.add(row.voterId);
    }
    return tiebreak.contenders.map((finalistId) => {
      const memberSet = playersByTeam.get(finalistId) ?? new Set<string>();
      const players: Array<{ participant: PublicParticipant; taps: number }> = [];
      for (const voterId of memberSet) {
        const pRow = this.getParticipant(voterId);
        if (!pRow) continue;
        players.push({
          participant: this.publicParticipant(pRow),
          taps: tapsByVoter.get(voterId) ?? 0,
        });
      }
      players.sort(
        (a, b) =>
          b.taps - a.taps || a.participant.name.localeCompare(b.participant.name, 'es'),
      );
      return { finalistId, players };
    });
  }

  private getBallotOrderedFinalists(
    categoryId: string,
    round: number,
    data: StateData,
  ): ParticipantRow[] {
    const finalists = this.getActiveFinalists(categoryId);
    const ballot = data.currentBallot;
    if (!ballot || ballot.categoryId !== categoryId || ballot.round !== round) return finalists;
    const byId = new Map(finalists.map((p) => [p.id, p]));
    const ordered: ParticipantRow[] = [];
    for (const id of ballot.ids) {
      const row = byId.get(id);
      if (row) {
        ordered.push(row);
        byId.delete(id);
      }
    }
    for (const row of finalists) {
      if (byId.has(row.id)) ordered.push(row);
    }
    return ordered;
  }

  private getPendingCategories(
    state: GameStateRow = this.getState(),
  ): CategoryRow[] {
    void state;
    const categories = this.getAllCategories();
    return categories.filter(
      (c) =>
        c.enabled === 1 &&
        this.getActiveFinalists(c.id).length > 0 &&
        !this.hasActiveWinner(c.id),
    );
  }

  private getNetworkAddresses(): AdminNetworkAddress[] {
    const addresses: AdminNetworkAddress[] = [];
    const interfaces = os.networkInterfaces();
    for (const [name, entries] of Object.entries(interfaces)) {
      for (const entry of entries ?? []) {
        if (entry.family === 'IPv4' && !entry.internal) {
          addresses.push({ name, address: entry.address });
        }
      }
    }
    addresses.sort((a, b) => a.name.localeCompare(b.name) || a.address.localeCompare(b.address));
    if (addresses.length === 0) addresses.push({ name: 'localhost', address: '127.0.0.1' });
    return addresses;
  }

  /** URL del túnel Cloudflare activo (lo escribe scripts/cloudflare-tunnel.mjs). */
  private getPublicTunnelUrl(): string | undefined {
    try {
      const file = path.join(this.config.dataDir, 'tunel.json');
      if (!existsSync(file)) return undefined;
      const parsed = JSON.parse(readFileSync(file, 'utf8')) as { url?: unknown; pid?: unknown };
      if (typeof parsed.url !== 'string' || !/^https:\/\/[^\s]+$/i.test(parsed.url)) {
        return undefined;
      }
      if (typeof parsed.pid === 'number') {
        try {
          process.kill(parsed.pid, 0);
        } catch {
          return undefined;
        }
      }
      return parsed.url.replace(/\/+$/, '');
    } catch {
      return undefined;
    }
  }

  private isNewParticipant(row: ParticipantRow, state: GameStateRow, data: StateData): boolean {
    return (
      state.phase === 'ENCUESTA' &&
      typeof data.surveyStartedAt === 'number' &&
      row.joined_at > data.surveyStartedAt
    );
  }

  private photoUrl(participantId: string): string {
    return `/api/photos/${encodeURIComponent(participantId)}`;
  }

  private thumbUrl(participantId: string): string {
    return `/api/photos/${encodeURIComponent(participantId)}?size=thumb`;
  }

  private audioUrl(participantId: string): string {
    return `/api/audio/${encodeURIComponent(participantId)}`;
  }

  private introAudioUrl(participantId: string): string {
    return `/api/audio/${encodeURIComponent(participantId)}?kind=intro`;
  }

  private publicParticipant(row: ParticipantRow, isNew = false): PublicParticipant {
    return {
      id: row.id,
      name: row.name,
      photo: this.photoUrl(row.id),
      thumb: this.thumbUrl(row.id),
      joinedAt: row.joined_at,
      ...(isNew ? { isNew: true } : {}),
      ...(row.victory_audio ? { victoryAudio: this.audioUrl(row.id) } : {}),
      ...(row.intro_audio ? { introAudio: this.introAudioUrl(row.id) } : {}),
    };
  }

  private log(actor: string, action: string, detail?: unknown): void {
    this.db
      .prepare('INSERT INTO event_log (at, actor, action, detail) VALUES (?, ?, ?, ?)')
      .run(this.now(), actor, action, detail === undefined ? null : JSON.stringify(detail));
  }

  private commitState(
    nextPhase: Phase,
    nextCategoryId: string | null,
    nextRound: number,
    nextData: StateData,
    reason: string,
  ): CommitInfo {
    const prev = this.getState();
    const version = prev.version + 1;
    this.db
      .prepare(
        `UPDATE game_state
         SET phase = ?, category_id = ?, round = ?, version = ?, data = ?, updated_at = ?
         WHERE id = 1`,
      )
      .run(nextPhase, nextCategoryId, nextRound, version, JSON.stringify(nextData ?? {}), this.now());
    return {
      version,
      phase: nextPhase,
      previousPhase: prev.phase,
      phaseChanged: prev.phase !== nextPhase,
      categoryChanged:
        prev.phase !== nextPhase ||
        prev.category_id !== nextCategoryId ||
        prev.round !== nextRound,
      reason,
    };
  }

  private afterCommit(info: CommitInfo, options: AfterCommitOptions = {}): void {
    if (options.emitBefore) options.emitBefore();
    this.emit('change', info);
    const shouldBackup = options.backup ?? (info.phaseChanged || info.categoryChanged);
    if (shouldBackup && !info.wiped && this.config.backupsEnabled) {
      this.queueBackup(info.phase);
    }
  }

  private queueBackup(phase: Phase): void {
    const stamp = new Date(this.now()).toISOString().replace(/[:.]/g, '-');
    this.backupCounter += 1;
    const filename = `respaldo-${stamp}-${String(this.backupCounter).padStart(3, '0')}-${phase}.sqlite`;
    const dest = path.join(this.config.backupsDir, filename);
    this.backupChain = this.backupChain
      .then(async () => {
        mkdirSync(this.config.backupsDir, { recursive: true });
        await this.db.backup(dest);
      })
      .catch((err: unknown) => {
        if (!this.config.quiet) console.error('[backup] No se pudo crear el respaldo:', err);
      });
  }

  /** Espera a que terminen los respaldos pendientes (útil en pruebas y apagado). */
  async waitForBackups(): Promise<void> {
    await this.backupChain;
  }

  private assertExpectedVersion(expectedVersion: number): void {
    const current = this.getVersion();
    if (expectedVersion !== current) {
      throw new EngineError(
        'STALE_STATE',
        'El estado del juego cambió. Actualiza y vuelve a intentar.',
        409,
      );
    }
  }

  private assertPhase(allowed: readonly Phase[], current: Phase): void {
    if (!allowed.includes(current)) {
      throw new EngineError(
        'INVALID_PHASE',
        'Esta acción no está disponible en la fase actual.',
        409,
      );
    }
  }

  private validateAge(age: number): void {
    if (!Number.isInteger(age) || age < 1 || age > 120) {
      throw new EngineError('INVALID_AGE', 'La edad debe ser un número entero entre 1 y 120.');
    }
  }

  private validateName(name: string): string {
    const cleaned = cleanName(name);
    if (cleaned.length < 1 || cleaned.length > 32) {
      throw new EngineError('INVALID_NAME', 'El nombre debe tener entre 1 y 32 caracteres.');
    }
    return cleaned;
  }

  private assertNameAvailable(name: string, excludeId?: string): void {
    const key = nameKey(name);
    const rows = this.db
      .prepare('SELECT id, name FROM participant WHERE active = 1')
      .all() as Array<{ id: string; name: string }>;
    const conflict = rows.find((r) => r.id !== excludeId && nameKey(r.name) === key);
    if (conflict) {
      throw new EngineError(
        'NAME_TAKEN',
        'Ese nombre ya está en uso. Prueba con un apodo.',
        409,
      );
    }
  }

  private assertCategoryEditablePhase(phase: Phase): void {
    if (phase !== 'LOBBY') {
      throw new EngineError(
        'CATEGORIES_LOCKED',
        'Las categorías solo se pueden editar en el lobby, antes de empezar la encuesta.',
        409,
      );
    }
  }

  private assertParticipantRemovable(phase: Phase): void {
    if (
      phase === 'FINAL.PRESENTACION' ||
      phase === 'FINAL.VOTANDO' ||
      phase === 'FINAL.CERRADA' ||
      phase === 'FINAL.DESEMPATE' ||
      phase === 'FINAL.REVELADO' ||
      phase === 'FIN'
    ) {
      throw new EngineError(
        'PARTICIPANT_LOCKED',
        'No se puede quitar participantes durante la premiación final.',
        409,
      );
    }
  }

  private validateFinalistCount(count: number): number {
    if (!Number.isInteger(count) || count < MIN_FINALISTS_COUNT || count > MAX_FINALISTS) {
      throw new EngineError(
        'INVALID_FINALISTS_COUNT',
        `La cantidad de finalistas debe estar entre ${MIN_FINALISTS_COUNT} y ${MAX_FINALISTS}.`,
      );
    }
    return count;
  }

  private validateCategoryFields(input: {
    name: string;
    description?: string;
    voters: VoterGroup;
    nominees: NomineesRule;
    finalistsCount: number;
  }): {
    name: string;
    description: string;
    voters: VoterGroup;
    nominees: NomineesRule;
    finalistsCount: number;
  } {
    const name = cleanName(input.name);
    if (name.length < 1 || name.length > 80) {
      throw new EngineError('INVALID_NAME', 'El nombre de la categoría debe tener entre 1 y 80 caracteres.');
    }
    const description = cleanName(input.description ?? '');
    if (description.length > 300) {
      throw new EngineError(
        'INVALID_DESCRIPTION',
        'La descripción de la categoría no puede superar los 300 caracteres.',
      );
    }
    if (!['todos', 'jovenes', 'mayores'].includes(input.voters)) {
      throw new EngineError('INVALID_VOTERS', 'Grupo de votantes inválido.');
    }
    if (!['todos', 'grupo'].includes(input.nominees)) {
      throw new EngineError('INVALID_NOMINEES', 'Regla de nominados inválida.');
    }
    return {
      name,
      description,
      voters: input.voters,
      nominees: input.nominees,
      finalistsCount: this.validateFinalistCount(input.finalistsCount),
    };
  }

  private isEligibleVoter(category: CategoryRow, participant: ParticipantRow): boolean {
    return participant.no_phone !== 1 && isAgeInVoterGroup(participant.age, category.voters);
  }

  private isEligibleNominee(category: CategoryRow, participant: ParticipantRow): boolean {
    if (category.nominees === 'grupo' && category.voters !== 'todos') {
      return isAgeInVoterGroup(participant.age, category.voters);
    }
    return true;
  }

  private computeClosedOutcome():
    | { outcome: 'empty' | 'tie' | 'unique'; topIds: string[]; counts: Array<{ participantId: string; votes: number }>; totalVotes: number }
    | undefined {
    const state = this.getState();
    if (state.phase !== 'FINAL.CERRADA' || !state.category_id) return undefined;
    const data = parseData(state.data);
    const finalists = this.getBallotOrderedFinalists(state.category_id, state.round, data);
    const finalistIds = finalists.map((f) => f.id);
    const votes = this.getActiveVotes(state.category_id, state.round);
    return computeVoteOutcome(finalistIds, votes, finalistIds);
  }

  /* ------------------------------------------------------------------ */
  /* Autenticación de administrador                                      */
  /* ------------------------------------------------------------------ */

  loginAdmin(pin: string, ip: string): AdminLoginResponse {
    const key = ip || 'desconocida';
    const now = this.now();
    const attempt = this.adminAttempts.get(key);
    if (attempt && attempt.lockedUntil > now) {
      const seconds = Math.ceil((attempt.lockedUntil - now) / 1000);
      throw new EngineError(
        'TOO_MANY_ATTEMPTS',
        `Demasiados intentos fallidos. Espera ${seconds} s antes de volver a intentar.`,
        429,
      );
    }

    const expected = Buffer.from(this.config.adminPinHash, 'hex');
    const provided = Buffer.from(hashPin(String(pin)), 'hex');
    const valid = expected.length === provided.length && timingSafeEqual(expected, provided);

    if (!valid) {
      const fails = (attempt?.fails ?? 0) + 1;
      const lockedUntil =
        fails >= ADMIN_MAX_FAILURES_BEFORE_LOCK
          ? now + Math.min(ADMIN_LOCK_BASE_MS * 2 ** (fails - ADMIN_MAX_FAILURES_BEFORE_LOCK), ADMIN_LOCK_MAX_MS)
          : 0;
      this.adminAttempts.set(key, { fails, lockedUntil });
      throw new EngineError('INVALID_PIN', 'PIN incorrecto.', 401);
    }

    this.adminAttempts.delete(key);
    this.db.prepare('DELETE FROM admin_session WHERE expires_at <= ?').run(now);
    const token = randomBytes(32).toString('hex');
    const expiresAt = now + ADMIN_SESSION_MS;
    this.db
      .prepare('INSERT INTO admin_session (token_hash, created_at, expires_at) VALUES (?, ?, ?)')
      .run(hashToken(token), now, expiresAt);
    return { token, expiresAt };
  }

  isAdminToken(token: string | null | undefined): boolean {
    if (!token) return false;
    const row = this.db
      .prepare('SELECT expires_at AS expiresAt FROM admin_session WHERE token_hash = ?')
      .get(hashToken(token)) as { expiresAt: number } | undefined;
    return Boolean(row && row.expiresAt > this.now());
  }

  logoutAdmin(token: string | null | undefined): void {
    if (!token) return;
    this.db.prepare('DELETE FROM admin_session WHERE token_hash = ?').run(hashToken(token));
  }

  /* ------------------------------------------------------------------ */
  /* Participantes                                                        */
  /* ------------------------------------------------------------------ */

  registerParticipant(input: {
    name: string;
    age: number;
    photo: Buffer;
    thumb: Buffer;
    audio?: { buffer: Buffer; mimeType?: string; filename?: string } | null;
    introAudio?: { buffer: Buffer; mimeType?: string; filename?: string } | null;
    /** La agrega el administrador: no tiene celular ni sesión. */
    noPhone?: boolean;
  }): RegisterResponse {
    if (!input.photo || input.photo.length < 3 || !input.thumb || input.thumb.length < 3) {
      throw new EngineError('PHOTO_REQUIRED', 'La foto es obligatoria.');
    }
    if (input.photo.length > 5 * 1024 * 1024 || input.thumb.length > 1024 * 1024) {
      throw new EngineError('PHOTO_TOO_LARGE', 'La foto es demasiado grande.');
    }
    const isJpeg = (buf: Buffer) => buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
    if (!isJpeg(input.photo) || !isJpeg(input.thumb)) {
      throw new EngineError('INVALID_PHOTO', 'La foto debe ser una imagen JPEG válida.');
    }

    const resolveAudioExt = (
      item: { buffer: Buffer; mimeType?: string; filename?: string } | null | undefined,
    ): string | null => {
      const buf = item?.buffer;
      if (!buf || buf.length === 0) return null;
      if (buf.length > 4 * 1024 * 1024) {
        throw new EngineError('AUDIO_TOO_LARGE', 'La nota de voz es demasiado grande (máximo 4 MB).');
      }
      const mime = (item?.mimeType ?? '').toLowerCase();
      const origExt = path.extname(item?.filename ?? '').toLowerCase();
      if (mime.includes('webm') || origExt === '.webm') return '.webm';
      if (mime.includes('ogg') || origExt === '.ogg' || origExt === '.opus') return '.ogg';
      if (mime.includes('m4a') || origExt === '.m4a') return '.m4a';
      if (mime.includes('mp4') || origExt === '.mp4') return '.mp4';
      if (mime.includes('mpeg') || mime.includes('mp3') || origExt === '.mp3') return '.mp3';
      if (mime.includes('wav') || origExt === '.wav') return '.wav';
      if (mime.includes('aac') || origExt === '.aac') return '.aac';
      throw new EngineError('INVALID_AUDIO', 'Formato de audio no compatible. Usa MP3, M4A, WAV, OGG o WebM.');
    };

    const audioBuf = input.audio?.buffer;
    const audioExt = resolveAudioExt(input.audio);
    const introBuf = input.introAudio?.buffer;
    const introExt = resolveAudioExt(input.introAudio);

    const name = this.validateName(input.name);
    this.validateAge(input.age);
    this.assertNameAvailable(name);

    const state = this.getState();
    const activeCount = (
      this.db.prepare('SELECT COUNT(*) AS n FROM participant WHERE active = 1').get() as { n: number }
    ).n;
    if (activeCount >= MAX_ACTIVE_PARTICIPANTS) {
      throw new EngineError('TOO_MANY_PARTICIPANTS', 'Se alcanzó el máximo de participantes activos.', 409);
    }

    const id = randomUUID();
    const token = randomBytes(32).toString('hex');
    const noPhone = input.noPhone === true;
    const tokenHash = noPhone ? null : hashToken(token);
    const photoFile = `${id}.jpg`;
    const thumbFile = `${id}_t.jpg`;
    const audioFile = audioExt && audioBuf ? `${id}_chant${audioExt}` : null;
    const introFile = introExt && introBuf ? `${id}_intro${introExt}` : null;
    mkdirSync(this.config.photosDir, { recursive: true });
    const photoPath = path.join(this.config.photosDir, photoFile);
    const thumbPath = path.join(this.config.photosDir, thumbFile);
    const audioPath = audioFile ? path.join(this.config.photosDir, audioFile) : null;
    const introPath = introFile ? path.join(this.config.photosDir, introFile) : null;
    writeFileSync(photoPath, input.photo);
    writeFileSync(thumbPath, input.thumb);
    if (audioPath && audioBuf) {
      writeFileSync(audioPath, audioBuf);
    }
    if (introPath && introBuf) {
      writeFileSync(introPath, introBuf);
    }

    try {
      const info = this.transact(() => {
        const now = this.now();
        this.db
          .prepare(
            `INSERT INTO participant (id, token_hash, name, age, photo, thumb, victory_audio, intro_audio, joined_at, active, is_bot, no_phone)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 0, ?)`,
          )
          .run(id, tokenHash, name, input.age, photoFile, thumbFile, audioFile, introFile, now, noPhone ? 1 : 0);
        this.log(noPhone ? 'admin' : `participant:${id}`, noPhone ? 'participant:add_no_phone' : 'participant:register', {
          name,
          phase: state.phase,
          hasAudio: Boolean(audioFile),
          hasIntroAudio: Boolean(introFile),
        });
        return this.commitState(state.phase, state.category_id, state.round, parseData(state.data), 'participant:register');
      });
      this.afterCommit(info);
    } catch (err) {
      try {
        if (existsSync(photoPath)) unlinkSync(photoPath);
        if (existsSync(thumbPath)) unlinkSync(thumbPath);
        if (audioPath && existsSync(audioPath)) unlinkSync(audioPath);
        if (introPath && existsSync(introPath)) unlinkSync(introPath);
      } catch {
        /* limpieza best-effort */
      }
      throw err;
    }

    return { participantId: id, token: noPhone ? '' : token };
  }

  authenticateParticipantToken(token: string | null | undefined): ParticipantRow | undefined {
    if (!token) return undefined;
    const row = this.db
      .prepare(
        `SELECT id, token_hash, name, age, photo, thumb, victory_audio, intro_audio, joined_at, active, is_bot, no_phone
         FROM participant WHERE token_hash = ? AND active = 1`,
      )
      .get(hashToken(token)) as ParticipantRow | undefined;
    return row;
  }

  private generateBotSvg(name: string, index: number): Buffer {
    const palettes = [
      ['#7c2d12', '#f59e0b'],
      ['#4c1d95', '#c084fc'],
      ['#0f766e', '#5eead4'],
      ['#9f1239', '#fb7185'],
      ['#1e3a8a', '#93c5fd'],
      ['#854d0e', '#fde047'],
      ['#581c87', '#f0abfc'],
      ['#064e3b', '#6ee7b7'],
    ];
    const [from, to] = palettes[index % palettes.length];
    const initials = name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase() ?? '')
      .join('');
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512">
  <defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${from}"/><stop offset="1" stop-color="${to}"/></linearGradient></defs>
  <rect width="512" height="512" rx="64" fill="url(#g)"/>
  <circle cx="256" cy="190" r="80" fill="rgba(255,255,255,0.22)"/>
  <path d="M92 512c0-108 74-176 164-176s164 68 164 176z" fill="rgba(255,255,255,0.22)"/>
  <text x="256" y="290" text-anchor="middle" font-family="Arial, sans-serif" font-size="150" font-weight="700" fill="#fff">${initials || 'B'}</text>
</svg>`;
    return Buffer.from(svg, 'utf8');
  }

  createBots(count: number): { created: number; version: number } {
    if (!this.config.testMode) {
      throw new EngineError('TEST_MODE_REQUIRED', 'Los bots solo están disponibles en modo de prueba.', 403);
    }
    if (!Number.isInteger(count) || count < 1 || count > 20) {
      throw new EngineError('INVALID_COUNT', 'La cantidad de bots debe estar entre 1 y 20.');
    }
    const state = this.getState();
    const existingNames = new Set(
      (this.db.prepare('SELECT name FROM participant').all() as Array<{ name: string }>).map((r) =>
        nameKey(r.name),
      ),
    );
    const ages = [22, 34, 19, 41, 27, 38, 23, 45, 20, 31, 18, 52, 29, 26, 35, 24, 40, 21, 33, 48];
    const botIndices: number[] = [];
    const created: Array<{ id: string; name: string; age: number; file: string }> = [];
    mkdirSync(this.config.photosDir, { recursive: true });
    let n = 1;
    while (created.length < count) {
      const name = `Invitado ${n}`;
      n += 1;
      if (existingNames.has(nameKey(name))) continue;
      const id = randomUUID();
      const age = ages[(botIndices.length + 7) % ages.length];
      const file = `${id}.svg`;
      const buffer = this.generateBotSvg(name, botIndices.length);
      writeFileSync(path.join(this.config.photosDir, file), buffer);
      botIndices.push(created.length);
      created.push({ id, name, age, file });
    }

    try {
      const info = this.transact(() => {
        const now = this.now();
        const insert = this.db.prepare(
          `INSERT INTO participant (id, token_hash, name, age, photo, thumb, joined_at, active, is_bot)
           VALUES (?, NULL, ?, ?, ?, ?, ?, 1, 1)`,
        );
        for (const bot of created) {
          insert.run(bot.id, bot.name, bot.age, bot.file, bot.file, now);
        }
        this.log('admin', 'test:create_bots', { count: created.length });
        return this.commitState(state.phase, state.category_id, state.round, parseData(state.data), 'test:create_bots');
      });
      this.afterCommit(info);
      return { created: created.length, version: info.version };
    } catch (err) {
      for (const bot of created) {
        try {
          const p = path.join(this.config.photosDir, bot.file);
          if (existsSync(p)) unlinkSync(p);
        } catch {
          /* ignore */
        }
      }
      throw err;
    }
  }

  deleteBots(): { deleted: number; version: number } {
    if (!this.config.testMode) {
      throw new EngineError('TEST_MODE_REQUIRED', 'Los bots solo están disponibles en modo de prueba.', 403);
    }
    const state = this.getState();
    if (state.phase !== 'LOBBY') {
      throw new EngineError('INVALID_PHASE', 'Solo puedes borrar bots en el lobby.', 409);
    }
    const bots = this.db
      .prepare('SELECT id, photo, thumb FROM participant WHERE is_bot = 1')
      .all() as Array<{ id: string; photo: string; thumb: string }>;
    if (bots.length === 0) {
      throw new EngineError('NO_BOTS', 'No hay bots para borrar.', 409);
    }
    const files = new Set<string>();
    for (const bot of bots) {
      files.add(bot.photo);
      files.add(bot.thumb);
    }
    const info = this.transact(() => {
      this.db.prepare('DELETE FROM participant WHERE is_bot = 1').run();
      this.log('admin', 'test:delete_bots', { count: bots.length });
      return this.commitState(state.phase, state.category_id, state.round, parseData(state.data), 'test:delete_bots');
    });
    for (const file of files) {
      try {
        const p = path.join(this.config.photosDir, file);
        if (existsSync(p)) unlinkSync(p);
      } catch {
        /* ignore */
      }
    }
    this.afterCommit(info);
    return { deleted: bots.length, version: info.version };
  }

  getAllBotIds(): string[] {
    return (
      this.db
        .prepare('SELECT id FROM participant WHERE active = 1 AND is_bot = 1 ORDER BY joined_at ASC')
        .all() as Array<{ id: string }>
    ).map((r) => r.id);
  }

  renameParticipant(participantId: string, rawName: string): { version: number } {
    const name = this.validateName(rawName);
    const target = this.getParticipant(participantId);
    if (!target) throw new EngineError('NOT_FOUND', 'Participante no encontrado.', 404);
    this.assertNameAvailable(name, participantId);
    const state = this.getState();
    const info = this.transact(() => {
      this.db.prepare('UPDATE participant SET name = ? WHERE id = ?').run(name, participantId);
      this.log('admin', 'participant:rename', { participantId, from: target.name, to: name });
      return this.commitState(state.phase, state.category_id, state.round, parseData(state.data), 'participant:rename');
    });
    this.afterCommit(info);
    return { version: info.version };
  }

  updateParticipantAge(participantId: string, age: number): { version: number } {
    this.validateAge(age);
    const target = this.getParticipant(participantId);
    if (!target) throw new EngineError('NOT_FOUND', 'Participante no encontrado.', 404);
    const state = this.getState();
    const info = this.transact(() => {
      this.db.prepare('UPDATE participant SET age = ? WHERE id = ?').run(age, participantId);
      this.log('admin', 'participant:update_age', { participantId, from: target.age, to: age });
      return this.commitState(state.phase, state.category_id, state.round, parseData(state.data), 'participant:update_age');
    });
    this.afterCommit(info);
    return { version: info.version };
  }

  removeParticipant(participantId: string): { version: number } {
    const target = this.getParticipant(participantId);
    if (!target) throw new EngineError('NOT_FOUND', 'Participante no encontrado.', 404);
    if (target.active === 0) throw new EngineError('ALREADY_INACTIVE', 'El participante ya está fuera.', 409);
    const state = this.getState();
    this.assertParticipantRemovable(state.phase);
    const info = this.transact(() => {
      this.db.prepare('UPDATE participant SET active = 0 WHERE id = ?').run(participantId);
      this.db.prepare('DELETE FROM recovery_request WHERE participant_id = ?').run(participantId);
      this.log('admin', 'participant:remove', { participantId, name: target.name });
      return this.commitState(state.phase, state.category_id, state.round, parseData(state.data), 'participant:remove');
    });
    this.afterCommit(info, {
      emitBefore: () => {
        this.emit('kicked', { participantIds: [participantId], reason: 'removed' });
      },
    });
    return { version: info.version };
  }

  restoreParticipant(participantId: string): { version: number } {
    const target = this.getParticipant(participantId);
    if (!target) throw new EngineError('NOT_FOUND', 'Participante no encontrado.', 404);
    if (target.active === 1) throw new EngineError('ALREADY_ACTIVE', 'El participante ya está activo.', 409);
    this.assertNameAvailable(target.name, participantId);
    const state = this.getState();
    const info = this.transact(() => {
      this.db.prepare('UPDATE participant SET active = 1 WHERE id = ?').run(participantId);
      this.log('admin', 'participant:restore', { participantId, name: target.name });
      return this.commitState(state.phase, state.category_id, state.round, parseData(state.data), 'participant:restore');
    });
    this.afterCommit(info);
    return { version: info.version };
  }

  /* ------------------------------------------------------------------ */
  /* Recuperación de sesión                                               */
  /* ------------------------------------------------------------------ */

  requestRecovery(rawName: string): { participantId: string } {
    const name = cleanName(rawName);
    if (!name) throw new EngineError('INVALID_NAME', 'Escribe tu nombre.', 400);
    const active = this.getActiveParticipants();
    const target = active.find((p) => nameKey(p.name) === nameKey(name));
    if (!target) {
      throw new EngineError('NOT_FOUND', 'No encontramos a nadie con ese nombre.', 404);
    }
    const pending = this.db
      .prepare('SELECT participant_id FROM recovery_request WHERE participant_id = ?')
      .get(target.id);
    if (pending) {
      return { participantId: target.id };
    }
    const state = this.getState();
    const info = this.transact(() => {
      this.db
        .prepare('INSERT INTO recovery_request (participant_id, created_at) VALUES (?, ?)')
        .run(target.id, this.now());
      this.log(`participant:${target.id}`, 'recovery:request', { name: target.name });
      return this.commitState(state.phase, state.category_id, state.round, parseData(state.data), 'recovery:request');
    });
    this.afterCommit(info);
    return { participantId: target.id };
  }

  approveRecovery(participantId: string): { token: string; version: number } {
    const request = this.db
      .prepare('SELECT participant_id FROM recovery_request WHERE participant_id = ?')
      .get(participantId);
    if (!request) throw new EngineError('NOT_FOUND', 'Solicitud de recuperación no encontrada.', 404);
    const target = this.getActiveParticipant(participantId);
    if (!target) throw new EngineError('NOT_FOUND', 'El participante ya no está activo.', 404);
    const state = this.getState();
    const token = randomBytes(32).toString('hex');
    const info = this.transact(() => {
      this.db
        // Quien no tenía celular y ahora entra desde uno pasa a votar como todos.
        .prepare('UPDATE participant SET token_hash = ?, no_phone = 0 WHERE id = ?')
        .run(hashToken(token), participantId);
      this.db.prepare('DELETE FROM recovery_request WHERE participant_id = ?').run(participantId);
      this.log('admin', 'recovery:approve', { participantId, name: target.name });
      return this.commitState(state.phase, state.category_id, state.round, parseData(state.data), 'recovery:approve');
    });
    this.afterCommit(info, {
      emitBefore: () => {
        this.emit('kicked', { participantIds: [participantId], reason: 'recovery' });
        this.emit('recovered', { participantId, token });
      },
    });
    return { token, version: info.version };
  }

  dismissRecovery(participantId: string): { version: number } {
    const request = this.db
      .prepare('SELECT participant_id FROM recovery_request WHERE participant_id = ?')
      .get(participantId);
    if (!request) throw new EngineError('NOT_FOUND', 'Solicitud de recuperación no encontrada.', 404);
    const state = this.getState();
    const info = this.transact(() => {
      this.db.prepare('DELETE FROM recovery_request WHERE participant_id = ?').run(participantId);
      this.log('admin', 'recovery:dismiss', { participantId });
      return this.commitState(state.phase, state.category_id, state.round, parseData(state.data), 'recovery:dismiss');
    });
    this.afterCommit(info);
    return { version: info.version };
  }

  /* ------------------------------------------------------------------ */
  /* Acciones de participantes                                            */
  /* ------------------------------------------------------------------ */

  submitSurvey(
    voterId: string,
    input: { categoryId: string; picks: [string, string, string] },
  ): { version: number } {
    const state = this.getState();
    if (state.phase !== 'ENCUESTA') {
      throw new EngineError('INVALID_PHASE', 'La encuesta no está abierta.', 409);
    }
    const voter = this.getActiveParticipant(voterId);
    if (!voter) throw new EngineError('NOT_REGISTERED', 'Tu sesión no es válida.', 401);
    const category = this.getCategory(input.categoryId);
    if (!category || category.enabled !== 1) {
      throw new EngineError('NOT_FOUND', 'Categoría no encontrada.', 404);
    }
    const picks = input.picks;
    if (!Array.isArray(picks) || picks.length !== 3) {
      throw new EngineError('INVALID_PICKS', 'Debes elegir exactamente 3 personas.');
    }
    if (new Set(picks).size !== 3) {
      throw new EngineError('INVALID_PICKS', 'Las tres personas deben ser distintas.');
    }
    if (picks.includes(voterId)) {
      throw new EngineError('INVALID_PICKS', 'En la encuesta no puedes elegirte a ti.');
    }
    for (const pickedId of picks) {
      const picked = this.getActiveParticipant(pickedId);
      if (!picked) throw new EngineError('INVALID_PICKS', 'Uno de los nominados ya no está disponible.');
      if (!this.isEligibleNominee(category, picked)) {
        throw new EngineError(
          'INVALID_PICKS',
          'En esta categoría solo pueden ser nominadas personas del grupo correspondiente.',
        );
      }
    }

    const existing = this.getSurveyPicksForVoter(voterId)[category.id];
    if (
      existing &&
      existing[0] === picks[0] &&
      existing[1] === picks[1] &&
      existing[2] === picks[2]
    ) {
      return { version: state.version };
    }

    const info = this.transact(() => {
      const now = this.now();
      this.db
        .prepare('DELETE FROM survey_pick WHERE voter_id = ? AND category_id = ?')
        .run(voterId, category.id);
      const insert = this.db.prepare(
        `INSERT INTO survey_pick (voter_id, category_id, rank, picked_id, updated_at)
         VALUES (?, ?, ?, ?, ?)`,
      );
      picks.forEach((pickedId, index) => insert.run(voterId, category.id, index + 1, pickedId, now));
      this.log(`participant:${voterId}`, 'survey:submit', { categoryId: category.id, picks });
      return this.commitState(state.phase, state.category_id, state.round, parseData(state.data), 'survey:submit');
    });
    this.afterCommit(info, { backup: false });
    return { version: info.version };
  }

  castVote(
    voterId: string,
    input: { categoryId: string; round: number; choiceId: string },
  ): { version: number; already?: boolean } {
    const state = this.getState();
    if (state.phase !== 'FINAL.VOTANDO') {
      throw new EngineError('INVALID_PHASE', 'La votación no está abierta.', 409);
    }
    const voter = this.getActiveParticipant(voterId);
    if (!voter) throw new EngineError('NOT_REGISTERED', 'Tu sesión no es válida.', 401);
    if (state.category_id !== input.categoryId || state.round !== input.round) {
      throw new EngineError('STALE_STATE', 'La votación cambió. Actualiza tu pantalla.', 409);
    }
    const category = this.getCategory(input.categoryId);
    if (!category) throw new EngineError('NOT_FOUND', 'Categoría no encontrada.', 404);
    const data = parseData(state.data);
    const finalists = this.getBallotOrderedFinalists(state.category_id, state.round, data);
    if (!finalists.some((f) => f.id === input.choiceId)) {
      throw new EngineError('INVALID_CHOICE', 'Ese finalista no está en la boleta.', 400);
    }
    const existing = this.getActiveVote(voterId, state.category_id, state.round);
    if (existing) {
      if (existing.choiceId === input.choiceId) {
        return { version: state.version, already: true };
      }
      throw new EngineError('VOTE_LOCKED', 'Tu voto ya fue registrado y no se puede cambiar.', 409);
    }
    if (!this.isEligibleVoter(category, voter)) {
      throw new EngineError('NOT_ELIGIBLE', 'Esta vez te toca esperar.', 403);
    }

    const info = this.transact(() => {
      this.db
        .prepare(
          `INSERT INTO vote (category_id, round, voter_id, choice_id, created_at, archived)
           VALUES (?, ?, ?, ?, ?, 0)`,
        )
        .run(state.category_id, state.round, voterId, input.choiceId, this.now());
      this.log(`participant:${voterId}`, 'vote:cast', {
        categoryId: state.category_id,
        round: state.round,
      });
      return this.commitState(state.phase, state.category_id, state.round, data, 'vote:cast');
    });
    this.afterCommit(info, { backup: false });
    return { version: info.version };
  }

  joinTiebreakTeam(
    participantId: string,
    input: { categoryId: string; round: number; attempt: number; finalistId: string },
  ): { version: number; teamId: string } {
    const participant = this.getActiveParticipant(participantId);
    if (!participant) {
      throw new EngineError('NOT_REGISTERED', 'Primero completa tu registro.', 403);
    }
    const state = this.getState();
    if (state.phase !== 'FINAL.DESEMPATE' || !state.category_id) {
      throw new EngineError('INVALID_PHASE', 'No hay desempate en curso.', 409);
    }
    const data = parseData(state.data);
    const tb = data.tiebreak;
    if (!tb) throw new EngineError('INVALID_PHASE', 'No hay desempate en curso.', 409);
    if (
      input.categoryId !== state.category_id ||
      input.round !== state.round ||
      input.attempt !== tb.attempt
    ) {
      throw new EngineError('STALE_TIEBREAK', 'Este desempate ya cambió.', 409);
    }
    if (tb.status !== 'ready' && tb.status !== 'countdown' && tb.status !== 'active') {
      throw new EngineError('TAPS_CLOSED', 'El desempate ya terminó.', 409);
    }
    if (!tb.contenders.includes(input.finalistId)) {
      throw new EngineError('INVALID_TEAM', 'Ese finalista no está en el desempate.', 400);
    }
    const category = this.getCategory(state.category_id);
    if (!category || !this.isEligibleVoter(category, participant)) {
      throw new EngineError('NOT_ELIGIBLE', 'Esta vez te toca mirar.', 403);
    }
    const existing = tb.teams[participantId];
    if (existing) {
      if (existing === input.finalistId) {
        return { version: state.version, teamId: existing };
      }
      throw new EngineError('ALREADY_IN_TEAM', 'Ya formas parte del equipo seleccionado.', 409);
    }

    const teams: Record<string, string> = { ...tb.teams, [participantId]: input.finalistId };
    data.tiebreak = { ...tb, teams };

    const info = this.transact(() => {
      this.log(`participant:${participantId}`, 'tiebreak:join_team', {
        categoryId: state.category_id,
        attempt: tb.attempt,
        finalistId: input.finalistId,
      });
      return this.commitState(
        'FINAL.DESEMPATE',
        state.category_id,
        state.round,
        data,
        'tiebreak:join_team',
      );
    });
    this.afterCommit(info, { backup: false });
    if (tb.status === 'active') {
      this.scheduleProgress();
    }
    return { version: info.version, teamId: input.finalistId };
  }

  recordTaps(
    voterId: string,
    input: { categoryId: string; round: number; attempt: number; count: number },
  ): { accepted: number; serverTime: number } {
    const now = this.now();
    const state = this.getState();
    if (state.phase !== 'FINAL.DESEMPATE' || !state.category_id) {
      throw new EngineError('INVALID_PHASE', 'No hay desempate en curso.', 409);
    }
    const data = parseData(state.data);
    const tb = data.tiebreak;
    if (!tb) throw new EngineError('INVALID_PHASE', 'No hay desempate en curso.', 409);
    if (
      input.categoryId !== state.category_id ||
      input.round !== state.round ||
      input.attempt !== tb.attempt
    ) {
      throw new EngineError('STALE_TIEBREAK', 'Este desempate ya terminó o cambió.', 409);
    }
    if (tb.status === 'ready') {
      throw new EngineError('INVALID_PHASE', 'La batalla todavía no fue lanzada.', 409);
    }
    if (tb.status !== 'countdown' && tb.status !== 'active') {
      throw new EngineError('TAPS_CLOSED', 'La ventana de toques ya está cerrada.', 409);
    }
    if (!Number.isInteger(input.count) || input.count < 1 || input.count > MAX_TAP_BATCH_COUNT) {
      throw new EngineError('INVALID_TAPS', 'Lote de toques inválido.', 400);
    }
    const teamId = tb.teams[voterId];
    if (!teamId) {
      throw new EngineError('NOT_TEAM_MEMBER', 'No estás en ningún equipo de este desempate.', 403);
    }
    const startAt = tb.startAt;
    const endAt = tb.endAt;
    if (typeof startAt !== 'number' || typeof endAt !== 'number') {
      throw new EngineError('INVALID_PHASE', 'La batalla todavía no fue lanzada.', 409);
    }
    if (now < startAt) {
      return { accepted: 0, serverTime: now };
    }
    if (now >= endAt) {
      throw new EngineError('TAPS_CLOSED', 'La ventana de toques ya está cerrada.', 409);
    }

    const bucketKey = `${state.category_id}:${state.round}:${tb.attempt}:${voterId}`;
    let bucket = this.tapBuckets.get(bucketKey);
    if (!bucket) {
      bucket = { tokens: MAX_TAPS_PER_SECOND, last: now };
      this.tapBuckets.set(bucketKey, bucket);
    } else {
      const elapsed = Math.max(0, now - bucket.last);
      bucket.tokens = Math.min(
        MAX_TAPS_PER_SECOND,
        bucket.tokens + (elapsed / 1000) * MAX_TAPS_PER_SECOND,
      );
      bucket.last = now;
    }

    const accepted = Math.min(input.count, Math.floor(bucket.tokens));
    if (accepted <= 0) {
      return { accepted: 0, serverTime: now };
    }
    bucket.tokens -= accepted;

    this.db
      .prepare(
        `INSERT INTO tiebreak_score (category_id, round, attempt, voter_id, team_id, taps)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(category_id, round, attempt, voter_id)
         DO UPDATE SET taps = taps + excluded.taps`,
      )
      .run(state.category_id, state.round, tb.attempt, voterId, teamId, accepted);

    this.scheduleProgress();
    return { accepted, serverTime: now };
  }

  private scheduleProgress(): void {
    if (this.disposed || this.timers.progress) return;
    this.timers.progress = setTimeout(() => {
      this.timers.progress = undefined;
      const progress = this.getTiebreakProgress();
      if (progress) this.emit('progress', progress);
    }, 80);
  }

  getTiebreakProgress(): TiebreakProgress | null {
    const state = this.getState();
    if (state.phase !== 'FINAL.DESEMPATE' || !state.category_id) return null;
    const data = parseData(state.data);
    const tb = data.tiebreak;
    if (!tb) return null;
    let status = tb.status;
    const now = this.now();
    if (status === 'countdown' && typeof tb.startAt === 'number' && now >= tb.startAt) {
      if (typeof tb.endAt === 'number' && now >= tb.endAt) status = 'finished';
      else status = 'active';
    }
    let result: TiebreakResult | undefined = tb.result;
    if (!result || status === 'active' || status === 'countdown') {
      const tally = this.getTiebreakTally(state.category_id, state.round, tb);
      result = computeTiebreakResult(tb.contenders, tally.base, tally.taps);
    }
    return {
      categoryId: state.category_id,
      round: state.round,
      attempt: tb.attempt,
      status,
      ...(result && (status === 'finished' || status === 'resolved' || status === 'roulette' || status === 'active')
        ? { result }
        : {}),
      serverTime: now,
    };
  }

  /* ------------------------------------------------------------------ */
  /* Temporizadores del desempate                                         */
  /* ------------------------------------------------------------------ */

  private clearAllTiebreakTimers(): void {
    if (this.timers.start) clearTimeout(this.timers.start);
    if (this.timers.finish) clearTimeout(this.timers.finish);
    if (this.timers.roulette) clearTimeout(this.timers.roulette);
    this.timers.start = undefined;
    this.timers.finish = undefined;
    this.timers.roulette = undefined;
  }

  private scheduleTiebreakTimers(tb: TiebreakState): void {
    this.clearAllTiebreakTimers();
    if (this.disposed) return;
    const now = this.now();
    if (tb.status === 'roulette' && typeof tb.rouletteEndsAt === 'number') {
      this.timers.roulette = setTimeout(() => {
        this.timers.roulette = undefined;
        this.resolveRouletteNow();
      }, Math.max(0, tb.rouletteEndsAt - now) + 5);
      return;
    }
    if ((tb.status === 'countdown' || tb.status === 'active') && typeof tb.startAt === 'number' && typeof tb.endAt === 'number') {
      if (tb.status === 'countdown' && tb.startAt > now) {
        this.timers.start = setTimeout(() => {
          this.timers.start = undefined;
          this.activateTiebreakNow();
        }, tb.startAt - now);
      }
      this.timers.finish = setTimeout(() => {
        this.timers.finish = undefined;
        this.finishTiebreakNow();
      }, Math.max(0, tb.endAt - now) + 10);
    }
  }

  private syncTiebreakOnStart(): void {
    const state = this.getState();
    if (state.phase !== 'FINAL.DESEMPATE') return;
    const data = parseData(state.data);
    const tb = data.tiebreak;
    if (!tb) return;
    const now = this.now();
    if (tb.status === 'ready' || tb.status === 'finished' || tb.status === 'resolved') return;
    if (tb.status === 'roulette') {
      if (typeof tb.rouletteEndsAt === 'number' && now >= tb.rouletteEndsAt) {
        this.resolveRouletteNow();
      } else {
        this.scheduleTiebreakTimers(tb);
      }
      return;
    }
    if (tb.status === 'countdown' || tb.status === 'active') {
      if (typeof tb.endAt === 'number' && now >= tb.endAt) {
        this.finishTiebreakNow();
      } else if (tb.status === 'countdown' && typeof tb.startAt === 'number' && now >= tb.startAt) {
        this.activateTiebreakNow();
        const latest = parseData(this.getState().data).tiebreak;
        if (latest) this.scheduleTiebreakTimers(latest);
      } else {
        this.scheduleTiebreakTimers(tb);
      }
    }
  }

  private activateTiebreakNow(): void {
    if (this.disposed) return;
    const state = this.getState();
    if (state.phase !== 'FINAL.DESEMPATE' || !state.category_id) return;
    const data = parseData(state.data);
    const tb = data.tiebreak;
    if (!tb || tb.status !== 'countdown') return;
    const now = this.now();
    if (typeof tb.startAt !== 'number' || now < tb.startAt) return;
    if (typeof tb.endAt === 'number' && now >= tb.endAt) {
      this.finishTiebreakNow();
      return;
    }
    tb.status = 'active';
    data.tiebreak = tb;
    const info = this.transact(() =>
      this.commitState(state.phase, state.category_id, state.round, data, 'tiebreak:start'),
    );
    this.afterCommit(info, { backup: false });
  }

  private finishTiebreakNow(): void {
    if (this.disposed) return;
    const state = this.getState();
    if (state.phase !== 'FINAL.DESEMPATE' || !state.category_id) return;
    const data = parseData(state.data);
    const tb = data.tiebreak;
    if (!tb || (tb.status !== 'countdown' && tb.status !== 'active')) return;
    if (typeof tb.endAt === 'number') {
      const now = this.now();
      if (now < tb.endAt) {
        this.scheduleTiebreakTimers(tb);
        return;
      }
    }
    const tally = this.getTiebreakTally(state.category_id, state.round, tb);
    const result = computeTiebreakResult(tb.contenders, tally.base, tally.taps);
    tb.status = 'finished';
    tb.result = result;
    delete tb.rouletteEndsAt;
    data.tiebreak = tb;
    if (this.timers.progress) {
      clearTimeout(this.timers.progress);
      this.timers.progress = undefined;
    }
    const info = this.transact(() =>
      this.commitState(state.phase, state.category_id, state.round, data, 'tiebreak:finish'),
    );
    this.afterCommit(info, { backup: false });
  }

  private resolveRouletteNow(): void {
    if (this.disposed) return;
    const state = this.getState();
    if (state.phase !== 'FINAL.DESEMPATE' || !state.category_id) return;
    const data = parseData(state.data);
    const tb = data.tiebreak;
    if (!tb || tb.status !== 'roulette') return;
    if (typeof tb.rouletteEndsAt === 'number') {
      const now = this.now();
      if (now < tb.rouletteEndsAt) {
        this.scheduleTiebreakTimers(tb);
        return;
      }
    }
    const winner = pickRandom(tb.contenders, this.rng);
    tb.status = 'resolved';
    tb.resolvedBy = 'lot';
    tb.winnerIds = [winner];
    tb.rouletteWinnerId = winner;
    delete tb.rouletteEndsAt;
    data.tiebreak = tb;
    const info = this.transact(() =>
      this.commitState(state.phase, state.category_id, state.round, data, 'tiebreak:roulette-result'),
    );
    this.afterCommit(info, { backup: false });
  }

  /* ------------------------------------------------------------------ */
  /* Comandos del administrador                                           */
  /* ------------------------------------------------------------------ */

  executeAdminCommand(cmd: AdminCommand): { version: number } {
    this.assertExpectedVersion(cmd.expectedVersion);
    switch (cmd.type) {
      case 'phase:start_survey':
        return this.cmdStartSurvey();
      case 'phase:close_survey':
        return this.cmdCloseSurvey();
      case 'phase:start_awards':
        return this.cmdStartAwards();
      case 'final:reveal_next_finalist':
        return this.cmdRevealNextFinalist();
      case 'final:open_voting':
        return this.cmdOpenVoting();
      case 'final:close_voting':
        return this.cmdCloseVoting();
      case 'final:reveal':
        return this.cmdReveal();
      case 'final:next_category':
        return this.cmdNextCategory();
      case 'final:go_category':
        return this.cmdGoCategory(cmd.categoryId);
      case 'final:start_tiebreak':
        return this.cmdStartTiebreak();
      case 'tiebreak:launch':
        return this.cmdLaunchTiebreak();
      case 'tiebreak:repeat':
        return this.cmdRepeatTiebreak();
      case 'tiebreak:roulette':
        return this.cmdRoulette();
      case 'tiebreak:shared':
        return this.cmdShared();
      case 'back:lobby':
        return this.cmdBackToLobby();
      case 'back:reopen_survey':
        return this.cmdReopenSurvey();
      case 'back:reopen_voting':
        return this.cmdReopenVoting();
      case 'back:cancel_voting':
        return this.cmdCancelVoting();
      case 'back:repeat_category':
        return this.cmdRepeatCategory();
      case 'participant:rename':
        return this.renameParticipant(cmd.participantId, cmd.name);
      case 'participant:remove':
        return this.removeParticipant(cmd.participantId);
      case 'participant:restore':
        return this.restoreParticipant(cmd.participantId);
      case 'participant:update_age':
        return this.updateParticipantAge(cmd.participantId, cmd.age);
      case 'recovery:approve':
        return { version: this.approveRecovery(cmd.participantId).version };
      case 'recovery:dismiss':
        return this.dismissRecovery(cmd.participantId);
      case 'category:add':
        return this.cmdAddCategory(cmd);
      case 'category:update':
        return this.cmdUpdateCategory(cmd);
      case 'category:delete':
        return this.cmdDeleteCategory(cmd.categoryId);
      case 'category:move':
        return this.cmdMoveCategory(cmd.categoryId, cmd.direction);
      case 'category:place':
        return this.cmdPlaceCategory(cmd.categoryId, cmd.beforeCategoryId);
      case 'finalists:set':
        return this.cmdSetFinalists(cmd.categoryId, cmd.participantIds);
      case 'test:create_bots':
        return { version: this.createBots(cmd.count).version };
      case 'test:delete_bots':
        return { version: this.deleteBots().version };
      case 'test:force_tie':
        return this.cmdForceTie();
      case 'admin:wipe_all':
        return this.cmdWipeAll();
      default: {
        const exhaustive: never = cmd;
        void exhaustive;
        throw new EngineError('UNKNOWN_COMMAND', 'Comando desconocido.', 400);
      }
    }
  }

  private cmdStartSurvey(): { version: number } {
    const state = this.getState();
    const prevPhase = state.phase;
    this.assertPhase(['LOBBY'], prevPhase);
    const active = this.getActiveParticipants();
    if (active.length < 4) {
      throw new EngineError(
        'NOT_ENOUGH_PARTICIPANTS',
        'Se necesitan al menos 4 participantes activos: cada quien nomina a otras 3 personas.',
        409,
      );
    }
    const enabled = this.getEnabledCategories();
    if (enabled.length === 0) {
      throw new EngineError('NO_CATEGORIES', 'Activa al menos una categoría antes de empezar.', 409);
    }
    const tooSmall = enabled.find(
      (category) => active.filter((p) => this.isEligibleNominee(category, p)).length < 4,
    );
    if (tooSmall) {
      throw new EngineError(
        'NOT_ENOUGH_PARTICIPANTS',
        `La categoría "${tooSmall.name}" necesita al menos 4 personas que se puedan nominar.`,
        409,
      );
    }
    const data: StateData = { surveyStartedAt: this.now() };
    const info = this.transact(() => {
      this.log('admin', 'phase:start_survey', { participants: active.length, categories: enabled.length });
      return this.commitState('ENCUESTA', null, 0, data, 'phase:start_survey');
    });
    this.afterCommit(info);
    return { version: info.version };
  }

  private recomputeFinalistsForUnplayed(): void {
    for (const category of this.getAllCategories()) {
      if (this.hasAnyWinner(category.id)) continue;
      const tallies = this.getSurveyTallies(category.id);
      const selection = computeFinalists(tallies, category.finalists_count, this.rng);
      this.db.prepare('DELETE FROM finalist WHERE category_id = ?').run(category.id);
      const insert = this.db.prepare(
        'INSERT INTO finalist (category_id, participant_id, position, source) VALUES (?, ?, ?, ?)',
      );
      selection.forEach((item, index) => {
        insert.run(category.id, item.participantId, index + 1, item.source);
      });
    }
  }

  private cmdCloseSurvey(): { version: number } {
    const state = this.getState();
    this.assertPhase(['ENCUESTA'], state.phase);
    const info = this.transact(() => {
      this.recomputeFinalistsForUnplayed();
      this.log('admin', 'phase:close_survey', {});
      return this.commitState('REVISION', null, 0, {}, 'phase:close_survey');
    });
    this.afterCommit(info);
    return { version: info.version };
  }

  private enterPresentation(categoryId: string, round: number): StateData {
    const finalists = this.getActiveFinalists(categoryId).map((f) => f.id);
    const ordered = shuffle(finalists, this.rng);
    return {
      presentationStartedAt: this.now(),
      revealedFinalistsCount: 0,
      currentBallot: { categoryId, round, ids: ordered },
    };
  }

  private cmdRevealNextFinalist(): { version: number } {
    const state = this.getState();
    this.assertPhase(['FINAL.PRESENTACION'], state.phase);
    if (!state.category_id) throw new EngineError('INVALID_STATE', 'No hay categoría actual.', 409);
    const categoryId = state.category_id;
    const data = parseData(state.data);
    const finalists = this.getBallotOrderedFinalists(categoryId, state.round, data);
    if (finalists.length === 0) {
      throw new EngineError('NO_FINALISTS', 'Esta categoría no tiene finalistas.', 409);
    }
    const revealed = Math.max(0, Math.min(finalists.length, data.revealedFinalistsCount ?? 0));
    if (revealed >= finalists.length) {
      throw new EngineError('ALL_FINALISTS_REVEALED', 'Ya se mostraron todos los finalistas.', 409);
    }
    data.revealedFinalistsCount = revealed + 1;
    const info = this.transact(() => {
      this.log('admin', 'final:reveal_next_finalist', {
        categoryId,
        revealed: revealed + 1,
        total: finalists.length,
      });
      return this.commitState(
        state.phase,
        categoryId,
        state.round,
        data,
        'final:reveal_next_finalist',
      );
    });
    this.afterCommit(info);
    return { version: info.version };
  }

  private cmdStartAwards(): { version: number } {
    const state = this.getState();
    this.assertPhase(['REVISION'], state.phase);
    const pending = this.getPendingCategories(state);
    if (pending.length === 0) {
      const info = this.transact(() => {
        this.log('admin', 'phase:start_awards', { completed: true });
        return this.commitState('FIN', null, 0, {}, 'phase:start_awards');
      });
      this.afterCommit(info);
      return { version: info.version };
    }
    const category = pending[0];
    const round = this.getNextRoundForCategory(category.id);
    const data = this.enterPresentation(category.id, round);
    const info = this.transact(() => {
      this.log('admin', 'phase:start_awards', { categoryId: category.id, round });
      return this.commitState('FINAL.PRESENTACION', category.id, round, data, 'phase:start_awards');
    });
    this.afterCommit(info);
    return { version: info.version };
  }

  private cmdOpenVoting(): { version: number } {
    const state = this.getState();
    this.assertPhase(['FINAL.PRESENTACION'], state.phase);
    if (!state.category_id) throw new EngineError('INVALID_STATE', 'No hay categoría actual.', 409);
    const categoryId = state.category_id;
    const data = parseData(state.data);
    const finalists = this.getBallotOrderedFinalists(categoryId, state.round, data);
    if (finalists.length === 0) {
      throw new EngineError('NO_FINALISTS', 'Esta categoría no tiene finalistas.', 409);
    }
    if (finalists.length === 1) {
      const info = this.transact(() => {
        this.db
          .prepare(
            `INSERT INTO winner (category_id, round, participant_id, method, created_at, archived)
             VALUES (?, ?, ?, 'unico', ?, 0)`,
          )
          .run(categoryId, state.round, finalists[0].id, this.now());
        this.log('admin', 'final:open_voting', { categoryId, directWinner: finalists[0].id });
        return this.commitState('FINAL.REVELADO', categoryId, state.round, data, 'final:direct_winner');
      });
      this.afterCommit(info);
      return { version: info.version };
    }
    data.votingOpenedAt = this.now();
    delete data.votingClosedAt;
    const info = this.transact(() => {
      this.log('admin', 'final:open_voting', { categoryId, round: state.round });
      return this.commitState('FINAL.VOTANDO', categoryId, state.round, data, 'final:open_voting');
    });
    this.afterCommit(info);
    return { version: info.version };
  }

  private cmdCloseVoting(): { version: number } {
    const state = this.getState();
    this.assertPhase(['FINAL.VOTANDO'], state.phase);
    if (!state.category_id) throw new EngineError('INVALID_STATE', 'No hay categoría actual.', 409);
    const data = parseData(state.data);
    data.votingClosedAt = this.now();
    const info = this.transact(() => {
      this.log('admin', 'final:close_voting', { categoryId: state.category_id, round: state.round });
      return this.commitState('FINAL.CERRADA', state.category_id, state.round, data, 'final:close_voting');
    });
    this.afterCommit(info);
    return { version: info.version };
  }

  private cmdStartTiebreak(): { version: number } {
    const state = this.getState();
    this.assertPhase(['FINAL.CERRADA'], state.phase);
    if (!state.category_id) throw new EngineError('INVALID_STATE', 'No hay categoría actual.', 409);
    const outcome = this.computeClosedOutcome();
    if (!outcome || outcome.outcome === 'empty') {
      throw new EngineError('NO_VOTES', 'No hay votos para desempatar.', 409);
    }
    if (outcome.outcome !== 'tie') {
      throw new EngineError('NOT_TIED', 'No hay empate en el primer lugar.', 409);
    }
    const data = parseData(state.data);
    const finalists = this.getBallotOrderedFinalists(state.category_id, state.round, data);
    const order = new Map(finalists.map((f, index) => [f.id, index]));
    const contenders = [...outcome.topIds].sort(
      (a, b) => (order.get(a) ?? 0) - (order.get(b) ?? 0),
    );
    const contenderSet = new Set(contenders);
    const votes = this.getActiveVotes(state.category_id, state.round);
    const teams: Record<string, string> = {};
    for (const vote of votes) {
      if (contenderSet.has(vote.choiceId)) teams[vote.voterId] = vote.choiceId;
    }
    const tiebreak: TiebreakState = {
      contenders,
      teams,
      attempt: 1,
      status: 'ready',
      baseCounts: {},
    };
    data.tiebreak = tiebreak;
    const info = this.transact(() => {
      this.log('admin', 'final:start_tiebreak', {
        categoryId: state.category_id,
        contenders,
        teamMembers: Object.keys(teams).length,
      });
      return this.commitState('FINAL.DESEMPATE', state.category_id, state.round, data, 'final:start_tiebreak');
    });
    this.afterCommit(info);
    return { version: info.version };
  }

  private computeBaseCounts(
    categoryId: string,
    round: number,
    tb: TiebreakState,
  ): Record<string, number> {
    const voters = new Set(this.getTiebreakVoterIds(categoryId, round, tb));
    const base: Record<string, number> = {};
    for (const contender of tb.contenders) base[contender] = 0;
    for (const [voterId, teamId] of Object.entries(tb.teams)) {
      if (!(teamId in base) || !voters.has(voterId)) continue;
      const voter = this.getActiveParticipant(voterId);
      if (!voter) continue;
      if (voter.is_bot === 1 || this.connectedIds.has(voterId)) base[teamId] += 1;
    }
    return base;
  }

  private cmdLaunchTiebreak(): { version: number } {
    const state = this.getState();
    this.assertPhase(['FINAL.DESEMPATE'], state.phase);
    if (!state.category_id) throw new EngineError('INVALID_STATE', 'No hay categoría actual.', 409);
    const data = parseData(state.data);
    const tb = data.tiebreak;
    if (!tb) throw new EngineError('INVALID_STATE', 'No hay desempate activo.', 409);
    if (tb.status !== 'ready') {
      throw new EngineError('INVALID_STATE', 'La batalla ya fue lanzada.', 409);
    }
    const now = this.now();
    const startAt = now + this.config.timing.countdownMs;
    const endAt = startAt + this.config.timing.tapWindowMs;
    const baseCounts = this.computeBaseCounts(state.category_id, state.round, tb);
    const next: TiebreakState = {
      ...tb,
      status: 'countdown',
      launchAt: now,
      startAt,
      endAt,
      baseCounts,
    };
    delete next.result;
    delete next.resolvedBy;
    delete next.winnerIds;
    delete next.rouletteEndsAt;
    delete next.rouletteWinnerId;
    data.tiebreak = next;
    this.db
      .prepare('DELETE FROM tiebreak_score WHERE category_id = ? AND round = ? AND attempt = ?')
      .run(state.category_id, state.round, next.attempt);
    const info = this.transact(() => {
      this.log('admin', 'tiebreak:launch', { categoryId: state.category_id, attempt: next.attempt, baseCounts });
      return this.commitState('FINAL.DESEMPATE', state.category_id, state.round, data, 'tiebreak:launch');
    });
    this.afterCommit(info, { backup: false });
    this.scheduleTiebreakTimers(next);
    return { version: info.version };
  }

  private cmdRepeatTiebreak(): { version: number } {
    const state = this.getState();
    this.assertPhase(['FINAL.DESEMPATE'], state.phase);
    if (!state.category_id) throw new EngineError('INVALID_STATE', 'No hay categoría actual.', 409);
    const data = parseData(state.data);
    const tb = data.tiebreak;
    if (!tb) throw new EngineError('INVALID_STATE', 'No hay desempate activo.', 409);
    if (tb.status !== 'finished') {
      throw new EngineError('INVALID_STATE', 'Solo se puede repetir un desempate terminado.', 409);
    }
    if (!tb.result?.tied) {
      throw new EngineError('NOT_TIED', 'El desempate ya tiene un ganador.', 409);
    }
    if (tb.attempt >= MAX_TIEBREAK_ATTEMPTS) {
      throw new EngineError('MAX_ATTEMPTS', 'Ya se jugó el segundo intento. Ahora toca sortear.', 409);
    }
    const now = this.now();
    const startAt = now + this.config.timing.countdownMs;
    const endAt = startAt + this.config.timing.tapWindowMs;
    const next: TiebreakState = {
      ...tb,
      attempt: tb.attempt + 1,
      status: 'countdown',
      launchAt: now,
      startAt,
      endAt,
      baseCounts: this.computeBaseCounts(state.category_id, state.round, tb),
    };
    delete next.result;
    delete next.resolvedBy;
    delete next.winnerIds;
    delete next.rouletteEndsAt;
    delete next.rouletteWinnerId;
    data.tiebreak = next;
    this.db
      .prepare('DELETE FROM tiebreak_score WHERE category_id = ? AND round = ? AND attempt = ?')
      .run(state.category_id, state.round, next.attempt);
    const info = this.transact(() => {
      this.log('admin', 'tiebreak:repeat', {
        categoryId: state.category_id,
        attempt: next.attempt,
        baseCounts: next.baseCounts,
      });
      return this.commitState('FINAL.DESEMPATE', state.category_id, state.round, data, 'tiebreak:repeat');
    });
    this.afterCommit(info, { backup: false });
    this.scheduleTiebreakTimers(next);
    return { version: info.version };
  }

  private cmdRoulette(): { version: number } {
    const state = this.getState();
    this.assertPhase(['FINAL.DESEMPATE'], state.phase);
    if (!state.category_id) throw new EngineError('INVALID_STATE', 'No hay categoría actual.', 409);
    const data = parseData(state.data);
    const tb = data.tiebreak;
    if (!tb) throw new EngineError('INVALID_STATE', 'No hay desempate activo.', 409);
    if (tb.status !== 'finished') {
      throw new EngineError('INVALID_STATE', 'Primero termina la batalla de toques.', 409);
    }
    if (!tb.result?.tied) {
      throw new EngineError('NOT_TIED', 'No hay empate para sortear.', 409);
    }
    const now = this.now();
    tb.status = 'roulette';
    tb.rouletteEndsAt = now + this.config.timing.rouletteMs;
    delete tb.resolvedBy;
    delete tb.winnerIds;
    delete tb.rouletteWinnerId;
    data.tiebreak = tb;
    const info = this.transact(() => {
      this.log('admin', 'tiebreak:roulette', { categoryId: state.category_id, attempt: tb.attempt });
      return this.commitState('FINAL.DESEMPATE', state.category_id, state.round, data, 'tiebreak:roulette');
    });
    this.afterCommit(info, { backup: false });
    this.scheduleTiebreakTimers(tb);
    return { version: info.version };
  }

  private cmdShared(): { version: number } {
    const state = this.getState();
    this.assertPhase(['FINAL.DESEMPATE'], state.phase);
    if (!state.category_id) throw new EngineError('INVALID_STATE', 'No hay categoría actual.', 409);
    const data = parseData(state.data);
    const tb = data.tiebreak;
    if (!tb) throw new EngineError('INVALID_STATE', 'No hay desempate activo.', 409);
    if (tb.status !== 'finished') {
      throw new EngineError('INVALID_STATE', 'Primero termina la batalla de toques.', 409);
    }
    tb.status = 'resolved';
    tb.resolvedBy = 'shared';
    tb.winnerIds = [...tb.contenders];
    delete tb.rouletteEndsAt;
    data.tiebreak = tb;
    const info = this.transact(() => {
      this.log('admin', 'tiebreak:shared', { categoryId: state.category_id, winnerIds: tb.winnerIds });
      return this.commitState('FINAL.DESEMPATE', state.category_id, state.round, data, 'tiebreak:shared');
    });
    this.afterCommit(info, { backup: false });
    return { version: info.version };
  }

  private cmdReveal(): { version: number } {
    const state = this.getState();
    if (state.phase === 'FINAL.CERRADA') {
      if (!state.category_id) throw new EngineError('INVALID_STATE', 'No hay categoría actual.', 409);
      const outcome = this.computeClosedOutcome();
      if (!outcome || outcome.outcome === 'empty') {
        throw new EngineError('NO_VOTES', 'No hay votos que revelar.', 409);
      }
      if (outcome.outcome !== 'unique') {
        throw new EngineError('TIEBREAK_REQUIRED', 'Hay un empate: inicia el desempate.', 409);
      }
      const data = parseData(state.data);
      const info = this.transact(() => {
        this.db
          .prepare(
            `INSERT INTO winner (category_id, round, participant_id, method, created_at, archived)
             VALUES (?, ?, ?, 'votos', ?, 0)`,
          )
          .run(state.category_id, state.round, outcome.topIds[0], this.now());
        this.log('admin', 'final:reveal', {
          categoryId: state.category_id,
          method: 'votos',
          winnerIds: outcome.topIds,
        });
        return this.commitState('FINAL.REVELADO', state.category_id, state.round, data, 'final:reveal');
      });
      this.afterCommit(info);
      return { version: info.version };
    }

    if (state.phase === 'FINAL.DESEMPATE') {
      if (!state.category_id) throw new EngineError('INVALID_STATE', 'No hay categoría actual.', 409);
      const data = parseData(state.data);
      const tb = data.tiebreak;
      if (!tb) throw new EngineError('INVALID_STATE', 'No hay desempate activo.', 409);
      let method: WinnerMethod;
      let winnerIds: string[];
      if (tb.status === 'resolved' && tb.winnerIds && tb.winnerIds.length > 0) {
        method =
          tb.resolvedBy === 'lot' ? 'sorteo' : tb.resolvedBy === 'shared' ? 'compartido' : 'desempate';
        winnerIds = [...tb.winnerIds];
      } else if (tb.status === 'finished' && tb.result && !tb.result.tied) {
        method = 'desempate';
        winnerIds = [tb.result.leaderIds[0]];
      } else {
        throw new EngineError('NOT_RESOLVED', 'El desempate todavía no tiene resultado.', 409);
      }
      const info = this.transact(() => {
        const insert = this.db.prepare(
          `INSERT INTO winner (category_id, round, participant_id, method, created_at, archived)
           VALUES (?, ?, ?, ?, ?, 0)`,
        );
        for (const winnerId of winnerIds) {
          insert.run(state.category_id, state.round, winnerId, method, this.now());
        }
        this.log('admin', 'final:reveal', {
          categoryId: state.category_id,
          method,
          winnerIds,
        });
        return this.commitState('FINAL.REVELADO', state.category_id, state.round, data, 'final:reveal');
      });
      this.clearAllTiebreakTimers();
      this.afterCommit(info);
      return { version: info.version };
    }

    throw new EngineError('INVALID_PHASE', 'No se puede revelar un ganador en la fase actual.', 409);
  }

  private findNextPendingAfter(categoryId: string, excludeSelf = false): CategoryRow | undefined {
    const pending = this.getPendingCategories().filter((c) => !excludeSelf || c.id !== categoryId);
    if (pending.length === 0) return undefined;
    const current = this.getCategory(categoryId);
    const currentPosition = current?.position ?? -1;
    const after = pending.find((c) => c.position > currentPosition);
    return after ?? pending[0];
  }

  private cmdNextCategory(): { version: number } {
    const state = this.getState();
    this.assertPhase(['FINAL.REVELADO', 'FINAL.CERRADA'], state.phase);
    if (!state.category_id) throw new EngineError('INVALID_STATE', 'No hay categoría actual.', 409);
    if (state.phase === 'FINAL.CERRADA') {
      const outcome = this.computeClosedOutcome();
      if (!outcome || outcome.outcome !== 'empty') {
        throw new EngineError(
          'INVALID_PHASE',
          'Solo puedes saltar una categoría cerrada si nadie votó.',
          409,
        );
      }
    }
    const next = this.findNextPendingAfter(state.category_id, state.phase === 'FINAL.CERRADA');
    if (!next) {
      const info = this.transact(() => {
        this.log('admin', 'final:next_category', { finished: true });
        return this.commitState('FIN', null, 0, {}, 'final:next_category');
      });
      this.afterCommit(info);
      return { version: info.version };
    }
    const round = this.getNextRoundForCategory(next.id);
    const data = this.enterPresentation(next.id, round);
    const info = this.transact(() => {
      this.log('admin', 'final:next_category', { categoryId: next.id, round });
      return this.commitState('FINAL.PRESENTACION', next.id, round, data, 'final:next_category');
    });
    this.afterCommit(info);
    return { version: info.version };
  }

  private cmdGoCategory(targetCategoryId: string): { version: number } {
    const state = this.getState();
    this.assertPhase(['FINAL.PRESENTACION', 'FINAL.REVELADO', 'FIN'], state.phase);
    const target = this.getCategory(targetCategoryId);
    if (!target || target.enabled !== 1) {
      throw new EngineError('NOT_FOUND', 'Categoría no encontrada o deshabilitada.', 404);
    }
    if (target.id === state.category_id) {
      throw new EngineError('SAME_CATEGORY', 'Esa ya es la categoría actual.', 409);
    }
    if (this.getActiveFinalists(target.id).length === 0) {
      throw new EngineError('NO_FINALISTS', 'Esa categoría no tiene finalistas.', 409);
    }
    if (this.hasActiveWinner(target.id)) {
      throw new EngineError('ALREADY_COMPLETED', 'Esa categoría ya tiene ganador.', 409);
    }
    const round = this.getNextRoundForCategory(target.id);
    const data = this.enterPresentation(target.id, round);
    const info = this.transact(() => {
      this.log('admin', 'final:go_category', { categoryId: target.id, round, fromPhase: state.phase });
      return this.commitState('FINAL.PRESENTACION', target.id, round, data, 'final:go_category');
    });
    this.afterCommit(info);
    return { version: info.version };
  }

  private cmdBackToLobby(): { version: number } {
    const state = this.getState();
    if (state.phase === 'LOBBY') {
      throw new EngineError('ALREADY_LOBBY', 'Ya estás en el lobby.', 409);
    }
    this.clearAllTiebreakTimers();
    const info = this.transact(() => {
      this.log('admin', 'back:lobby', { fromPhase: state.phase });
      return this.commitState('LOBBY', null, 0, {}, 'back:lobby');
    });
    this.afterCommit(info);
    return { version: info.version };
  }

  private cmdReopenSurvey(): { version: number } {
    const state = this.getState();
    this.assertPhase(['REVISION', 'FINAL.PRESENTACION'], state.phase);
    const prevData = parseData(state.data);
    const data: StateData = { surveyStartedAt: prevData.surveyStartedAt ?? this.now() };
    this.clearAllTiebreakTimers();
    const info = this.transact(() => {
      this.log('admin', 'back:reopen_survey', { fromPhase: state.phase });
      return this.commitState('ENCUESTA', null, 0, data, 'back:reopen_survey');
    });
    this.afterCommit(info);
    return { version: info.version };
  }

  private cmdReopenVoting(): { version: number } {
    const state = this.getState();
    this.assertPhase(['FINAL.CERRADA'], state.phase);
    if (!state.category_id) throw new EngineError('INVALID_STATE', 'No hay categoría actual.', 409);
    const data = parseData(state.data);
    delete data.votingClosedAt;
    if (typeof data.votingOpenedAt !== 'number') data.votingOpenedAt = this.now();
    const info = this.transact(() => {
      this.log('admin', 'back:reopen_voting', { categoryId: state.category_id, round: state.round });
      return this.commitState('FINAL.VOTANDO', state.category_id, state.round, data, 'back:reopen_voting');
    });
    this.afterCommit(info);
    return { version: info.version };
  }

  private cmdCancelVoting(): { version: number } {
    const state = this.getState();
    this.assertPhase(['FINAL.VOTANDO'], state.phase);
    if (!state.category_id) throw new EngineError('INVALID_STATE', 'No hay categoría actual.', 409);
    const categoryId = state.category_id;
    const newRound = state.round + 1;
    const data = this.enterPresentation(categoryId, newRound);
    const info = this.transact(() => {
      this.db
        .prepare('UPDATE vote SET archived = 1 WHERE category_id = ? AND round = ? AND archived = 0')
        .run(categoryId, state.round);
      this.log('admin', 'back:cancel_voting', { categoryId, archivedRound: state.round, newRound });
      return this.commitState('FINAL.PRESENTACION', categoryId, newRound, data, 'back:cancel_voting');
    });
    this.afterCommit(info);
    return { version: info.version };
  }

  private cmdRepeatCategory(): { version: number } {
    const state = this.getState();
    this.assertPhase(['FINAL.REVELADO'], state.phase);
    if (!state.category_id) throw new EngineError('INVALID_STATE', 'No hay categoría actual.', 409);
    const categoryId = state.category_id;
    const newRound = state.round + 1;
    const data = this.enterPresentation(categoryId, newRound);
    const info = this.transact(() => {
      this.db
        .prepare('UPDATE vote SET archived = 1 WHERE category_id = ? AND round = ? AND archived = 0')
        .run(categoryId, state.round);
      this.db
        .prepare('UPDATE winner SET archived = 1 WHERE category_id = ? AND archived = 0')
        .run(categoryId);
      this.log('admin', 'back:repeat_category', { categoryId, archivedRound: state.round, newRound });
      return this.commitState('FINAL.PRESENTACION', categoryId, newRound, data, 'back:repeat_category');
    });
    this.afterCommit(info);
    return { version: info.version };
  }

  private cmdAddCategory(cmd: {
    name: string;
    description?: string;
    voters: VoterGroup;
    nominees: NomineesRule;
    finalistsCount: number;
  }): { version: number } {
    const state = this.getState();
    this.assertCategoryEditablePhase(state.phase);
    const fields = this.validateCategoryFields(cmd);
    const maxPosition = (
      this.db.prepare('SELECT COALESCE(MAX(position), 0) AS m FROM category').get() as { m: number }
    ).m;
    const id = `cat-${randomUUID().slice(0, 8)}`;
    const info = this.transact(() => {
      this.db
        .prepare(
          `INSERT INTO category (id, name, description, voters, nominees, position, finalists_count, enabled)
           VALUES (?, ?, ?, ?, ?, ?, ?, 1)`,
        )
        .run(
          id,
          fields.name,
          fields.description,
          fields.voters,
          fields.nominees,
          maxPosition + 1,
          fields.finalistsCount,
        );
      this.log('admin', 'category:add', { id, ...fields });
      return this.commitState(state.phase, state.category_id, state.round, parseData(state.data), 'category:add');
    });
    this.afterCommit(info);
    return { version: info.version };
  }

  private cmdUpdateCategory(cmd: {
    categoryId: string;
    name: string;
    description?: string;
    voters: VoterGroup;
    nominees: NomineesRule;
    finalistsCount: number;
    enabled: boolean;
  }): { version: number } {
    const state = this.getState();
    this.assertCategoryEditablePhase(state.phase);
    const existing = this.getCategory(cmd.categoryId);
    if (!existing) throw new EngineError('NOT_FOUND', 'Categoría no encontrada.', 404);
    const fields = this.validateCategoryFields({
      ...cmd,
      description: cmd.description ?? existing.description,
    });
    const info = this.transact(() => {
      this.db
        .prepare(
          `UPDATE category SET name = ?, description = ?, voters = ?, nominees = ?, finalists_count = ?, enabled = ?
           WHERE id = ?`,
        )
        .run(
          fields.name,
          fields.description,
          fields.voters,
          fields.nominees,
          fields.finalistsCount,
          cmd.enabled ? 1 : 0,
          cmd.categoryId,
        );
      this.log('admin', 'category:update', { id: cmd.categoryId, ...fields, enabled: cmd.enabled });
      return this.commitState(state.phase, state.category_id, state.round, parseData(state.data), 'category:update');
    });
    this.afterCommit(info);
    return { version: info.version };
  }

  private cmdDeleteCategory(categoryId: string): { version: number } {
    const state = this.getState();
    this.assertCategoryEditablePhase(state.phase);
    const existing = this.getCategory(categoryId);
    if (!existing) throw new EngineError('NOT_FOUND', 'Categoría no encontrada.', 404);
    const info = this.transact(() => {
      this.db.prepare('DELETE FROM category WHERE id = ?').run(categoryId);
      this.log('admin', 'category:delete', { id: categoryId, name: existing.name });
      return this.commitState(state.phase, state.category_id, state.round, parseData(state.data), 'category:delete');
    });
    this.afterCommit(info);
    return { version: info.version };
  }

  private cmdMoveCategory(categoryId: string, direction: 'up' | 'down'): { version: number } {
    const state = this.getState();
    this.assertCategoryEditablePhase(state.phase);
    if (direction !== 'up' && direction !== 'down') {
      throw new EngineError('INVALID_DIRECTION', 'Dirección inválida.', 400);
    }
    const categories = this.getAllCategories();
    const index = categories.findIndex((c) => c.id === categoryId);
    if (index < 0) throw new EngineError('NOT_FOUND', 'Categoría no encontrada.', 404);
    const swapIndex = direction === 'up' ? index - 1 : index + 1;
    if (swapIndex < 0 || swapIndex >= categories.length) {
      return { version: state.version };
    }
    const a = categories[index];
    const b = categories[swapIndex];
    const info = this.transact(() => {
      const update = this.db.prepare('UPDATE category SET position = ? WHERE id = ?');
      update.run(b.position, a.id);
      update.run(a.position, b.id);
      // Normaliza por si había posiciones repetidas.
      const ordered = this.getAllCategories();
      ordered.forEach((cat, idx) => update.run(idx + 1, cat.id));
      this.log('admin', 'category:move', { categoryId, direction });
      return this.commitState(state.phase, state.category_id, state.round, parseData(state.data), 'category:move');
    });
    this.afterCommit(info);
    return { version: info.version };
  }

  /** Cambia el orden en cualquier momento salvo con la encuesta abierta. */
  private cmdPlaceCategory(categoryId: string, beforeCategoryId: string | null): { version: number } {
    const state = this.getState();
    if (state.phase === 'ENCUESTA') {
      throw new EngineError(
        'CATEGORIES_LOCKED',
        'El orden no se puede cambiar mientras la encuesta está abierta.',
        409,
      );
    }
    const categories = this.getAllCategories();
    const moving = categories.find((c) => c.id === categoryId);
    if (!moving) throw new EngineError('NOT_FOUND', 'Categoría no encontrada.', 404);
    if (beforeCategoryId === categoryId) return { version: state.version };
    const ordered = categories.filter((c) => c.id !== categoryId);
    const index = beforeCategoryId
      ? ordered.findIndex((c) => c.id === beforeCategoryId)
      : ordered.length;
    if (index < 0) throw new EngineError('NOT_FOUND', 'Categoría no encontrada.', 404);
    ordered.splice(index, 0, moving);
    const info = this.transact(() => {
      const update = this.db.prepare('UPDATE category SET position = ? WHERE id = ?');
      ordered.forEach((cat, idx) => update.run(idx + 1, cat.id));
      this.log('admin', 'category:place', { categoryId, beforeCategoryId });
      return this.commitState(state.phase, state.category_id, state.round, parseData(state.data), 'category:place');
    });
    this.afterCommit(info);
    return { version: info.version };
  }

  private cmdSetFinalists(categoryId: string, participantIds: string[]): { version: number } {
    const state = this.getState();
    this.assertPhase(['REVISION'], state.phase);
    const category = this.getCategory(categoryId);
    if (!category) throw new EngineError('NOT_FOUND', 'Categoría no encontrada.', 404);
    if (!Array.isArray(participantIds)) {
      throw new EngineError('INVALID_FINALISTS', 'Lista de finalistas inválida.');
    }
    if (participantIds.length > category.finalists_count) {
      throw new EngineError(
        'INVALID_FINALISTS',
        `No puede haber más de ${category.finalists_count} finalistas en esta categoría.`,
      );
    }
    if (new Set(participantIds).size !== participantIds.length) {
      throw new EngineError('INVALID_FINALISTS', 'No se puede repetir un finalista.');
    }
    for (const id of participantIds) {
      if (!this.getActiveParticipant(id)) {
        throw new EngineError('INVALID_FINALISTS', 'Uno de los finalistas ya no está activo.');
      }
    }
    const data = parseData(state.data);
    const info = this.transact(() => {
      this.db.prepare('DELETE FROM finalist WHERE category_id = ?').run(categoryId);
      const insert = this.db.prepare(
        'INSERT INTO finalist (category_id, participant_id, position, source) VALUES (?, ?, ?, ?)',
      );
      participantIds.forEach((id, index) => insert.run(categoryId, id, index + 1, 'admin'));
      this.log('admin', 'finalists:set', { categoryId, participantIds });
      return this.commitState(state.phase, state.category_id, state.round, data, 'finalists:set');
    });
    this.afterCommit(info);
    return { version: info.version };
  }

  private cmdForceTie(): { version: number } {
    if (!this.config.testMode) {
      throw new EngineError('TEST_MODE_REQUIRED', 'Forzar empate solo está disponible en modo de prueba.', 403);
    }
    const state = this.getState();
    this.assertPhase(['FINAL.CERRADA'], state.phase);
    if (!state.category_id) throw new EngineError('INVALID_STATE', 'No hay categoría actual.', 409);
    const data = parseData(state.data);
    const finalists = this.getBallotOrderedFinalists(state.category_id, state.round, data);
    if (finalists.length < 2) {
      throw new EngineError('NOT_ENOUGH_FINALISTS', 'Se necesitan al menos 2 finalistas para forzar un empate.', 409);
    }
    const bots = this.db
      .prepare(
        `SELECT id FROM participant WHERE active = 1 AND is_bot = 1 ORDER BY joined_at ASC, id ASC`,
      )
      .all() as Array<{ id: string }>;
    const evenCount = bots.length - (bots.length % 2);
    if (evenCount < 2) {
      throw new EngineError('NOT_ENOUGH_BOTS', 'Crea al menos 2 bots para forzar un empate.', 409);
    }
    const contenderIds = [finalists[0].id, finalists[1].id];
    const info = this.transact(() => {
      this.db
        .prepare('UPDATE vote SET archived = 1 WHERE category_id = ? AND round = ? AND archived = 0')
        .run(state.category_id, state.round);
      const insert = this.db.prepare(
        `INSERT INTO vote (category_id, round, voter_id, choice_id, created_at, archived)
         VALUES (?, ?, ?, ?, ?, 0)`,
      );
      const now = this.now();
      for (let i = 0; i < evenCount; i += 1) {
        insert.run(state.category_id, state.round, bots[i].id, contenderIds[i % 2], now);
      }
      this.log('admin', 'test:force_tie', {
        categoryId: state.category_id,
        contenderIds,
        bots: evenCount,
      });
      return this.commitState(state.phase, state.category_id, state.round, data, 'test:force_tie');
    });
    this.afterCommit(info);
    return { version: info.version };
  }

  private cmdWipeAll(): { version: number } {
    const state = this.getState();
    this.clearAllTiebreakTimers();
    if (this.timers.progress) {
      clearTimeout(this.timers.progress);
      this.timers.progress = undefined;
    }
    this.tapBuckets.clear();
    this.backupCounter = 0;

    const info = this.transact(() => {
      this.db.prepare('DELETE FROM survey_pick').run();
      this.db.prepare('DELETE FROM finalist').run();
      this.db.prepare('DELETE FROM vote').run();
      this.db.prepare('DELETE FROM tiebreak_score').run();
      this.db.prepare('DELETE FROM winner').run();
      this.db.prepare('DELETE FROM recovery_request').run();
      this.db.prepare('DELETE FROM participant').run();
      this.db.prepare('DELETE FROM category').run();
      this.db.prepare('DELETE FROM event_log').run();
      try {
        this.db.prepare("DELETE FROM sqlite_sequence WHERE name IN ('vote', 'winner', 'event_log')").run();
      } catch {
        /* sqlite_sequence puede no existir si aún no hubo AUTOINCREMENT */
      }
      seedCategoriesFromConfig(this.db, this.config);
      const version = state.version + 1;
      this.db
        .prepare(
          `UPDATE game_state
           SET phase = 'LOBBY', category_id = NULL, round = 0, version = ?, data = '{}', updated_at = ?
           WHERE id = 1`,
        )
        .run(version, this.now());
      this.log('admin', 'admin:wipe_all', {});
      return {
        version,
        phase: 'LOBBY' as Phase,
        previousPhase: state.phase,
        phaseChanged: state.phase !== 'LOBBY',
        categoryChanged: true,
        wiped: true,
        reason: 'admin:wipe_all',
      } satisfies CommitInfo;
    });

    // Limpia fotos y respaldos anteriores.
    try {
      for (const file of readdirSync(this.config.photosDir)) {
        const p = path.join(this.config.photosDir, file);
        try {
          unlinkSync(p);
        } catch {
          /* ignore */
        }
      }
    } catch {
      /* ignore */
    }
    try {
      for (const file of readdirSync(this.config.backupsDir)) {
        const p = path.join(this.config.backupsDir, file);
        try {
          unlinkSync(p);
        } catch {
          /* ignore */
        }
      }
    } catch {
      /* ignore */
    }

    this.afterCommit(info, { backup: false });
    return { version: info.version };
  }

  /* ------------------------------------------------------------------ */
  /* Construcción de snapshots                                            */
  /* ------------------------------------------------------------------ */

  private buildMe(row: ParticipantRow, state: GameStateRow, data: StateData): Me {
    const submittedIds = this.getSurveySubmittedCategoryIds(row.id);
    const category =
      state.category_id && (state.phase === 'FINAL.VOTANDO')
        ? this.getCategory(state.category_id)
        : undefined;
    const canVoteCurrent =
      state.phase === 'FINAL.VOTANDO' && category
        ? this.isEligibleVoter(category, row)
        : null;
    const hasVotedCurrent =
      state.category_id && state.round > 0
        ? Boolean(this.getActiveVote(row.id, state.category_id, state.round))
        : false;
    void data;
    return {
      id: row.id,
      name: row.name,
      age: row.age,
      photo: this.photoUrl(row.id),
      thumb: this.thumbUrl(row.id),
      joinedAt: row.joined_at,
      surveySubmittedCount: submittedIds.length,
      surveySubmittedCategoryIds: submittedIds,
      canVoteCurrent,
      hasVotedCurrent,
    };
  }

  private buildSurveySnapshot(
    state: GameStateRow,
    data: StateData,
    meRow: ParticipantRow | undefined,
    activeParticipants: ParticipantRow[],
  ): PublicSurvey {
    const enabled = this.getEnabledCategories();
    const totalCategories = enabled.length;
    const completedMap = this.getSurveyCompletedMap();
    const respondents = activeParticipants.filter((p) => p.no_phone !== 1);
    let completedCount = 0;
    for (const p of respondents) {
      if (totalCategories > 0 && (completedMap.get(p.id) ?? 0) >= totalCategories) completedCount += 1;
    }
    const picks = meRow ? this.getSurveyPicksForVoter(meRow.id) : {};
    const submittedCategoryIds = meRow ? this.getSurveySubmittedCategoryIds(meRow.id) : [];
    const pickObj: Record<string, SurveyPicks> = {};
    for (const cat of enabled) {
      const own = picks[cat.id];
      if (own) pickObj[cat.id] = own;
    }
    return {
      startedAt: data.surveyStartedAt ?? this.now(),
      totalCategories,
      submittedCount: submittedCategoryIds.length,
      submittedCategoryIds,
      picks: pickObj,
      completedCount,
      totalActive: respondents.length,
      newSince: data.surveyStartedAt ?? this.now(),
    };
  }

  private buildAdminSnapshot(
    state: GameStateRow,
    data: StateData,
    now: number,
  ): AdminSnapshot {
    const allRows = this.db
      .prepare(
        `SELECT id, token_hash, name, age, photo, thumb, victory_audio, intro_audio, joined_at, active, is_bot, no_phone
         FROM participant ORDER BY active DESC, joined_at ASC, id ASC`,
      )
      .all() as ParticipantRow[];
    const activeRows = allRows.filter((p) => p.active === 1);
    const enabledCategories = this.getEnabledCategories();
    const totalCategories = enabledCategories.length;
    const completedMap = this.getSurveyCompletedMap();
    const recoveryRows = this.db
      .prepare(
        `SELECT rr.participant_id AS participantId, rr.created_at AS requestedAt,
                p.name, p.photo, p.id
         FROM recovery_request rr
         JOIN participant p ON p.id = rr.participant_id AND p.active = 1
         ORDER BY rr.created_at ASC`,
      )
      .all() as Array<{ participantId: string; requestedAt: number; name: string; photo: string; id: string }>;
    const recoverySet = new Set(recoveryRows.map((r) => r.participantId));

    const currentCategory =
      state.category_id && state.category_id.length > 0 ? this.getCategory(state.category_id) : undefined;
    const currentFinalists = currentCategory
      ? this.getBallotOrderedFinalists(currentCategory.id, state.round, data)
      : [];
    const activeVotes =
      currentCategory && state.round > 0
        ? this.getActiveVotes(currentCategory.id, state.round)
        : [];
    const votedSet = new Set(activeVotes.map((v) => v.voterId));

    const participants: AdminParticipant[] = allRows.map((row) => {
      const submitted = completedMap.get(row.id) ?? 0;
      const isActive = row.active === 1;
      const eligibleNow =
        isActive && state.phase === 'FINAL.VOTANDO' && currentCategory
          ? this.isEligibleVoter(currentCategory, row)
          : null;
      return {
        id: row.id,
        name: row.name,
        age: row.age,
        photo: this.photoUrl(row.id),
        thumb: this.thumbUrl(row.id),
        joinedAt: row.joined_at,
        active: isActive,
        isBot: row.is_bot === 1,
        noPhone: row.no_phone === 1,
        connected: isActive && (row.is_bot === 1 || this.connectedIds.has(row.id)),
        isNew: this.isNewParticipant(row, state, data),
        surveySubmittedCount: submitted,
        surveyComplete: isActive && totalCategories > 0 && submitted >= totalCategories,
        canVoteCurrent: eligibleNow,
        hasVotedCurrent: isActive && votedSet.has(row.id),
        recoveryPending: recoverySet.has(row.id),
      };
    });

    const enabledWinnerIds = new Map<string, string[]>();
    for (const cat of this.getAllCategories()) {
      enabledWinnerIds.set(
        cat.id,
        this.getActiveWinners(cat.id).map((w) => w.participant.id),
      );
    }

    const categories: AdminCategory[] = this.getAllCategories().map((cat) => {
      const finalists = this.getActiveFinalists(cat.id).map((p) => this.publicParticipant(p));
      const activeWinnerIds = enabledWinnerIds.get(cat.id) ?? [];
      let status: AdminCategoryStatus;
      if (cat.enabled !== 1) status = 'disabled';
      else if (activeWinnerIds.length > 0) status = 'completed';
      else if (state.category_id === cat.id && state.phase !== 'LOBBY' && state.phase !== 'FIN') {
        status = 'current';
      } else if (finalists.length === 0) status = 'no_finalists';
      else status = 'pending';
      return {
        id: cat.id,
        name: cat.name,
        description: cat.description,
        voters: cat.voters,
        nominees: cat.nominees,
        position: cat.position,
        finalistsCount: cat.finalists_count,
        enabled: cat.enabled === 1,
        finalists,
        activeWinnerIds,
        status,
      };
    });

    const pendingCategoryIds = this.getPendingCategories(state).map((c) => c.id);
    const completedCategoryIds = [...enabledWinnerIds.entries()]
      .filter(([, ids]) => ids.length > 0)
      .map(([id]) => id);

    const respondents = activeRows.filter((p) => p.no_phone !== 1);
    const completedCount = respondents.filter(
      (p) => totalCategories > 0 && (completedMap.get(p.id) ?? 0) >= totalCategories,
    ).length;

    const admin: AdminSnapshot = {
      participants,
      categories,
      surveyStats: {
        completed: completedCount,
        totalActive: respondents.length,
        totalCategories,
      },
      pendingRecovery: recoveryRows.map((r) => ({
        participantId: r.participantId,
        name: r.name,
        photo: this.photoUrl(r.id),
        requestedAt: r.requestedAt,
      })) satisfies AdminRecoveryRequest[],
      network: {
        addresses: this.getNetworkAddresses(),
        port: this.config.port,
        publicUrl: this.getPublicTunnelUrl(),
      },
      testMode: this.config.testMode,
      pendingCategoryIds,
      completedCategoryIds,
    };

    if (state.phase === 'FINAL.VOTANDO' && currentCategory) {
      const eligible = activeRows.filter((p) => this.isEligibleVoter(currentCategory, p));
      const eligibleIds = eligible.map((p) => p.id);
      const votedIds = eligibleIds.filter((id) => votedSet.has(id));
      const eligibleSet = new Set(eligibleIds);
      const votedAllIds = activeVotes.filter((v) => eligibleSet.has(v.voterId)).map((v) => v.voterId);
      admin.voting = {
        categoryId: currentCategory.id,
        round: state.round,
        eligibleCount: eligibleIds.length,
        votedCount: votedAllIds.length,
        eligibleIds,
        votedIds: votedAllIds,
        missingIds: eligibleIds.filter((id) => !votedSet.has(id)),
      };
    }

    if (state.phase === 'FINAL.CERRADA') {
      admin.closedOutcome = this.computeClosedOutcome()?.outcome ?? 'empty';
    }

    if (state.phase === 'FINAL.DESEMPATE' && data.tiebreak) {
      const tb = data.tiebreak;
      const finalistById = new Map(
        this.getActiveFinalists(currentCategory?.id ?? '').map((p) => [p.id, p]),
      );
      const contenders: PublicParticipant[] = [];
      for (const id of tb.contenders) {
        const row = finalistById.get(id) ?? this.getParticipant(id);
        if (row) contenders.push(this.publicParticipant(row));
      }
      const teams: AdminTiebreak['teams'] = tb.contenders.map((finalistId) => {
        const memberIds = Object.entries(tb.teams)
          .filter(([, teamId]) => teamId === finalistId)
          .map(([voterId]) => voterId)
          .filter((voterId) => {
            const voter = this.getActiveParticipant(voterId);
            return Boolean(voter);
          });
        const connectedCount = memberIds.filter((voterId) => {
          const voter = this.getParticipant(voterId);
          if (!voter) return false;
          return voter.is_bot === 1 || this.connectedIds.has(voterId);
        }).length;
        return {
          finalistId,
          memberIds,
          connectedCount,
          baseCount: tb.baseCounts[finalistId] ?? 0,
        };
      });
      const tiebreak: AdminTiebreak = {
        attempt: tb.attempt,
        maxAttempts: MAX_TIEBREAK_ATTEMPTS,
        status: tb.status,
        contenders,
        teams,
        ...(tb.result ? { result: tb.result } : {}),
        ...(tb.resolvedBy ? { resolvedBy: tb.resolvedBy } : {}),
        ...(tb.winnerIds ? { winnerIds: tb.winnerIds } : {}),
        ...(typeof tb.launchAt === 'number' ? { launchAt: tb.launchAt } : {}),
        ...(typeof tb.startAt === 'number' ? { startAt: tb.startAt } : {}),
        ...(typeof tb.endAt === 'number' ? { endAt: tb.endAt } : {}),
        ...(typeof tb.rouletteEndsAt === 'number' ? { rouletteEndsAt: tb.rouletteEndsAt } : {}),
      };
      admin.tiebreak = tiebreak;
    }

    void now;
    return admin;
  }

  private buildPublicTiebreak(
    state: GameStateRow,
    data: StateData,
    meRow: ParticipantRow | undefined,
  ): PublicTiebreak | undefined {
    if (state.phase !== 'FINAL.DESEMPATE' || !data.tiebreak) return undefined;
    const tb = data.tiebreak;
    const category = state.category_id ? this.getCategory(state.category_id) : undefined;
    const finalistMap = new Map(
      this.getActiveFinalists(state.category_id ?? '').map((f) => [f.id, f]),
    );
    const contenders: PublicParticipant[] = [];
    for (const id of tb.contenders) {
      const row = finalistMap.get(id) ?? this.getParticipant(id);
      if (row) contenders.push(this.publicParticipant(row));
    }
    const rosters: Record<string, PublicParticipant[]> = {};
    for (const finalistId of tb.contenders) {
      rosters[finalistId] = [];
    }
    for (const [voterId, teamId] of Object.entries(tb.teams)) {
      const list = rosters[teamId];
      if (!list) continue;
      const row = this.getActiveParticipant(voterId) ?? this.getParticipant(voterId);
      if (row) list.push(this.publicParticipant(row));
    }
    for (const list of Object.values(rosters)) {
      list.sort((a, b) => a.name.localeCompare(b.name, 'es'));
    }

    const revealResultToPublic =
      tb.status === 'finished' && Boolean(tb.result?.tied);
    const publicTiebreak: PublicTiebreak = {
      attempt: tb.attempt,
      maxAttempts: MAX_TIEBREAK_ATTEMPTS,
      status: tb.status,
      contenders,
      teams: tb.contenders.map((finalistId) => ({ finalistId })),
      rosters,
      myTeamId: meRow ? tb.teams[meRow.id] ?? null : null,
      canJoin: Boolean(category && meRow && this.isEligibleVoter(category, meRow)),
      ...(typeof tb.launchAt === 'number' ? { launchAt: tb.launchAt } : {}),
      ...(typeof tb.startAt === 'number' ? { startAt: tb.startAt } : {}),
      ...(typeof tb.endAt === 'number' ? { endAt: tb.endAt } : {}),
      ...(typeof tb.rouletteEndsAt === 'number' ? { rouletteEndsAt: tb.rouletteEndsAt } : {}),
      ...(revealResultToPublic && tb.result ? { result: tb.result } : {}),
    };
    // Nunca se envía quién ganó, puntajes finales ni cómo se resolvió antes de revelar.
    return publicTiebreak;
  }

  buildSnapshot(context: { participantId?: string | null; isAdmin?: boolean } = {}): Snapshot {
    const state = this.getState();
    const data = parseData(state.data);
    const now = this.now();
    const activeRows = this.getActiveParticipants();
    const meRow =
      context.participantId ? this.getActiveParticipant(context.participantId) : undefined;

    const participants: PublicParticipant[] = activeRows.map((row) =>
      this.publicParticipant(row, this.isNewParticipant(row, state, data)),
    );
    const categories: PublicCategory[] = this.getEnabledCategories().map((c) => ({
      id: c.id,
      name: c.name,
      description: c.description,
    }));

    const snapshot: Snapshot = {
      version: state.version,
      serverTime: now,
      phase: state.phase,
      round: state.round,
      categoryId: state.category_id,
      me: meRow ? this.buildMe(meRow, state, data) : null,
      participants,
      categories,
      isAdmin: Boolean(context.isAdmin),
    };

    if (state.phase === 'ENCUESTA') {
      snapshot.survey = this.buildSurveySnapshot(state, data, meRow, activeRows);
    }

    const currentCategory =
      state.category_id && state.category_id.length > 0 ? this.getCategory(state.category_id) : undefined;
    if (
      currentCategory &&
      (state.phase === 'FINAL.PRESENTACION' ||
        state.phase === 'FINAL.VOTANDO' ||
        state.phase === 'FINAL.CERRADA' ||
        state.phase === 'FINAL.DESEMPATE' ||
        state.phase === 'FINAL.REVELADO')
    ) {
      const finalists = this.getBallotOrderedFinalists(currentCategory.id, state.round, data);
      const revealedCount =
        state.phase === 'FINAL.PRESENTACION'
          ? Math.max(0, Math.min(finalists.length, data.revealedFinalistsCount ?? 0))
          : finalists.length;
      const visibleFinalists = finalists.slice(0, revealedCount);
      const canVote = Boolean(
        meRow && state.phase === 'FINAL.VOTANDO' && this.isEligibleVoter(currentCategory, meRow),
      );
      const myVote = meRow
        ? this.getActiveVote(meRow.id, currentCategory.id, state.round)
        : undefined;
      const hasVoted = Boolean(myVote);
      const current: PublicCurrent = {
        id: currentCategory.id,
        name: currentCategory.name,
        description: currentCategory.description,
        finalists: visibleFinalists.map((f) => this.publicParticipant(f)),
        finalistsTotal: finalists.length,
        canVote,
        hasVoted,
        ...(myVote ? { myChoiceId: myVote.choiceId } : {}),
      };
      snapshot.current = current;
    }

    if (state.phase === 'FINAL.DESEMPATE') {
      const tb = this.buildPublicTiebreak(state, data, meRow);
      if (tb) snapshot.tiebreak = tb;
    }

    if (state.phase === 'FINAL.REVELADO' && currentCategory) {
      const winnersRows = this.getActiveWinners(currentCategory.id);
      const finalists = this.getBallotOrderedFinalists(currentCategory.id, state.round, data);
      const finalistIds = finalists.map((f) => f.id);
      const votes = this.getActiveVotes(currentCategory.id, state.round);
      const outcome = computeVoteOutcome(finalistIds, votes, finalistIds);
      const byId = new Map(finalists.map((f) => [f.id, f]));
      const method: WinnerMethod = winnersRows[0]?.method ?? 'votos';
      const counts: RevealedCount[] =
        method === 'unico'
          ? []
          : outcome.counts
              .map((c) => {
                const row = byId.get(c.participantId);
                return row ? { participant: this.publicParticipant(row), votes: c.votes } : null;
              })
              .filter((c): c is RevealedCount => c !== null);
      const winners = winnersRows.map((w) => this.publicParticipant(w.participant));
      const tiebreak = data.tiebreak;
      const tiebreakContenders = tiebreak
        ? tiebreak.contenders
            .map((id) => byId.get(id) ?? this.getParticipant(id))
            .filter((row): row is ParticipantRow => Boolean(row))
            .map((row) => this.publicParticipant(row))
        : undefined;
      const revealed: PublicRevealed = {
        winners,
        method,
        counts,
        ...(tiebreak && (method === 'desempate' || method === 'sorteo' || method === 'compartido')
          ? {
              tiebreak: {
                attempts: tiebreak.attempt,
                scores: tiebreak.result?.scores ?? [],
                ...(tiebreak.resolvedBy ? { resolvedBy: tiebreak.resolvedBy } : {}),
                myTeamId: meRow ? tiebreak.teams[meRow.id] ?? null : null,
                contenders: tiebreakContenders,
                teams: this.getRevealedTiebreakTeams(
                  currentCategory.id,
                  state.round,
                  tiebreak.attempt,
                  tiebreak,
                ),
              },
            }
          : {}),
      };
      snapshot.revealed = revealed;
    }

    if (state.phase === 'FIN') {
      const gallery: GalleryItem[] = [];
      for (const cat of this.getAllCategories()) {
        const winnersRows = this.getActiveWinners(cat.id);
        if (winnersRows.length === 0) continue;
        gallery.push({
          categoryId: cat.id,
          categoryName: cat.name,
          categoryDescription: cat.description,
          method: winnersRows[0].method,
          winners: winnersRows.map((w) => this.publicParticipant(w.participant)),
        });
      }
      snapshot.gallery = gallery;
    }

    if (context.isAdmin) {
      snapshot.admin = this.buildAdminSnapshot(state, data, now);
    }

    if (meRow) {
      const pending = this.db
        .prepare('SELECT 1 AS x FROM recovery_request WHERE participant_id = ?')
        .get(meRow.id);
      if (pending) snapshot.recoveryPending = true;
    }

    return snapshot;
  }

  pickBotSurveyPicks(botId: string, categoryId: string): [string, string, string] | null {
    const bot = this.getActiveParticipant(botId);
    if (!bot || bot.is_bot !== 1) return null;
    const category = this.getCategory(categoryId);
    if (!category || category.enabled !== 1) return null;
    const candidates = this.getActiveParticipants().filter(
      (p) => p.id !== botId && this.isEligibleNominee(category, p),
    );
    if (candidates.length < 3) return null;
    const shuffled = shuffle(candidates, this.rng);
    return [shuffled[0].id, shuffled[1].id, shuffled[2].id];
  }

  /* ------------------------------------------------------------------ */
  /* Exportación                                                          */
  /* ------------------------------------------------------------------ */

  buildExportJson(): Record<string, unknown> {
    const state = this.getState();
    const participants = this.getAllParticipantsForExport();
    const categories = this.getAllCategories().map((cat) => {
      const finalists = this.getActiveFinalists(cat.id).map((p) => ({
        id: p.id,
        name: p.name,
      }));
      const winners = this.getActiveWinners(cat.id).map((w) => ({
        id: w.participant.id,
        name: w.participant.name,
        method: w.method,
        round: w.round,
      }));
      const voteRows = this.db
        .prepare(
          `SELECT v.round AS round, v.choice_id AS choiceId, COUNT(*) AS votes
           FROM vote v
           JOIN participant p ON p.id = v.voter_id AND p.active = 1
           WHERE v.category_id = ? AND v.archived = 0
           GROUP BY v.round, v.choice_id
           ORDER BY v.round ASC, votes DESC`,
        )
        .all(cat.id) as Array<{ round: number; choiceId: string; votes: number }>;
      const byRound = new Map<number, Array<{ choiceId: string; votes: number }>>();
      for (const r of voteRows) {
        const list = byRound.get(r.round) ?? [];
        list.push({ choiceId: r.choiceId, votes: r.votes });
        byRound.set(r.round, list);
      }
      return {
        id: cat.id,
        name: cat.name,
        voters: cat.voters,
        nominees: cat.nominees,
        enabled: cat.enabled === 1,
        finalists,
        winners,
        voteCounts: [...byRound.entries()].map(([round, counts]) => ({ round, counts })),
      };
    });
    return {
      exportedAt: new Date(this.now()).toISOString(),
      version: state.version,
      phase: state.phase,
      currentCategoryId: state.category_id,
      currentRound: state.round,
      participants,
      categories,
      tiebreakScores: this.db
        .prepare(
          `SELECT category_id AS categoryId, round, attempt, voter_id AS voterId,
                  team_id AS teamId, taps
           FROM tiebreak_score ORDER BY category_id, round, attempt, voter_id`,
        )
        .all(),
      eventLog: this.db
        .prepare('SELECT at, actor, action, detail FROM event_log ORDER BY id ASC')
        .all(),
    };
  }

  private getAllParticipantsForExport(): Array<Record<string, unknown>> {
    const rows = this.db
      .prepare(
        `SELECT id, name, age, active, is_bot, no_phone, joined_at, photo, thumb
         FROM participant ORDER BY joined_at ASC, id ASC`,
      )
      .all() as Array<{
      id: string;
      name: string;
      age: number;
      active: number;
      is_bot: number;
      no_phone: number;
      joined_at: number;
      photo: string;
      thumb: string;
    }>;
    return rows.map((r) => ({
      id: r.id,
      name: r.name,
      age: r.age,
      active: r.active === 1,
      isBot: r.is_bot === 1,
      noPhone: r.no_phone === 1,
      joinedAt: new Date(r.joined_at).toISOString(),
    }));
  }

  buildExportCsv(): string {
    const state = this.getState();
    const rows: string[][] = [['categoria', 'estado', 'ganador', 'metodo', 'ronda', 'finalistas']];
    for (const cat of this.getAllCategories()) {
      const winners = this.getActiveWinners(cat.id);
      const finalists = this.getActiveFinalists(cat.id).map((f) => f.name);
      if (winners.length > 0) {
        for (const w of winners) {
          rows.push([
            cat.name,
            'completada',
            w.participant.name,
            w.method,
            String(w.round),
            finalists.join(' | '),
          ]);
        }
      } else {
        rows.push([
          cat.name,
          this.getActiveFinalists(cat.id).length === 0 ? 'sin finalistas' : 'pendiente',
          '',
          '',
          '',
          finalists.join(' | '),
        ]);
      }
    }
    void state;
    return `\uFEFF${rows.map((row) => row.map(csvEscape).join(',')).join('\r\n')}\r\n`;
  }
}

function csvEscape(value: string): string {
  if (/[",\r\n]/.test(value)) return `"${value.replace(/"/g, '""')}"`;
  return value;
}
