export const PHASES = [
  'LOBBY',
  'ENCUESTA',
  'REVISION',
  'FINAL.PRESENTACION',
  'FINAL.VOTANDO',
  'FINAL.CERRADA',
  'FINAL.DESEMPATE',
  'FINAL.REVELADO',
  'FIN',
] as const;

export type Phase = (typeof PHASES)[number];

export const FINAL_PHASES: readonly Phase[] = [
  'FINAL.PRESENTACION',
  'FINAL.VOTANDO',
  'FINAL.CERRADA',
  'FINAL.DESEMPATE',
  'FINAL.REVELADO',
];

export const VOTER_GROUPS = ['todos', 'jovenes', 'mayores'] as const;
export type VoterGroup = (typeof VOTER_GROUPS)[number];

export const NOMINEE_RULES = ['todos', 'grupo'] as const;
export type NomineesRule = (typeof NOMINEE_RULES)[number];

export const TIEBREAK_STATUSES = [
  'ready',
  'countdown',
  'active',
  'finished',
  'roulette',
  'resolved',
] as const;
export type TiebreakStatus = (typeof TIEBREAK_STATUSES)[number];

export const WINNER_METHODS = ['unico', 'votos', 'desempate', 'sorteo', 'compartido'] as const;
export type WinnerMethod = (typeof WINNER_METHODS)[number];

export const TIEBREAK_RESOLUTIONS = ['taps', 'lot', 'shared'] as const;
export type TiebreakResolution = (typeof TIEBREAK_RESOLUTIONS)[number];

export const SURVEY_POINTS = [5, 3, 1] as const;
export const DEFAULT_FINALISTS_COUNT = 6;
export const MAX_FINALISTS = 8;
export const MIN_FINALISTS_COUNT = 1;
export const YOUNG_MAX_AGE = 25;
export const COUNTDOWN_MS = 3000;
export const TAP_WINDOW_MS = 10000;
export const ROULETTE_MS = 3000;
export const TAP_BATCH_MS = 200;
export const MAX_TAPS_PER_SECOND = 15;
export const MAX_TAPS_PER_BATCH = 5;
export const MAX_TIEBREAK_ATTEMPTS = 2;
export const MAX_ACTIVE_PARTICIPANTS = 200;

/** Reacciones rápidas que se lanzan en vivo durante las esperas. */
export const REACTION_EMOJIS = ['😂', '❤️', '🔥', '👏', '😮', '🎉'] as const;
export type ReactionEmoji = (typeof REACTION_EMOJIS)[number];
export const REACTION_LABELS: Record<ReactionEmoji, string> = {
  '😂': 'Risa',
  '❤️': 'Amor',
  '🔥': 'Fuego',
  '👏': 'Aplausos',
  '😮': 'Sorpresa',
  '🎉': 'Fiesta',
};
export const REACTION_DURATION_MS = 1150;
export const REACTION_COOLDOWN_MS = 350;
/** Duración del suspenso antes de mostrar al ganador (redoble → tatán). */
export const REVEAL_SUSPENSE_MS = 2200;

export const PARTICIPANT_COOKIE = 'vot_token';
export const ADMIN_COOKIE = 'vot_admin';
export const ADMIN_SESSION_MS = 24 * 60 * 60 * 1000;
export const PARTICIPANT_COOKIE_MS = 60 * 24 * 60 * 60 * 1000;

export const PHASE_LABELS: Record<Phase, string> = {
  LOBBY: 'Lobby',
  ENCUESTA: 'Encuesta',
  REVISION: 'Revisión',
  'FINAL.PRESENTACION': 'Presentación',
  'FINAL.VOTANDO': 'Votación final',
  'FINAL.CERRADA': 'Votación cerrada',
  'FINAL.DESEMPATE': 'Desempate',
  'FINAL.REVELADO': 'Revelación',
  FIN: 'Final',
};

export const PHASE_DESCRIPTIONS: Record<Phase, string> = {
  LOBBY: 'Los participantes se registran y esperan en la sala.',
  ENCUESTA: 'Cada participante elige su top 3 en cada categoría.',
  REVISION: 'Revisa y ajusta finalistas antes de empezar la premiación.',
  'FINAL.PRESENTACION': 'Se presenta la categoría y sus finalistas.',
  'FINAL.VOTANDO': 'El grupo permitido vota en secreto.',
  'FINAL.CERRADA': 'Votación cerrada. Revela el ganador o inicia el desempate.',
  'FINAL.DESEMPATE': 'Batalla de toques entre los equipos de los finalistas empatados.',
  'FINAL.REVELADO': 'Ganador, conteo y celebración.',
  FIN: 'Galería de ganadores y exportación.',
};

export const VOTER_GROUP_LABELS: Record<VoterGroup, string> = {
  todos: 'Todos',
  jovenes: 'Jóvenes (25 o menos)',
  mayores: 'Mayores (26 o más)',
};

export const VOTER_GROUP_SHORT_LABELS: Record<VoterGroup, string> = {
  todos: 'Todos',
  jovenes: 'Jóvenes ≤25',
  mayores: 'Mayores ≥26',
};

export const NOMINEE_RULE_LABELS: Record<NomineesRule, string> = {
  todos: 'Cualquiera puede ser nominado',
  grupo: 'Solo los del grupo de la categoría',
};

export const WINNER_METHOD_LABELS: Record<WinnerMethod, string> = {
  unico: 'Único nominado',
  votos: 'Voto del grupo',
  desempate: 'Desempate por toques',
  sorteo: 'Sorteo',
  compartido: 'Ganadores compartidos',
};

export const TIEBREAK_RESOLUTION_LABELS: Record<TiebreakResolution, string> = {
  taps: 'Toques',
  lot: 'Sorteo',
  shared: 'Compartido',
};

export function voterGroupForAge(age: number): 'jovenes' | 'mayores' {
  return age <= YOUNG_MAX_AGE ? 'jovenes' : 'mayores';
}

export function isAgeInVoterGroup(age: number, group: VoterGroup): boolean {
  if (group === 'todos') return true;
  return voterGroupForAge(age) === group;
}

export function pointsForRank(rank: 1 | 2 | 3): number {
  return SURVEY_POINTS[rank - 1];
}

export function formatPoints(rank: 0 | 1 | 2): 5 | 3 | 1 {
  return SURVEY_POINTS[rank];
}

export function phaseIsFinal(phase: Phase): boolean {
  return FINAL_PHASES.includes(phase);
}
