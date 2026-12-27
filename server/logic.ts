import { MAX_FINALISTS } from '../shared/constants';
import type { TiebreakResult, TiebreakScoreRow } from '../shared/types';

export type Rng = () => number;

export function shuffle<T>(items: readonly T[], rng: Rng = Math.random): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export interface SurveyTally {
  participantId: string;
  points: number;
  top1: number;
  top2: number;
}

export interface FinalistSelection {
  participantId: string;
  source: 'puntos' | 'sorteo';
}

export function compareTally(a: SurveyTally, b: SurveyTally): number {
  if (a.points !== b.points) return b.points - a.points;
  if (a.top1 !== b.top1) return b.top1 - a.top1;
  if (a.top2 !== b.top2) return b.top2 - a.top2;
  return a.participantId.localeCompare(b.participantId);
}

export function sameTallyKey(a: SurveyTally, b: SurveyTally): boolean {
  return a.points === b.points && a.top1 === b.top1 && a.top2 === b.top2;
}

/**
 * Reglas de finalistas:
 * 1. Ordenar por puntos, luego cantidad de top 1 y luego de top 2.
 * 2. Tomar los primeros `finalistsCount` con al menos 1 punto.
 * 3. Si hay empate en el corte, incluir a todos los empatados hasta un máximo de 8.
 * 4. Si aun así sobran, sortear entre los empatados para llenar los cupos restantes.
 */
export function computeFinalists(
  tallies: readonly SurveyTally[],
  finalistsCount: number,
  rng: Rng = Math.random,
): FinalistSelection[] {
  const eligible = tallies
    .filter((t) => t.points > 0)
    .sort(compareTally);

  if (eligible.length === 0) return [];

  const baseCount = Math.max(1, Math.min(finalistsCount, MAX_FINALISTS));
  if (eligible.length <= baseCount) {
    return eligible.map((t) => ({ participantId: t.participantId, source: 'puntos' as const }));
  }

  const cutoff = eligible[baseCount - 1];
  const better: SurveyTally[] = [];
  const tied: SurveyTally[] = [];
  for (const tally of eligible) {
    if (sameTallyKey(tally, cutoff)) {
      tied.push(tally);
    } else if (compareTally(tally, cutoff) < 0) {
      better.push(tally);
    }
  }

  const slots = Math.max(0, MAX_FINALISTS - better.length);
  const orderedTied = shuffle(tied, rng);
  const takenTied = orderedTied.slice(0, Math.min(tied.length, slots));
  const drawn = takenTied.length < tied.length;

  return [
    ...better.map((t) => ({ participantId: t.participantId, source: 'puntos' as const })),
    ...takenTied.map((t) => ({
      participantId: t.participantId,
      source: drawn ? ('sorteo' as const) : ('puntos' as const),
    })),
  ];
}

export interface VoteRecord {
  voterId: string;
  choiceId: string;
}

export interface VoteOutcome {
  counts: Array<{ participantId: string; votes: number }>;
  totalVotes: number;
  /** Finalistas con la mayor cantidad de votos (solo si hay votos). */
  topIds: string[];
  outcome: 'empty' | 'tie' | 'unique';
}

export function computeVoteOutcome(
  finalistIds: readonly string[],
  votes: readonly VoteRecord[],
  order: readonly string[] = finalistIds,
): VoteOutcome {
  const orderIndex = new Map(order.map((id, index) => [id, index]));
  const countMap = new Map<string, number>();
  for (const id of finalistIds) countMap.set(id, 0);
  for (const vote of votes) {
    if (!countMap.has(vote.choiceId)) continue;
    countMap.set(vote.choiceId, (countMap.get(vote.choiceId) ?? 0) + 1);
  }

  const counts = [...countMap.entries()]
    .map(([participantId, votesCount]) => ({ participantId, votes: votesCount }))
    .sort((a, b) => {
      if (a.votes !== b.votes) return b.votes - a.votes;
      return (orderIndex.get(a.participantId) ?? 0) - (orderIndex.get(b.participantId) ?? 0);
    });

  const totalVotes = votes.filter((v) => countMap.has(v.choiceId)).length;
  if (totalVotes === 0) {
    return { counts, totalVotes: 0, topIds: [], outcome: 'empty' };
  }

  const maxVotes = Math.max(...counts.map((c) => c.votes));
  const topIds = counts.filter((c) => c.votes === maxVotes).map((c) => c.participantId);
  return {
    counts,
    totalVotes,
    topIds,
    outcome: topIds.length === 1 ? 'unique' : 'tie',
  };
}

export interface Rational {
  numerator: number;
  denominator: number;
}

/** Convierte toques/base en una fracción comparable. Base 0 equivale a 0. */
export function scoreFraction(taps: number, base: number): Rational {
  if (base <= 0 || taps <= 0) return { numerator: 0, denominator: 1 };
  return { numerator: taps, denominator: base };
}

export function compareFractions(a: Rational, b: Rational): number {
  const left = a.numerator * b.denominator;
  const right = b.numerator * a.denominator;
  if (left === right) return 0;
  return left > right ? 1 : -1;
}

export function computeTiebreakResult(
  contenders: readonly string[],
  baseCounts: Readonly<Record<string, number>>,
  tapsByTeam: Readonly<Record<string, number>>,
): TiebreakResult {
  const rows: TiebreakScoreRow[] = contenders.map((finalistId) => {
    const base = Math.max(0, baseCounts[finalistId] ?? 0);
    const taps = Math.max(0, tapsByTeam[finalistId] ?? 0);
    const fraction = scoreFraction(taps, base);
    return {
      finalistId,
      taps,
      base,
      score: fraction.numerator / fraction.denominator,
    };
  });

  const sorted = [...rows].sort((a, b) => {
    const cmp = compareFractions(
      scoreFraction(b.taps, b.base),
      scoreFraction(a.taps, a.base),
    );
    if (cmp !== 0) return cmp;
    if (a.taps !== b.taps) return b.taps - a.taps;
    return contenders.indexOf(a.finalistId) - contenders.indexOf(b.finalistId);
  });

  const best = scoreFraction(sorted[0].taps, sorted[0].base);
  // Mantiene el orden de los contendores para que el resultado sea determinista.
  const leaderIds = rows
    .filter((row) => compareFractions(scoreFraction(row.taps, row.base), best) === 0)
    .map((row) => row.finalistId);

  return {
    scores: sorted,
    tied: leaderIds.length !== 1,
    leaderIds,
  };
}

/** Saca un elemento al azar de una lista no vacía. */
export function pickRandom<T>(items: readonly T[], rng: Rng = Math.random): T {
  if (items.length === 0) throw new Error('No hay elementos para sortear');
  const index = Math.min(items.length - 1, Math.max(0, Math.floor(rng() * items.length)));
  return items[index];
}

/** RNG determinista para pruebas. */
export function mulberry32(seed: number): Rng {
  let state = seed >>> 0;
  return () => {
    state += 0x6d2b79f5;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
