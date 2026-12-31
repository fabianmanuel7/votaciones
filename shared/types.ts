import type {
  NomineesRule,
  Phase,
  ReactionEmoji,
  TiebreakResolution,
  TiebreakStatus,
  VoterGroup,
  WinnerMethod,
} from './constants';

export interface PublicParticipant {
  id: string;
  name: string;
  photo: string;
  thumb: string;
  joinedAt: number;
  /** Marca de “nuevo” para quien llegó con la encuesta ya abierta. */
  isNew?: boolean;
  /** URL del cántico de victoria si el participante grabó o subió una nota de voz. */
  victoryAudio?: string;
  /** URL de la frase corta (~1,5 s) que suena al revelar al finalista. */
  introAudio?: string;
}

export type SurveyPicks = [string, string, string];

export interface Me {
  id: string;
  name: string;
  age: number;
  photo: string;
  thumb: string;
  joinedAt: number;
  surveySubmittedCount: number;
  surveySubmittedCategoryIds: string[];
  /** Solo es true/false durante FINAL.VOTANDO; null en otras fases. */
  canVoteCurrent: boolean | null;
  hasVotedCurrent: boolean;
}

export interface PublicSurvey {
  startedAt: number;
  totalCategories: number;
  /** Categorías enviadas por mí. */
  submittedCount: number;
  submittedCategoryIds: string[];
  picks: Record<string, SurveyPicks>;
  completedCount: number;
  totalActive: number;
  newSince: number;
}

export interface PublicCategory {
  id: string;
  name: string;
  description: string;
}

export interface PublicCurrent {
  id: string;
  name: string;
  description: string;
  /** En FINAL.PRESENTACION solo incluye los finalistas ya revelados por el admin. */
  finalists: PublicParticipant[];
  /** Total de finalistas de la categoría (para la presentación progresiva). */
  finalistsTotal?: number;
  canVote: boolean;
  hasVoted: boolean;
  /** Solo la elección propia del participante autenticado; nunca se envía la de otros. */
  myChoiceId?: string | null;
}

export interface TiebreakScoreRow {
  finalistId: string;
  taps: number;
  base: number;
  score: number;
}

export interface TiebreakResult {
  scores: TiebreakScoreRow[];
  tied: boolean;
  leaderIds: string[];
}

export interface PublicTiebreakTeam {
  /** Solo el finalista que encabeza el equipo. Los miembros son privados. */
  finalistId: string;
}

export interface PublicTiebreak {
  attempt: number;
  maxAttempts: number;
  status: TiebreakStatus;
  contenders: PublicParticipant[];
  teams: PublicTiebreakTeam[];
  /** Integrantes visibles por equipo (foto y nombre) para mostrar la alineación. */
  rosters?: Record<string, PublicParticipant[]>;
  myTeamId: string | null;
  /** Si esta persona puede sumarse a un equipo (solo quien vota en la categoría). */
  canJoin?: boolean;
  launchAt?: number;
  startAt?: number;
  endAt?: number;
  rouletteEndsAt?: number;
  result?: TiebreakResult;
  resolvedBy?: TiebreakResolution;
  winnerIds?: string[];
}

export interface RevealedCount {
  participant: PublicParticipant;
  votes: number;
}

export interface RevealedTiebreakContributor {
  participant: PublicParticipant;
  taps: number;
}

export interface RevealedTiebreakTeam {
  finalistId: string;
  players: RevealedTiebreakContributor[];
}

export interface PublicRevealed {
  winners: PublicParticipant[];
  method: WinnerMethod;
  counts: RevealedCount[];
  tiebreak?: {
    attempts: number;
    scores: TiebreakScoreRow[];
    resolvedBy?: TiebreakResolution;
    myTeamId?: string | null;
    contenders?: PublicParticipant[];
    teams?: RevealedTiebreakTeam[];
  };
}

export interface ReactionEvent {
  id: string;
  emoji: ReactionEmoji;
  participantId: string;
  participantName: string;
  participantPhoto: string;
  sentAt: number;
}

export interface GalleryItem {
  categoryId: string;
  categoryName: string;
  categoryDescription?: string;
  method: WinnerMethod;
  winners: PublicParticipant[];
}

export interface Snapshot {
  version: number;
  serverTime: number;
  phase: Phase;
  round: number;
  categoryId: string | null;
  me: Me | null;
  participants: PublicParticipant[];
  categories: PublicCategory[];
  survey?: PublicSurvey;
  current?: PublicCurrent;
  tiebreak?: PublicTiebreak;
  revealed?: PublicRevealed;
  gallery?: GalleryItem[];
  isAdmin: boolean;
  admin?: AdminSnapshot;
  recoveryPending?: boolean;
}

/* ------------------------------------------------------------------ */
/* Panel de administración                                             */
/* ------------------------------------------------------------------ */

export interface AdminParticipant {
  id: string;
  name: string;
  age: number;
  photo: string;
  thumb: string;
  joinedAt: number;
  active: boolean;
  isBot: boolean;
  /** Agregada por el administrador: se puede nominar y votar por ella, pero no vota. */
  noPhone: boolean;
  connected: boolean;
  isNew: boolean;
  surveySubmittedCount: number;
  surveyComplete: boolean;
  canVoteCurrent: boolean | null;
  hasVotedCurrent: boolean;
  recoveryPending: boolean;
}

export type AdminCategoryStatus =
  | 'completed'
  | 'current'
  | 'pending'
  | 'no_finalists'
  | 'disabled';

export interface AdminCategory {
  id: string;
  name: string;
  description: string;
  voters: VoterGroup;
  nominees: NomineesRule;
  position: number;
  finalistsCount: number;
  enabled: boolean;
  finalists: PublicParticipant[];
  activeWinnerIds: string[];
  status: AdminCategoryStatus;
}

export interface AdminTiebreakTeam {
  finalistId: string;
  memberIds: string[];
  connectedCount: number;
  baseCount: number;
}

export interface AdminTiebreak {
  attempt: number;
  maxAttempts: number;
  status: TiebreakStatus;
  contenders: PublicParticipant[];
  teams: AdminTiebreakTeam[];
  result?: TiebreakResult;
  resolvedBy?: TiebreakResolution;
  winnerIds?: string[];
  launchAt?: number;
  startAt?: number;
  endAt?: number;
  rouletteEndsAt?: number;
}

export interface AdminRecoveryRequest {
  participantId: string;
  name: string;
  photo: string;
  requestedAt: number;
}

export interface AdminNetworkAddress {
  name: string;
  address: string;
}

export interface AdminSnapshot {
  participants: AdminParticipant[];
  categories: AdminCategory[];
  surveyStats: {
    completed: number;
    totalActive: number;
    totalCategories: number;
  };
  voting?: {
    categoryId: string;
    round: number;
    eligibleCount: number;
    votedCount: number;
    eligibleIds: string[];
    votedIds: string[];
    missingIds: string[];
  };
  closedOutcome?: 'unique' | 'tie' | 'empty';
  tiebreak?: AdminTiebreak;
  pendingRecovery: AdminRecoveryRequest[];
  network: {
    addresses: AdminNetworkAddress[];
    port: number;
    /** URL pública del túnel Cloudflare si está activo. */
    publicUrl?: string;
  };
  testMode: boolean;
  pendingCategoryIds: string[];
  completedCategoryIds: string[];
}

/* ------------------------------------------------------------------ */
/* Protocolo de tiempo real                                            */
/* ------------------------------------------------------------------ */

export interface TiebreakProgress {
  categoryId: string;
  round: number;
  attempt: number;
  status: TiebreakStatus;
  result?: TiebreakResult;
  serverTime: number;
}

export type AdminCommand =
  | { type: 'phase:start_survey'; expectedVersion: number }
  | { type: 'phase:close_survey'; expectedVersion: number }
  | { type: 'phase:start_awards'; expectedVersion: number }
  | { type: 'final:reveal_next_finalist'; expectedVersion: number }
  | { type: 'final:open_voting'; expectedVersion: number }
  | { type: 'final:close_voting'; expectedVersion: number }
  | { type: 'final:reveal'; expectedVersion: number }
  | { type: 'final:next_category'; expectedVersion: number }
  | { type: 'final:go_category'; expectedVersion: number; categoryId: string }
  | { type: 'final:start_tiebreak'; expectedVersion: number }
  | { type: 'tiebreak:launch'; expectedVersion: number }
  | { type: 'tiebreak:repeat'; expectedVersion: number }
  | { type: 'tiebreak:roulette'; expectedVersion: number }
  | { type: 'tiebreak:shared'; expectedVersion: number }
  | { type: 'back:lobby'; expectedVersion: number }
  | { type: 'back:reopen_survey'; expectedVersion: number }
  | { type: 'back:reopen_voting'; expectedVersion: number }
  | { type: 'back:cancel_voting'; expectedVersion: number }
  | { type: 'back:repeat_category'; expectedVersion: number }
  | { type: 'participant:rename'; expectedVersion: number; participantId: string; name: string }
  | { type: 'participant:remove'; expectedVersion: number; participantId: string }
  | { type: 'participant:restore'; expectedVersion: number; participantId: string }
  | { type: 'participant:update_age'; expectedVersion: number; participantId: string; age: number }
  | { type: 'recovery:approve'; expectedVersion: number; participantId: string }
  | { type: 'recovery:dismiss'; expectedVersion: number; participantId: string }
  | {
      type: 'category:add';
      expectedVersion: number;
      name: string;
      description?: string;
      voters: VoterGroup;
      nominees: NomineesRule;
      finalistsCount: number;
    }
  | {
      type: 'category:update';
      expectedVersion: number;
      categoryId: string;
      name: string;
      description?: string;
      voters: VoterGroup;
      nominees: NomineesRule;
      finalistsCount: number;
      enabled: boolean;
    }
  | { type: 'category:delete'; expectedVersion: number; categoryId: string }
  | {
      type: 'category:move';
      expectedVersion: number;
      categoryId: string;
      direction: 'up' | 'down';
    }
  | {
      type: 'category:place';
      expectedVersion: number;
      categoryId: string;
      /** null = al final. */
      beforeCategoryId: string | null;
    }
  | {
      type: 'finalists:set';
      expectedVersion: number;
      categoryId: string;
      participantIds: string[];
    }
  | { type: 'test:create_bots'; expectedVersion: number; count: number }
  | { type: 'test:delete_bots'; expectedVersion: number }
  | { type: 'test:force_tie'; expectedVersion: number }
  | { type: 'admin:wipe_all'; expectedVersion: number };

export type Ack<T extends object = Record<never, never>> =
  | ({ ok: true } & T)
  | { ok: false; code: string; message: string };

export interface HelloPayload {
  token?: string | null;
  adminToken?: string | null;
}

export interface RegisterResponse {
  participantId: string;
  token: string;
}

export interface AdminLoginResponse {
  token: string;
  expiresAt: number;
}
