import { describe, expect, it } from 'vitest';
import {
  computeFinalists,
  computeTiebreakResult,
  computeVoteOutcome,
  mulberry32,
  scoreFraction,
  shuffle,
  type SurveyTally,
} from '../server/logic';

function tally(
  participantId: string,
  points: number,
  top1 = 0,
  top2 = 0,
): SurveyTally {
  return { participantId, points, top1, top2 };
}

describe('computeFinalists', () => {
  it('excluye a quienes tienen 0 puntos y ordena por puntos, top1 y top2', () => {
    const tallies = [
      tally('a', 6, 1, 0),
      tally('b', 6, 0, 2),
      tally('c', 11, 1, 1),
      tally('d', 0, 0, 0),
      tally('e', 6, 1, 1),
    ];
    const result = computeFinalists(tallies, 6, mulberry32(1));
    expect(result.map((r) => r.participantId)).toEqual(['c', 'e', 'a', 'b']);
    expect(result.every((r) => r.source === 'puntos')).toBe(true);
  });

  it('si hay pocos candidatos con puntos, devuelve todos', () => {
    const result = computeFinalists([tally('a', 5, 1), tally('b', 3, 0, 1)], 6);
    expect(result.map((r) => r.participantId)).toEqual(['a', 'b']);
  });

  it('respeta finalistsCount y sortea si hay empate en el corte', () => {
    const tallies = [
      ...Array.from({ length: 5 }, (_, i) => tally(`top-${i}`, 50 - i * 5, 5 - i, 1)),
      tally('tie-1', 10, 1, 1),
      tally('tie-2', 10, 1, 1),
      tally('tie-3', 10, 1, 1),
    ];
    // Con finalistsCount 6: 5 mejores + 1 de los 3 empatados (nunca 8).
    const result = computeFinalists(tallies, 6, mulberry32(2));
    expect(result).toHaveLength(6);
    for (let i = 0; i < 5; i += 1) {
      expect(result.map((r) => r.participantId)).toContain(`top-${i}`);
    }
    const drawn = result.filter((r) => r.participantId.startsWith('tie-'));
    expect(drawn).toHaveLength(1);
    expect(drawn[0].source).toBe('sorteo');
  });

  it('si los empatados en el corte superan los cupos, sortea solo los cupos restantes', () => {
    const tallies = [
      tally('clear-1', 50, 5),
      tally('clear-2', 45, 4),
      tally('clear-3', 40, 3),
      tally('clear-4', 35, 2),
      tally('clear-5', 30, 1),
      tally('tie-1', 10, 1, 1),
      tally('tie-2', 10, 1, 1),
      tally('tie-3', 10, 1, 1),
      tally('tie-4', 10, 1, 1),
    ];
    const result = computeFinalists(tallies, 6, mulberry32(99));
    expect(result).toHaveLength(6);
    const picked = result.map((r) => r.participantId);
    for (const id of ['clear-1', 'clear-2', 'clear-3', 'clear-4', 'clear-5']) {
      expect(picked).toContain(id);
    }
    const drawn = result.filter((r) => r.participantId.startsWith('tie-'));
    expect(drawn).toHaveLength(1);
    expect(drawn[0].source).toBe('sorteo');
  });

  it('respeta el máximo de 8 aunque finalistsCount sea 8', () => {
    const tallies = Array.from({ length: 12 }, (_, i) => tally(`p-${i}`, 20 - i));
    const result = computeFinalists(tallies, 8, mulberry32(5));
    expect(result).toHaveLength(8);
  });

  it('con finalistsCount 6 y dos empatados en el corte, toma solo uno (6 finalistas)', () => {
    const tallies = [
      tally('a', 50),
      tally('b', 45),
      tally('c', 40),
      tally('d', 35),
      tally('e', 30),
      tally('t1', 10),
      tally('t2', 10),
    ];
    const result = computeFinalists(tallies, 6, mulberry32(3));
    expect(result).toHaveLength(6);
    const tied = result.filter((r) => r.participantId.startsWith('t'));
    expect(tied).toHaveLength(1);
    expect(tied[0].source).toBe('sorteo');
    expect(result.filter((r) => !r.participantId.startsWith('t')).every((r) => r.source === 'puntos')).toBe(true);
  });

  it('un empate en el primer puesto con finalistsCount 1 se resuelve por sorteo', () => {
    const tallies = [
      tally('a', 20, 4),
      tally('b', 20, 4),
      tally('c', 15, 3),
    ];
    const result = computeFinalists(tallies, 1, mulberry32(4));
    expect(result).toHaveLength(1);
    expect(['a', 'b']).toContain(result[0].participantId);
    expect(result[0].source).toBe('sorteo');
  });

  it('sin puntos no hay finalistas', () => {
    expect(computeFinalists([tally('a', 0)], 6)).toEqual([]);
    expect(computeFinalists([], 6)).toEqual([]);
  });
});

describe('computeVoteOutcome', () => {
  const finalists = ['a', 'b', 'c'];

  it('detecta ganador único y ordena conteos', () => {
    const votes = [
      { voterId: 'v1', choiceId: 'a' },
      { voterId: 'v2', choiceId: 'a' },
      { voterId: 'v3', choiceId: 'b' },
    ];
    const out = computeVoteOutcome(finalists, votes);
    expect(out.outcome).toBe('unique');
    expect(out.topIds).toEqual(['a']);
    expect(out.totalVotes).toBe(3);
    expect(out.counts).toEqual([
      { participantId: 'a', votes: 2 },
      { participantId: 'b', votes: 1 },
      { participantId: 'c', votes: 0 },
    ]);
  });

  it('detecta empate en el primer lugar', () => {
    const votes = [
      { voterId: 'v1', choiceId: 'a' },
      { voterId: 'v2', choiceId: 'b' },
      { voterId: 'v3', choiceId: 'c' },
    ];
    const out = computeVoteOutcome(finalists, votes);
    expect(out.outcome).toBe('tie');
    expect(new Set(out.topIds)).toEqual(new Set(['a', 'b', 'c']));
  });

  it('sin votos es empty y no hay topIds', () => {
    const out = computeVoteOutcome(finalists, []);
    expect(out.outcome).toBe('empty');
    expect(out.topIds).toEqual([]);
    expect(out.totalVotes).toBe(0);
    expect(out.counts.every((c) => c.votes === 0)).toBe(true);
  });

  it('ignora votos a opciones que no son finalistas', () => {
    const out = computeVoteOutcome(finalists, [{ voterId: 'v1', choiceId: 'z' }]);
    expect(out.outcome).toBe('empty');
  });
});

describe('desempate por toques', () => {
  it('puntaje = toques totales / miembros conectados al empezar', () => {
    const result = computeTiebreakResult(['a', 'b'], { a: 2, b: 4 }, { a: 5, b: 8 });
    expect(result.tied).toBe(false);
    expect(result.leaderIds).toEqual(['a']);
    expect(result.scores[0]).toMatchObject({ finalistId: 'a', taps: 5, base: 2 });
    expect(result.scores[0].score).toBeCloseTo(2.5);
    expect(result.scores[1]).toMatchObject({ finalistId: 'b', taps: 8, base: 4 });
    expect(result.scores[1].score).toBeCloseTo(2);
  });

  it('compara fracciones con exactitud (evita errores de coma flotante)', () => {
    const result = computeTiebreakResult(['a', 'b'], { a: 3, b: 7 }, { a: 2, b: 4 });
    // 2/3 = 0.666... vs 4/7 = 0.571..., gana a
    expect(result.leaderIds).toEqual(['a']);
    const tied = computeTiebreakResult(['a', 'b'], { a: 3, b: 6 }, { a: 2, b: 4 });
    expect(tied.tied).toBe(true);
    expect(tied.leaderIds).toEqual(['a', 'b']);
  });

  it('funciona con 3 empatados y detecta empate triple', () => {
    const result = computeTiebreakResult(
      ['a', 'b', 'c'],
      { a: 2, b: 3, c: 4 },
      { a: 4, b: 6, c: 8 },
    );
    expect(result.tied).toBe(true);
    expect(result.leaderIds).toEqual(['a', 'b', 'c']);
  });

  it('un equipo sin miembros conectados al empezar no puede ganar (base 0 => 0)', () => {
    const result = computeTiebreakResult(['a', 'b'], { a: 0, b: 2 }, { a: 999, b: 0 });
    expect(result.scores.find((s) => s.finalistId === 'a')?.score).toBe(0);
    expect(result.tied).toBe(true);
    expect(result.leaderIds).toEqual(['a', 'b']);
  });

  it('todos con cero toques es empate', () => {
    const result = computeTiebreakResult(['a', 'b'], { a: 2, b: 2 }, {});
    expect(result.tied).toBe(true);
    expect(result.leaderIds).toEqual(['a', 'b']);
  });
});

describe('utilidades', () => {
  it('shuffle es una permutación determinista con el mismo RNG', () => {
    const items = ['a', 'b', 'c', 'd', 'e'];
    const a = shuffle(items, mulberry32(7));
    const b = shuffle(items, mulberry32(7));
    expect(a).toEqual(b);
    expect([...a].sort()).toEqual([...items].sort());
    expect(a).not.toEqual(items);
  });

  it('scoreFraction normaliza base 0', () => {
    expect(scoreFraction(10, 0)).toEqual({ numerator: 0, denominator: 1 });
    expect(scoreFraction(10, 5)).toEqual({ numerator: 10, denominator: 5 });
  });
});
