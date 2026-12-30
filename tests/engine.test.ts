import { existsSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { AdminSnapshot, Snapshot } from '../shared/types';
import { BotManager } from '../server/bots';
import type { SeedCategory } from '../server/db';
import { EngineError, GameEngine } from '../server/engine';
import {
  addParticipant,
  TEST_SEED,
  admin,
  createTestEnv,
  jpeg,
  sleep,
  startSurvey,
  waitFor,
  type TestConfigOptions,
} from './helpers';

interface Ctx {
  engine: GameEngine;
  env: ReturnType<typeof createTestEnv>;
  cleanup: () => void;
}

const cleanups: Array<() => void> = [];

afterEach(() => {
  while (cleanups.length > 0) {
    const fn = cleanups.pop();
    try {
      fn?.();
    } catch {
      /* ignore */
    }
  }
});

function setup(
  seed: SeedCategory[],
  options: TestConfigOptions = {},
  engineOptions: ConstructorParameters<typeof GameEngine>[2] = {},
): Ctx {
  const env = createTestEnv({ seed, ...options });
  const engine = new GameEngine(env.config, undefined, engineOptions);
  const cleanup = () => {
    engine.dispose();
    try {
      engine.db.close();
    } catch {
      /* ignore */
    }
    env.cleanup();
  };
  cleanups.push(cleanup);
  return { engine, env, cleanup };
}

const FLOW_SEED: SeedCategory[] = [
  {
    id: 'cat-todos',
    name: 'Categoría todos',
    voters: 'todos',
    nominees: 'todos',
    position: 1,
    finalistsCount: 2,
    enabled: true,
  },
];

function adminSnapshot(engine: GameEngine): AdminSnapshot {
  const snap = engine.buildSnapshot({ isAdmin: true });
  if (!snap.admin) throw new Error('Sin snapshot admin');
  return snap.admin;
}

function participantSnapshot(engine: GameEngine, participantId: string): Snapshot {
  return engine.buildSnapshot({ participantId, isAdmin: false });
}

function expectEngineError(fn: () => unknown, code: string): void {
  try {
    fn();
  } catch (err) {
    expect(err).toBeInstanceOf(EngineError);
    expect((err as EngineError).code).toBe(code);
    return;
  }
  throw new Error(`Se esperaba error ${code}`);
}

describe('registro, sesión y administración de participantes', () => {
  it('registra con foto, valida nombre único, edad y JPEG', () => {
    const { engine } = setup(FLOW_SEED);
    const ana = addParticipant(engine, 'Ana', 20);
    expect(engine.authenticateParticipantToken(ana.token)?.id).toBe(ana.id);

    expectEngineError(() => addParticipant(engine, 'ana', 22), 'NAME_TAKEN');
    expectEngineError(
      () =>
        engine.registerParticipant({
          name: 'Beto',
          age: 0,
          photo: jpeg('a'),
          thumb: jpeg('b'),
        }),
      'INVALID_AGE',
    );
    expectEngineError(
      () =>
        engine.registerParticipant({
          name: 'Beto',
          age: 22,
          photo: Buffer.from('no-es-jpeg'),
          thumb: jpeg('b'),
        }),
      'INVALID_PHOTO',
    );
    expectEngineError(
      () =>
        engine.registerParticipant({
          name: 'Beto',
          age: 22,
          photo: Buffer.alloc(0),
          thumb: Buffer.alloc(0),
        }),
      'PHOTO_REQUIRED',
    );

    const info = engine.getPhotoInfo(ana.id, 'photo');
    expect(info?.contentType).toBe('image/jpeg');
    expect(info && existsSync(info.absolutePath)).toBe(true);
    expect(engine.getPhotoInfo(ana.id, 'thumb')?.absolutePath).not.toBe(info?.absolutePath);

    const snap = participantSnapshot(engine, ana.id);
    expect(snap.me?.name).toBe('Ana');
    expect(snap.me?.age).toBe(20);
    expect('age' in snap.participants[0]).toBe(false);
    expect('isBot' in snap.participants[0]).toBe(false);
    expect(snap.admin).toBeUndefined();
  });

  it('renombrar, corregir edad, quitar y recuperar conserva la sesión y unicidad', () => {
    const { engine } = setup(FLOW_SEED);
    const ana = addParticipant(engine, 'Ana', 20);
    const beto = addParticipant(engine, 'Beto', 22);

    admin(engine, { type: 'participant:rename', participantId: ana.id, name: 'Ana María' });
    expect(engine.authenticateParticipantToken(ana.token)?.name).toBe('Ana María');
    expectEngineError(
      () => admin(engine, { type: 'participant:rename', participantId: beto.id, name: 'ana maría' }),
      'NAME_TAKEN',
    );

    admin(engine, { type: 'participant:update_age', participantId: ana.id, age: 26 });
    expect(participantSnapshot(engine, ana.id).me?.age).toBe(26);
    expectEngineError(
      () => admin(engine, { type: 'participant:update_age', participantId: ana.id, age: 1.5 }),
      'INVALID_AGE',
    );

    admin(engine, { type: 'participant:remove', participantId: ana.id });
    expect(engine.authenticateParticipantToken(ana.token)).toBeUndefined();
    expect(participantSnapshot(engine, ana.id).me).toBeNull();
    expect(participantSnapshot(engine, beto.id).participants.map((p) => p.name)).toEqual(['Beto']);

    // mientras Ana está fuera, Beto puede usar su nombre
    admin(engine, { type: 'participant:rename', participantId: beto.id, name: 'Ana María' });
    expectEngineError(
      () => admin(engine, { type: 'participant:restore', participantId: ana.id }),
      'NAME_TAKEN',
    );
    admin(engine, { type: 'participant:rename', participantId: beto.id, name: 'Beto' });
    admin(engine, { type: 'participant:restore', participantId: ana.id });
    expect(engine.authenticateParticipantToken(ana.token)?.name).toBe('Ana María');
  });

  it('recuperación: solicitud, aprobación, rechazo y token anterior invalidado', () => {
    const { engine } = setup(FLOW_SEED);
    const ana = addParticipant(engine, 'Ana', 20);
    addParticipant(engine, 'Beto', 22);
    addParticipant(engine, 'Carla', 30);

    expectEngineError(() => engine.requestRecovery('Nadie'), 'NOT_FOUND');
    const req = engine.requestRecovery('ana');
    expect(req.participantId).toBe(ana.id);
    expect(adminSnapshot(engine).pendingRecovery.map((r) => r.name)).toEqual(['Ana']);
    const version = engine.getVersion();
    // repetir solicitud pendiente no cambia la versión
    engine.requestRecovery('ANA');
    expect(engine.getVersion()).toBe(version);

    admin(engine, { type: 'recovery:dismiss', participantId: ana.id });
    expect(adminSnapshot(engine).pendingRecovery).toHaveLength(0);

    engine.requestRecovery('Ana');
    const result = engine.approveRecovery(ana.id);
    expect(engine.authenticateParticipantToken(ana.token)).toBeUndefined();
    expect(engine.authenticateParticipantToken(result.token)?.id).toBe(ana.id);
    expect(adminSnapshot(engine).pendingRecovery).toHaveLength(0);
    expectEngineError(
      () => admin(engine, { type: 'recovery:approve', participantId: ana.id }),
      'NOT_FOUND',
    );
  });

  it('bots: solo en modo prueba, se crean con foto local y se borran en lobby', () => {
    const seed = FLOW_SEED;
    const envNoTest = createTestEnv({ seed, testMode: false });
    const engineNoTest = new GameEngine(envNoTest.config);
    cleanups.push(() => {
      engineNoTest.dispose();
      engineNoTest.db.close();
      envNoTest.cleanup();
    });
    expectEngineError(() => engineNoTest.createBots(2), 'TEST_MODE_REQUIRED');

    const { engine } = setup(seed);
    addParticipant(engine, 'Ana', 20);
    addParticipant(engine, 'Beto', 22);
    engine.createBots(3);
    const bots = adminSnapshot(engine).participants.filter((p) => p.isBot);
    expect(bots).toHaveLength(3);
    expect(bots.every((b) => b.connected)).toBe(true);
    const botPhoto = engine.getPhotoInfo(bots[0].id, 'photo');
    expect(botPhoto?.contentType).toContain('image/svg+xml');
    expect(botPhoto && existsSync(botPhoto.absolutePath)).toBe(true);

    // no se pueden borrar bots fuera del lobby
    startSurvey(engine);
    expectEngineError(() => engine.deleteBots(), 'INVALID_PHASE');
    engine.db.prepare('DELETE FROM survey_pick').run();
    admin(engine, { type: 'back:lobby' });
    engine.deleteBots();
    expect(adminSnapshot(engine).participants.filter((p) => p.isBot)).toHaveLength(0);
  });

  it('categorías: solo editables en lobby; agregar, editar, mover y borrar', () => {
    const { engine } = setup(FLOW_SEED);
    const v0 = engine.getVersion();
    admin(engine, {
      type: 'category:add',
      name: 'Nueva categoría',
      description: '  Una descripción con espacios  ',
      voters: 'jovenes',
      nominees: 'grupo',
      finalistsCount: 4,
    });
    let cats = adminSnapshot(engine).categories;
    expect(cats.map((c) => c.name)).toEqual(['Categoría todos', 'Nueva categoría']);
    expect(cats[1].description).toBe('Una descripción con espacios');
    const created = cats[1];

    // La descripción también viaja al snapshot público.
    expect(engine.buildSnapshot().categories.find((c) => c.id === created.id)).toMatchObject({
      name: 'Nueva categoría',
      description: 'Una descripción con espacios',
    });

    admin(engine, {
      type: 'category:update',
      categoryId: created.id,
      name: 'Nueva editada',
      description: 'Descripción editada',
      voters: 'mayores',
      nominees: 'todos',
      finalistsCount: 8,
      enabled: false,
    });
    cats = adminSnapshot(engine).categories;
    expect(cats[1]).toMatchObject({
      name: 'Nueva editada',
      description: 'Descripción editada',
      voters: 'mayores',
      nominees: 'todos',
      finalistsCount: 8,
      enabled: false,
      status: 'disabled',
    });
    expectEngineError(
      () =>
        admin(engine, {
          type: 'category:update',
          categoryId: created.id,
          name: 'Nueva editada',
          description: 'x'.repeat(301),
          voters: 'mayores',
          nominees: 'todos',
          finalistsCount: 8,
          enabled: false,
        }),
      'INVALID_DESCRIPTION',
    );
    // Sin descripción (compatibilidad con comandos antiguos) se conserva la actual.
    admin(engine, {
      type: 'category:update',
      categoryId: created.id,
      name: 'Nueva editada',
      voters: 'mayores',
      nominees: 'todos',
      finalistsCount: 8,
      enabled: false,
    });
    expect(adminSnapshot(engine).categories[1].description).toBe('Descripción editada');
    expectEngineError(
      () =>
        admin(engine, {
          type: 'category:update',
          categoryId: created.id,
          name: 'X',
          voters: 'todos',
          nominees: 'todos',
          finalistsCount: 9,
          enabled: true,
        }),
      'INVALID_FINALISTS_COUNT',
    );

    admin(engine, { type: 'category:move', categoryId: created.id, direction: 'up' });
    expect(adminSnapshot(engine).categories.map((c) => c.name)).toEqual([
      'Nueva editada',
      'Categoría todos',
    ]);
    admin(engine, { type: 'category:delete', categoryId: created.id });
    expect(adminSnapshot(engine).categories).toHaveLength(1);
    expect(engine.getVersion()).toBeGreaterThan(v0);

    addParticipant(engine, 'Ana', 20);
    addParticipant(engine, 'Beto', 22);
    addParticipant(engine, 'Carla', 30);
    addParticipant(engine, 'Dora', 40);
    startSurvey(engine);
    expectEngineError(
      () =>
        admin(engine, {
          type: 'category:add',
          name: 'Tarde',
          voters: 'todos',
          nominees: 'todos',
          finalistsCount: 6,
        }),
      'CATEGORIES_LOCKED',
    );
  });
});

describe('flujo completo: encuesta, final, desempate y revelación', () => {
  it('oculta conteos, maneja empate, desconexión, segundo intento y sorteo', async () => {
    const { engine } = setup(FLOW_SEED);
    const ana = addParticipant(engine, 'Ana', 20);
    const beto = addParticipant(engine, 'Beto', 22);
    const carla = addParticipant(engine, 'Carla', 30);
    const diego = addParticipant(engine, 'Diego', 35);

    startSurvey(engine);
    expect(engine.getPhase()).toBe('ENCUESTA');
    await sleep(4);
    const elena = addParticipant(engine, 'Elena', 25);
    const publicSnap = participantSnapshot(engine, ana.id);
    expect(publicSnap.participants.find((p) => p.id === elena.id)?.isNew).toBe(true);
    expect(publicSnap.participants.find((p) => p.id === ana.id)?.isNew).toBeUndefined();

    // validaciones de encuesta
    expectEngineError(
      () => engine.submitSurvey(ana.id, { categoryId: 'cat-todos', picks: [beto.id, beto.id, carla.id] }),
      'INVALID_PICKS',
    );
    expectEngineError(
      () => engine.submitSurvey(ana.id, { categoryId: 'no-existe', picks: [beto.id, carla.id, diego.id] }),
      'NOT_FOUND',
    );
    expectEngineError(
      () => engine.castVote(ana.id, { categoryId: 'cat-todos', round: 1, choiceId: beto.id }),
      'INVALID_PHASE',
    );

    // 4 personas votan; Elena (llegó tarde) no alcanza a enviar
    engine.submitSurvey(ana.id, { categoryId: 'cat-todos', picks: [beto.id, carla.id, diego.id] });
    engine.submitSurvey(beto.id, { categoryId: 'cat-todos', picks: [ana.id, carla.id, diego.id] });
    engine.submitSurvey(carla.id, { categoryId: 'cat-todos', picks: [ana.id, beto.id, diego.id] });
    engine.submitSurvey(diego.id, { categoryId: 'cat-todos', picks: [beto.id, ana.id, carla.id] });

    const surveySnap = participantSnapshot(engine, ana.id);
    expect(surveySnap.survey?.submittedCount).toBe(1);
    expect(surveySnap.survey?.picks['cat-todos']).toEqual([beto.id, carla.id, diego.id]);
    expect(typeof surveySnap.survey?.newSince).toBe('number');

    // corregir y reenviar los mismos picks no duplica trabajo ni cambia versión
    const vBefore = engine.getVersion();
    engine.submitSurvey(ana.id, { categoryId: 'cat-todos', picks: [beto.id, carla.id, diego.id] });
    expect(engine.getVersion()).toBe(vBefore);

    admin(engine, { type: 'phase:close_survey' });
    expect(engine.getPhase()).toBe('REVISION');
    const revAdmin = adminSnapshot(engine);
    const revCat = revAdmin.categories[0];
    expect(revCat.finalists.map((f) => f.name).sort()).toEqual(['Ana', 'Beto']);
    expect(revCat.finalists.some((f) => 'points' in f)).toBe(false);
    // no se puede editar finalistas fuera de revisión
    expectEngineError(() => admin(engine, { type: 'phase:start_survey' }), 'INVALID_PHASE');

    admin(engine, { type: 'phase:start_awards' });
    expect(engine.getPhase()).toBe('FINAL.PRESENTACION');
    const presAna = participantSnapshot(engine, ana.id);
    const presAdmin = participantSnapshot(engine, elena.id);
    // Al entrar a presentación todavía no se revela ningún finalista.
    expect(presAna.current?.finalists).toHaveLength(0);
    expect(presAna.current?.finalistsTotal).toBe(2);
    // El admin los revela de uno en uno, en el mismo orden para todos.
    admin(engine, { type: 'final:reveal_next_finalist' });
    expect(participantSnapshot(engine, ana.id).current?.finalists).toHaveLength(1);
    admin(engine, { type: 'final:reveal_next_finalist' });
    const revealedAna = participantSnapshot(engine, ana.id);
    const revealedAdmin = participantSnapshot(engine, elena.id);
    expect(revealedAna.current?.finalists.map((f) => f.id)).toEqual(
      revealedAdmin.current?.finalists.map((f) => f.id),
    );
    expect(revealedAna.current?.finalists).toHaveLength(2);
    expectEngineError(() => admin(engine, { type: 'final:reveal_next_finalist' }), 'ALL_FINALISTS_REVEALED');

    admin(engine, { type: 'final:open_voting' });
    expect(engine.getPhase()).toBe('FINAL.VOTANDO');
    expect(adminSnapshot(engine).voting).toMatchObject({
      eligibleCount: 5,
      votedCount: 0,
    });

    const finalistIds = participantSnapshot(engine, ana.id).current!.finalists.map((f) => f.id);
    const anaFinalist = finalistIds.find((id) => id === ana.id) ?? ana.id;
    const betoFinalist = finalistIds.find((id) => id === beto.id) ?? beto.id;
    expect(new Set(finalistIds)).toEqual(new Set([ana.id, beto.id]));

    const vVote = engine.getVersion();
    engine.castVote(ana.id, { categoryId: 'cat-todos', round: 1, choiceId: anaFinalist });
    // reintento idempotente
    expect(engine.castVote(ana.id, { categoryId: 'cat-todos', round: 1, choiceId: anaFinalist })).toEqual({
      version: vVote + 1,
      already: true,
    });
    expectEngineError(
      () => engine.castVote(ana.id, { categoryId: 'cat-todos', round: 1, choiceId: betoFinalist }),
      'VOTE_LOCKED',
    );
    expectEngineError(
      () => engine.castVote(ana.id, { categoryId: 'cat-todos', round: 2, choiceId: anaFinalist }),
      'STALE_STATE',
    );
    expectEngineError(
      () => engine.castVote(ana.id, { categoryId: 'cat-todos', round: 1, choiceId: 'otro' }),
      'INVALID_CHOICE',
    );

    engine.castVote(beto.id, { categoryId: 'cat-todos', round: 1, choiceId: anaFinalist });
    engine.castVote(carla.id, { categoryId: 'cat-todos', round: 1, choiceId: betoFinalist });
    engine.castVote(diego.id, { categoryId: 'cat-todos', round: 1, choiceId: betoFinalist });

    const votingAdmin = adminSnapshot(engine);
    expect(votingAdmin.voting).toMatchObject({ eligibleCount: 5, votedCount: 4 });
    expect(votingAdmin.voting?.missingIds).toEqual([elena.id]);
    // mientras vota, el admin no ve por quién votaron ni conteos
    expect(JSON.stringify(votingAdmin)).not.toContain('"choiceId"');
    const publicVoting = participantSnapshot(engine, carla.id);
    expect(publicVoting.revealed).toBeUndefined();
    expect(publicVoting.admin).toBeUndefined();
    expect(JSON.stringify(publicVoting)).not.toContain('"votes"');
    // participantes nunca traen edades ajenas ni grupos
    const publicJson = JSON.stringify(publicVoting);
    expect(publicJson).not.toContain('"voters"');
    expect(publicJson).not.toContain('"age":20');
    expect(publicJson).not.toContain('"age":35');

    admin(engine, { type: 'final:close_voting' });
    expect(engine.getPhase()).toBe('FINAL.CERRADA');
    expect(adminSnapshot(engine).closedOutcome).toBe('tie');
    const closedPublic = participantSnapshot(engine, elena.id);
    expect(closedPublic.phase).toBe('FINAL.CERRADA');
    expect(JSON.stringify(closedPublic)).not.toContain('"votes"');
    expect(JSON.stringify(closedPublic)).not.toContain('"revealed"');
    expectEngineError(() => admin(engine, { type: 'final:reveal' }), 'TIEBREAK_REQUIRED');

    admin(engine, { type: 'final:start_tiebreak' });
    expect(engine.getPhase()).toBe('FINAL.DESEMPATE');
    let tbAdmin = adminSnapshot(engine).tiebreak!;
    expect(tbAdmin.status).toBe('ready');
    expect(tbAdmin.contenders.map((c) => c.name).sort()).toEqual(['Ana', 'Beto']);
    const teamAna = tbAdmin.teams.find((t) => t.finalistId === ana.id)!;
    const teamBeto = tbAdmin.teams.find((t) => t.finalistId === beto.id)!;
    expect(new Set(teamAna.memberIds)).toEqual(new Set([ana.id, beto.id]));
    expect(new Set(teamBeto.memberIds)).toEqual(new Set([carla.id, diego.id]));
    expect(teamAna.connectedCount).toBe(2);
    expect(teamBeto.connectedCount).toBe(2);

    const tbPublic = participantSnapshot(engine, ana.id).tiebreak!;
    expect(tbPublic.teams.map((t) => t.finalistId).sort()).toEqual([ana.id, beto.id].sort());
    expect(tbPublic.teams.every((t) => Object.keys(t).length === 1)).toBe(true);
    expect(tbPublic.myTeamId).toBe(ana.id);
    expect(participantSnapshot(engine, diego.id).tiebreak?.myTeamId).toBe(beto.id);
    expect(participantSnapshot(engine, elena.id).tiebreak?.myTeamId).toBeNull();
    expect(JSON.stringify(tbPublic)).not.toContain('memberIds');
    expect(JSON.stringify(tbPublic)).not.toContain('winnerIds');

    // Nadie puede tocar antes de lanzar
    expectEngineError(
      () => engine.recordTaps(ana.id, { categoryId: 'cat-todos', round: 1, attempt: 1, count: 1 }),
      'INVALID_PHASE',
    );

    // Diego se desconecta antes del lanzamiento: su equipo tiene base 1
    engine.setConnected(diego.id, false);
    admin(engine, { type: 'tiebreak:launch' });
    tbAdmin = adminSnapshot(engine).tiebreak!;
    expect(tbAdmin.status).toBe('countdown');
    expect(tbAdmin.teams.find((t) => t.finalistId === ana.id)?.baseCount).toBe(2);
    expect(tbAdmin.teams.find((t) => t.finalistId === beto.id)?.baseCount).toBe(1);

    // Antes del arranque no se aceptan toques
    expect(
      engine.recordTaps(ana.id, { categoryId: 'cat-todos', round: 1, attempt: 1, count: 2 }).accepted,
    ).toBe(0);
    await sleep(50);
    // Ana y Beto (equipo Ana) 4 toques / 2 conectados = 2.0
    // Carla (equipo Beto) 2 toques / 1 conectada = 2.0 => empate
    engine.recordTaps(ana.id, { categoryId: 'cat-todos', round: 1, attempt: 1, count: 2 });
    engine.recordTaps(beto.id, { categoryId: 'cat-todos', round: 1, attempt: 1, count: 2 });
    engine.recordTaps(carla.id, { categoryId: 'cat-todos', round: 1, attempt: 1, count: 2 });
    await waitFor(() => adminSnapshot(engine).tiebreak?.status === 'finished', 2000);
    tbAdmin = adminSnapshot(engine).tiebreak!;
    expect(tbAdmin.result?.tied).toBe(true);
    expect(tbAdmin.result?.scores.every((s) => s.base > 0)).toBe(true);

    // el público no ve el resultado interno resuelto durante el desempate
    const finishedPublic = participantSnapshot(engine, ana.id).tiebreak!;
    expect(finishedPublic.status).toBe('finished');
    expect(finishedPublic.result?.tied).toBe(true);
    expect(finishedPublic.winnerIds).toBeUndefined();

    // segundo intento
    admin(engine, { type: 'tiebreak:repeat' });
    tbAdmin = adminSnapshot(engine).tiebreak!;
    expect(tbAdmin.attempt).toBe(2);
    expect(tbAdmin.status).toBe('countdown');
    expect(tbAdmin.teams.find((t) => t.finalistId === beto.id)?.baseCount).toBe(1);
    await sleep(50);
    engine.recordTaps(ana.id, { categoryId: 'cat-todos', round: 1, attempt: 2, count: 2 });
    engine.recordTaps(carla.id, { categoryId: 'cat-todos', round: 1, attempt: 2, count: 1 });
    await waitFor(() => adminSnapshot(engine).tiebreak?.status === 'finished', 2000);
    tbAdmin = adminSnapshot(engine).tiebreak!;
    expect(tbAdmin.result?.tied).toBe(true);

    expectEngineError(() => admin(engine, { type: 'tiebreak:repeat' }), 'MAX_ATTEMPTS');
    admin(engine, { type: 'tiebreak:roulette' });
    tbAdmin = adminSnapshot(engine).tiebreak!;
    expect(tbAdmin.status).toBe('roulette');
    await waitFor(() => adminSnapshot(engine).tiebreak?.status === 'resolved', 2000);
    tbAdmin = adminSnapshot(engine).tiebreak!;
    expect(tbAdmin.resolvedBy).toBe('lot');
    expect(tbAdmin.winnerIds).toHaveLength(1);

    const resolvedPublic = participantSnapshot(engine, elena.id);
    expect(resolvedPublic.tiebreak?.status).toBe('resolved');
    expect(JSON.stringify(resolvedPublic)).not.toContain('winnerIds');
    expect(JSON.stringify(resolvedPublic)).not.toContain('"resolvedBy"');

    admin(engine, { type: 'final:reveal' });
    expect(engine.getPhase()).toBe('FINAL.REVELADO');
    const revealed = participantSnapshot(engine, elena.id).revealed!;
    expect(revealed.method).toBe('sorteo');
    expect(revealed.winners).toHaveLength(1);
    expect(revealed.winners[0].id).toBe(tbAdmin.winnerIds![0]);
    expect(revealed.counts.map((c) => c.votes)).toEqual([2, 2]);
    expect(revealed.tiebreak?.attempts).toBe(2);
    expect(revealed.tiebreak?.resolvedBy).toBe('lot');

    admin(engine, { type: 'final:next_category' });
    expect(engine.getPhase()).toBe('FIN');
    const gallery = participantSnapshot(engine, ana.id).gallery!;
    expect(gallery).toHaveLength(1);
    expect(gallery[0].winners[0].id).toBe(revealed.winners[0].id);
    expect(gallery[0].method).toBe('sorteo');

    const exported = engine.buildExportJson() as {
      categories: Array<{ winners: Array<{ id: string; method: string }> }>;
    };
    expect(exported.categories[0].winners[0].id).toBe(revealed.winners[0].id);
    expect(engine.buildExportCsv()).toContain('Categoría todos');
  });

  it('limita toques a 15 por segundo, máximo 5 por lote y solo a miembros del equipo', async () => {
    const { engine } = setup(FLOW_SEED, { timing: { countdownMs: 40, tapWindowMs: 600, rouletteMs: 50 } });
    const ana = addParticipant(engine, 'Ana', 20);
    const beto = addParticipant(engine, 'Beto', 22);
    const carla = addParticipant(engine, 'Carla', 30);
    const diego = addParticipant(engine, 'Diego', 35);
    startSurvey(engine);
    for (const p of [ana, beto, carla, diego]) {
      const others = [ana, beto, carla, diego].filter((x) => x.id !== p.id).map((x) => x.id);
      engine.submitSurvey(p.id, { categoryId: 'cat-todos', picks: [others[0], others[1], others[2]] });
    }
    admin(engine, { type: 'phase:close_survey' });
    // ajustar finalistas para garantizar el empate que se desea
    admin(engine, { type: 'finalists:set', categoryId: 'cat-todos', participantIds: [ana.id, beto.id] });
    admin(engine, { type: 'phase:start_awards' });
    admin(engine, { type: 'final:open_voting' });
    engine.castVote(ana.id, { categoryId: 'cat-todos', round: 1, choiceId: ana.id });
    engine.castVote(beto.id, { categoryId: 'cat-todos', round: 1, choiceId: beto.id });
    engine.castVote(carla.id, { categoryId: 'cat-todos', round: 1, choiceId: ana.id });
    engine.castVote(diego.id, { categoryId: 'cat-todos', round: 1, choiceId: beto.id });
    admin(engine, { type: 'final:close_voting' });
    admin(engine, { type: 'final:start_tiebreak' });
    admin(engine, { type: 'tiebreak:launch' });
    await sleep(50);

    const first = engine.recordTaps(ana.id, { categoryId: 'cat-todos', round: 1, attempt: 1, count: 50 });
    expect(first.accepted).toBe(15);
    const second = engine.recordTaps(ana.id, { categoryId: 'cat-todos', round: 1, attempt: 1, count: 5 });
    expect(second.accepted).toBeLessThanOrEqual(1);
    await sleep(210);
    const later = engine.recordTaps(ana.id, { categoryId: 'cat-todos', round: 1, attempt: 1, count: 5 });
    expect(later.accepted).toBeGreaterThanOrEqual(2);
    expect(later.accepted).toBeLessThanOrEqual(5);

    // un espectador sin voto en los finalistas empatados no tiene equipo
    // (todos votaron aquí, así que probamos con un quinto participante)
    const elena = addParticipant(engine, 'Elena', 25);
    expectEngineError(
      () => engine.recordTaps(elena.id, { categoryId: 'cat-todos', round: 1, attempt: 1, count: 1 }),
      'NOT_TEAM_MEMBER',
    );
    expectEngineError(
      () => engine.recordTaps(ana.id, { categoryId: 'cat-todos', round: 1, attempt: 2, count: 1 }),
      'STALE_TIEBREAK',
    );
  });

  it('declara ganadores compartidos y conserva el conteo', async () => {
    const { engine } = setup(FLOW_SEED);
    const ana = addParticipant(engine, 'Ana', 20);
    const beto = addParticipant(engine, 'Beto', 22);
    const carla = addParticipant(engine, 'Carla', 30);
    const diego = addParticipant(engine, 'Diego', 35);
    startSurvey(engine);
    for (const p of [ana, beto, carla, diego]) {
      const others = [ana, beto, carla, diego].filter((x) => x.id !== p.id).map((x) => x.id);
      engine.submitSurvey(p.id, { categoryId: 'cat-todos', picks: [others[0], others[1], others[2]] });
    }
    admin(engine, { type: 'phase:close_survey' });
    admin(engine, { type: 'finalists:set', categoryId: 'cat-todos', participantIds: [ana.id, beto.id] });
    admin(engine, { type: 'phase:start_awards' });
    admin(engine, { type: 'final:open_voting' });
    engine.castVote(ana.id, { categoryId: 'cat-todos', round: 1, choiceId: ana.id });
    engine.castVote(beto.id, { categoryId: 'cat-todos', round: 1, choiceId: beto.id });
    engine.castVote(carla.id, { categoryId: 'cat-todos', round: 1, choiceId: ana.id });
    engine.castVote(diego.id, { categoryId: 'cat-todos', round: 1, choiceId: beto.id });
    admin(engine, { type: 'final:close_voting' });
    admin(engine, { type: 'final:start_tiebreak' });
    admin(engine, { type: 'tiebreak:launch' });
    await waitFor(() => adminSnapshot(engine).tiebreak?.status === 'finished', 2000);
    // con cero toques queda empate
    admin(engine, { type: 'tiebreak:shared' });
    const resolved = adminSnapshot(engine).tiebreak!;
    expect(resolved.status).toBe('resolved');
    expect(resolved.resolvedBy).toBe('shared');
    expect(new Set(resolved.winnerIds)).toEqual(new Set([ana.id, beto.id]));

    admin(engine, { type: 'final:reveal' });
    const revealed = participantSnapshot(engine, ana.id).revealed!;
    expect(revealed.method).toBe('compartido');
    expect(revealed.winners.map((w) => w.id).sort()).toEqual([ana.id, beto.id].sort());
    expect(adminSnapshot(engine).categories[0].activeWinnerIds).toHaveLength(2);
  });
});

describe('reglas de grupo, finalista único y categorías vacías', () => {
  it('solo vota el grupo correspondiente y respeta la regla de nominados', () => {
    const seed: SeedCategory[] = [
      {
        id: 'cat-jovenes',
        name: 'Solo jóvenes en final',
        voters: 'jovenes',
        nominees: 'grupo',
        position: 1,
        finalistsCount: 2,
        enabled: true,
      },
    ];
    const { engine } = setup(seed);
    const ana = addParticipant(engine, 'Ana', 20);
    const beto = addParticipant(engine, 'Beto', 22);
    const eloy = addParticipant(engine, 'Eloy', 24);
    const fina = addParticipant(engine, 'Fina', 23);
    const carla = addParticipant(engine, 'Carla', 30);
    const diego = addParticipant(engine, 'Diego', 35);

    startSurvey(engine);
    // Ana intenta nominar a mayores en categoría de grupo => inválido
    expectEngineError(
      () =>
        engine.submitSurvey(ana.id, {
          categoryId: 'cat-jovenes',
          picks: [beto.id, carla.id, diego.id],
        }),
      'INVALID_PICKS',
    );
    // los mayores también nominan, pero solo entre jóvenes
    engine.submitSurvey(ana.id, { categoryId: 'cat-jovenes', picks: [beto.id, eloy.id, fina.id] });
    engine.submitSurvey(beto.id, { categoryId: 'cat-jovenes', picks: [ana.id, eloy.id, fina.id] });
    engine.submitSurvey(eloy.id, { categoryId: 'cat-jovenes', picks: [ana.id, beto.id, fina.id] });
    engine.submitSurvey(carla.id, { categoryId: 'cat-jovenes', picks: [ana.id, beto.id, eloy.id] });
    engine.submitSurvey(diego.id, { categoryId: 'cat-jovenes', picks: [beto.id, ana.id, eloy.id] });

    admin(engine, { type: 'phase:close_survey' });
    const finalists = adminSnapshot(engine).categories[0].finalists;
    expect(finalists.length).toBeGreaterThanOrEqual(2);
    expect(finalists.every((f) => [ana.id, beto.id, eloy.id, fina.id].includes(f.id))).toBe(true);

    admin(engine, { type: 'phase:start_awards' });
    admin(engine, { type: 'final:open_voting' });
    expect(engine.getPhase()).toBe('FINAL.VOTANDO');

    expect(participantSnapshot(engine, carla.id).me?.canVoteCurrent).toBe(false);
    expect(participantSnapshot(engine, diego.id).me?.canVoteCurrent).toBe(false);
    expect(participantSnapshot(engine, ana.id).me?.canVoteCurrent).toBe(true);
    expectEngineError(
      () => engine.castVote(carla.id, { categoryId: 'cat-jovenes', round: 1, choiceId: finalists[0].id }),
      'NOT_ELIGIBLE',
    );
    expectEngineError(
      () => engine.castVote(diego.id, { categoryId: 'cat-jovenes', round: 1, choiceId: finalists[0].id }),
      'NOT_ELIGIBLE',
    );
    engine.castVote(ana.id, { categoryId: 'cat-jovenes', round: 1, choiceId: finalists[0].id });
    const adminVoting = adminSnapshot(engine).voting!;
    expect(adminVoting.eligibleIds.sort()).toEqual([ana.id, beto.id, eloy.id, fina.id].sort());
    expect(adminVoting.votedIds).toEqual([ana.id]);
    // el snapshot público nunca expone las reglas de grupo de la categoría
    const pub = participantSnapshot(engine, ana.id);
    expect(JSON.stringify(pub)).not.toContain('"voters"');
    expect(JSON.stringify(pub)).not.toContain('"nominees"');
  });

  it('con un solo finalista gana directo y sin conteos', () => {
    const { engine } = setup(FLOW_SEED);
    const ana = addParticipant(engine, 'Ana', 20);
    addParticipant(engine, 'Beto', 22);
    addParticipant(engine, 'Carla', 30);
    addParticipant(engine, 'Dora', 40);
    startSurvey(engine);
    admin(engine, { type: 'phase:close_survey' });
    admin(engine, { type: 'finalists:set', categoryId: 'cat-todos', participantIds: [ana.id] });
    admin(engine, { type: 'phase:start_awards' });
    admin(engine, { type: 'final:open_voting' });
    expect(engine.getPhase()).toBe('FINAL.REVELADO');
    const revealed = participantSnapshot(engine, ana.id).revealed!;
    expect(revealed.method).toBe('unico');
    expect(revealed.winners.map((w) => w.id)).toEqual([ana.id]);
    expect(revealed.counts).toEqual([]);
  });

  it('si una categoría no tiene finalistas, se salta; sin categorías jugables va a FIN', () => {
    const { engine } = setup(FLOW_SEED);
    addParticipant(engine, 'Ana', 20);
    addParticipant(engine, 'Beto', 22);
    addParticipant(engine, 'Carla', 30);
    addParticipant(engine, 'Dora', 40);
    startSurvey(engine);
    admin(engine, { type: 'phase:close_survey' });
    expect(adminSnapshot(engine).categories[0].status).toBe('no_finalists');
    admin(engine, { type: 'phase:start_awards' });
    expect(engine.getPhase()).toBe('FIN');
    expect(participantSnapshot(engine, engine.db.prepare('SELECT id FROM participant LIMIT 1').get() as { id: string } | undefined ? (engine.db.prepare('SELECT id FROM participant LIMIT 1').get() as { id: string }).id : '').gallery).toEqual([]);
  });
});

describe('retrocesos, archivo de votos y reapertura', () => {
  it('reabrir encuesta recalcula finalistas solo sin jugar; cancelar/reabrir votación y repetir categoría archivan datos', () => {
    const { engine } = setup(FLOW_SEED);
    const ana = addParticipant(engine, 'Ana', 20);
    const beto = addParticipant(engine, 'Beto', 22);
    const carla = addParticipant(engine, 'Carla', 30);
    const diego = addParticipant(engine, 'Diego', 35);

    startSurvey(engine);
    const picks: Array<[typeof ana, [string, string, string]]> = [
      [ana, [beto.id, carla.id, diego.id]],
      [beto, [ana.id, carla.id, diego.id]],
      [carla, [ana.id, beto.id, diego.id]],
      [diego, [beto.id, ana.id, carla.id]],
    ];
    for (const [voter, selection] of picks) {
      engine.submitSurvey(voter.id, { categoryId: 'cat-todos', picks: selection });
    }
    admin(engine, { type: 'phase:close_survey' });
    expect(adminSnapshot(engine).categories[0].finalists.map((f) => f.name).sort()).toEqual(['Ana', 'Beto']);

    // Reabrir encuesta desde revisión
    admin(engine, { type: 'back:reopen_survey' });
    expect(engine.getPhase()).toBe('ENCUESTA');
    engine.submitSurvey(diego.id, { categoryId: 'cat-todos', picks: [carla.id, beto.id, ana.id] });
    admin(engine, { type: 'phase:close_survey' });
    expect(engine.getPhase()).toBe('REVISION');
    // Tras el cambio, Ana lidera y hay empate Beto/Carla en el corte por el segundo cupo:
    // se sortea uno de los dos y nunca se superan los 2 finalistas configurados.
    const recalculated = adminSnapshot(engine).categories[0].finalists.map((f) => f.name);
    expect(recalculated).toHaveLength(2);
    expect(recalculated).toContain('Ana');
    expect(recalculated.filter((n) => n === 'Beto' || n === 'Carla')).toHaveLength(1);

    // Ajustar finalistas a mano
    admin(engine, { type: 'finalists:set', categoryId: 'cat-todos', participantIds: [ana.id, beto.id] });
    expect(adminSnapshot(engine).categories[0].finalists.map((f) => f.id)).toEqual([ana.id, beto.id]);
    expectEngineError(
      () => admin(engine, { type: 'finalists:set', categoryId: 'cat-todos', participantIds: [ana.id, ana.id] }),
      'INVALID_FINALISTS',
    );

    admin(engine, { type: 'phase:start_awards' });
    expect(engine.getPhase()).toBe('FINAL.PRESENTACION');
    admin(engine, { type: 'final:open_voting' });
    expect(engine.getPhase()).toBe('FINAL.VOTANDO');
    engine.castVote(ana.id, { categoryId: 'cat-todos', round: 1, choiceId: ana.id });
    engine.castVote(beto.id, { categoryId: 'cat-todos', round: 1, choiceId: beto.id });
    engine.castVote(carla.id, { categoryId: 'cat-todos', round: 1, choiceId: ana.id });
    engine.castVote(diego.id, { categoryId: 'cat-todos', round: 1, choiceId: ana.id });

    // Cancelar votación: archiva ronda 1 y vuelve a presentación con ronda 2
    admin(engine, { type: 'back:cancel_voting' });
    expect(engine.getPhase()).toBe('FINAL.PRESENTACION');
    const stateAfterCancel = engine.buildSnapshot({ participantId: ana.id, isAdmin: true });
    expect(stateAfterCancel.round).toBe(2);
    const archivedRound1 = engine.db
      .prepare('SELECT COUNT(*) AS n FROM vote WHERE category_id = ? AND round = 1 AND archived = 1')
      .get('cat-todos') as { n: number };
    expect(archivedRound1.n).toBe(4);
    expect(stateAfterCancel.me?.hasVotedCurrent).toBe(false);

    // Ronda 2: ahora gana Beto 3-1
    admin(engine, { type: 'final:open_voting' });
    engine.castVote(ana.id, { categoryId: 'cat-todos', round: 2, choiceId: beto.id });
    engine.castVote(beto.id, { categoryId: 'cat-todos', round: 2, choiceId: beto.id });
    engine.castVote(carla.id, { categoryId: 'cat-todos', round: 2, choiceId: beto.id });
    engine.castVote(diego.id, { categoryId: 'cat-todos', round: 2, choiceId: ana.id });
    admin(engine, { type: 'final:close_voting' });
    expect(adminSnapshot(engine).closedOutcome).toBe('unique');

    // Reabrir votación antes de revelar conserva los votos
    admin(engine, { type: 'back:reopen_voting' });
    expect(engine.getPhase()).toBe('FINAL.VOTANDO');
    expect(adminSnapshot(engine).voting?.votedCount).toBe(4);
    expect(participantSnapshot(engine, beto.id).current?.hasVoted).toBe(true);
    // los votos de la ronda 1 archivada no cuentan
    expect(participantSnapshot(engine, beto.id).current?.hasVoted).toBe(true);
    admin(engine, { type: 'final:close_voting' });
    admin(engine, { type: 'final:reveal' });
    expect(engine.getPhase()).toBe('FINAL.REVELADO');
    let revealed = participantSnapshot(engine, ana.id).revealed!;
    expect(revealed.method).toBe('votos');
    expect(revealed.winners.map((w) => w.name)).toEqual(['Beto']);
    expect(revealed.counts).toEqual([
      { participant: expect.objectContaining({ name: 'Beto' }), votes: 3 },
      { participant: expect.objectContaining({ name: 'Ana' }), votes: 1 },
    ]);

    // Repetir categoría: archiva votos y ganador y empieza ronda 3
    admin(engine, { type: 'back:repeat_category' });
    expect(engine.getPhase()).toBe('FINAL.PRESENTACION');
    expect(engine.buildSnapshot({ participantId: ana.id }).round).toBe(3);
    const archivedWinners = engine.db
      .prepare('SELECT COUNT(*) AS n FROM winner WHERE category_id = ? AND archived = 1')
      .get('cat-todos') as { n: number };
    expect(archivedWinners.n).toBe(1);
    expect(adminSnapshot(engine).categories[0].activeWinnerIds).toEqual([]);
    expect(participantSnapshot(engine, ana.id).revealed).toBeUndefined();

    // Volver al lobby conserva las respuestas de la encuesta
    const picksBefore = engine.db
      .prepare('SELECT COUNT(*) AS n FROM survey_pick WHERE category_id = ?')
      .get('cat-todos') as { n: number };
    admin(engine, { type: 'back:lobby' });
    expect(engine.getPhase()).toBe('LOBBY');
    const picksAfter = engine.db
      .prepare('SELECT COUNT(*) AS n FROM survey_pick WHERE category_id = ?')
      .get('cat-todos') as { n: number };
    expect(picksAfter.n).toBe(picksBefore.n);
    expect(participantSnapshot(engine, ana.id).phase).toBe('LOBBY');
  });

  it('cancelar votación y reabrir encuesta desde presentación no rompen los datos', () => {
    const seed: SeedCategory[] = [
      { ...FLOW_SEED[0], id: 'cat-a', name: 'A', position: 1 },
      { ...FLOW_SEED[0], id: 'cat-b', name: 'B', position: 2 },
    ];
    const { engine } = setup(seed);
    const ana = addParticipant(engine, 'Ana', 20);
    const beto = addParticipant(engine, 'Beto', 22);
    const carla = addParticipant(engine, 'Carla', 30);
    addParticipant(engine, 'Dora', 40);
    startSurvey(engine);
    admin(engine, { type: 'phase:close_survey' });
    admin(engine, { type: 'finalists:set', categoryId: 'cat-a', participantIds: [ana.id, beto.id] });
    admin(engine, { type: 'finalists:set', categoryId: 'cat-b', participantIds: [beto.id, carla.id] });
    admin(engine, { type: 'phase:start_awards' });
    expect(engine.buildSnapshot({ isAdmin: true }).categoryId).toBe('cat-a');
    // Saltar a otra categoría deja la saltada pendiente
    admin(engine, { type: 'final:go_category', categoryId: 'cat-b' });
    expect(engine.buildSnapshot({ isAdmin: true }).categoryId).toBe('cat-b');
    expect(adminSnapshot(engine).pendingCategoryIds).toContain('cat-a');
    // Volver a la pendiente
    admin(engine, { type: 'final:go_category', categoryId: 'cat-a' });
    expect(engine.buildSnapshot({ isAdmin: true }).categoryId).toBe('cat-a');

    // Reabrir encuesta desde presentación
    admin(engine, { type: 'back:reopen_survey' });
    expect(engine.getPhase()).toBe('ENCUESTA');
    // Al cerrar, como ninguna tiene ganador, recalcula (quedan vacías)
    admin(engine, { type: 'phase:close_survey' });
    expect(adminSnapshot(engine).categories.every((c) => c.finalists.length === 0)).toBe(true);

    // Volver a dejar finalistas en ambas categorías
    admin(engine, { type: 'finalists:set', categoryId: 'cat-a', participantIds: [ana.id, beto.id] });
    admin(engine, { type: 'finalists:set', categoryId: 'cat-b', participantIds: [beto.id, carla.id] });
    admin(engine, { type: 'phase:start_awards' });
    admin(engine, { type: 'final:open_voting' });
    engine.castVote(ana.id, { categoryId: 'cat-a', round: 1, choiceId: ana.id });
    engine.castVote(beto.id, { categoryId: 'cat-a', round: 1, choiceId: beto.id });
    engine.castVote(carla.id, { categoryId: 'cat-a', round: 1, choiceId: ana.id });
    admin(engine, { type: 'final:close_voting' });
    admin(engine, { type: 'final:reveal' });
    // cat-b sigue pendiente (porque tiene finalistas ajustados)
    admin(engine, { type: 'final:next_category' });
    expect(engine.getPhase()).toBe('FINAL.PRESENTACION');
    expect(engine.buildSnapshot({ isAdmin: true }).categoryId).toBe('cat-b');
    // Desde presentación de cat-b, ir a FIN no está permitido por comando general, pero al saltar
    // se puede volver a lobby. Terminamos la categoría para llegar a FIN.
    admin(engine, { type: 'final:open_voting' });
    engine.castVote(ana.id, { categoryId: 'cat-b', round: 1, choiceId: beto.id });
    admin(engine, { type: 'final:close_voting' });
    admin(engine, { type: 'final:reveal' });
    admin(engine, { type: 'final:next_category' });
    expect(engine.getPhase()).toBe('FIN');
  });
});

describe('respaldo automático y borrado total', () => {
  it('crea respaldo de la base en cada cambio de fase', async () => {
    const { engine, env } = setup(FLOW_SEED, { backupsEnabled: true });
    addParticipant(engine, 'Ana', 20);
    addParticipant(engine, 'Beto', 22);
    addParticipant(engine, 'Carla', 30);
    addParticipant(engine, 'Dora', 40);
    startSurvey(engine);
    await engine.waitForBackups();
    const files = readdirSync(env.config.backupsDir).filter((f) => f.endsWith('.sqlite'));
    expect(files.length).toBeGreaterThanOrEqual(1);
    expect(files.some((f) => f.includes('ENCUESTA'))).toBe(true);
    admin(engine, { type: 'phase:close_survey' });
    await engine.waitForBackups();
    const files2 = readdirSync(env.config.backupsDir).filter((f) => f.endsWith('.sqlite'));
    expect(files2.some((f) => f.includes('REVISION'))).toBe(true);
  });

  it('borrar todo elimina participantes, fotos, respaldos y deja las categorías semilla', async () => {
    const { engine, env } = setup(FLOW_SEED, { backupsEnabled: true });
    const ana = addParticipant(engine, 'Ana', 20);
    addParticipant(engine, 'Beto', 22);
    addParticipant(engine, 'Carla', 30);
    addParticipant(engine, 'Dora', 40);
    startSurvey(engine);
    await engine.waitForBackups();
    const oldVersion = engine.getVersion();
    admin(engine, { type: 'admin:wipe_all' });
    expect(engine.getPhase()).toBe('LOBBY');
    expect(engine.getVersion()).toBe(oldVersion + 1);
    expect(engine.authenticateParticipantToken(ana.token)).toBeUndefined();
    expect((engine.db.prepare('SELECT COUNT(*) AS n FROM participant').get() as { n: number }).n).toBe(0);
    expect((engine.db.prepare('SELECT COUNT(*) AS n FROM category').get() as { n: number }).n).toBe(1);
    expect(readdirSync(env.config.photosDir)).toHaveLength(0);
    expect(readdirSync(env.config.backupsDir)).toHaveLength(0);
    expect(adminSnapshot(engine).participants).toHaveLength(0);
    expect(engine.db.prepare('SELECT COUNT(*) AS n FROM event_log').get()).toEqual({ n: 1 });
  });
});

describe('bots en modo prueba', () => {
  it('nominan, votan, empatan forzado y tocan en el desempate', async () => {
    const { engine } = setup(FLOW_SEED, { botDelayMinMs: 5, botDelayMaxMs: 20, timing: { countdownMs: 50, tapWindowMs: 500, rouletteMs: 50 } });
    const manager = new BotManager(engine, engine.config);
    cleanups.push(() => manager.dispose());
    addParticipant(engine, 'Ana', 20);
    addParticipant(engine, 'Beto', 22);
    engine.createBots(4);
    manager.start();
    engine.start();

    startSurvey(engine);
    await waitFor(() => adminSnapshot(engine).surveyStats.completed >= 4, 5000);
    // los bots enviaron todas las categorías
    const botIds = engine.getAllBotIds();
    expect(botIds).toHaveLength(4);
    admin(engine, { type: 'phase:close_survey' });
    expect(adminSnapshot(engine).categories[0].finalists.length).toBeGreaterThanOrEqual(2);

    admin(engine, { type: 'finalists:set', categoryId: 'cat-todos', participantIds: adminSnapshot(engine).categories[0].finalists.slice(0, 2).map((f) => f.id) });
    admin(engine, { type: 'phase:start_awards' });
    admin(engine, { type: 'final:open_voting' });
    await waitFor(() => (adminSnapshot(engine).voting?.votedCount ?? 0) >= 4, 5000);
    admin(engine, { type: 'final:close_voting' });
    expect(adminSnapshot(engine).closedOutcome).not.toBe('empty');

    // forzar empate con 4 bots: 2 y 2
    admin(engine, { type: 'test:force_tie' });
    expect(adminSnapshot(engine).closedOutcome).toBe('tie');
    admin(engine, { type: 'final:start_tiebreak' });
    admin(engine, { type: 'tiebreak:launch' });
    await waitFor(() => adminSnapshot(engine).tiebreak?.status === 'finished', 5000);
    const tb = adminSnapshot(engine).tiebreak!;
    expect(tb.teams.every((t) => t.baseCount >= 1)).toBe(true);
    const totalTaps = tb.result!.scores.reduce((sum, s) => sum + s.taps, 0);
    expect(totalTaps).toBeGreaterThan(0);
    expect(tb.result!.scores.every((s) => s.base > 0)).toBe(true);

    // sortear y revelar
    if (tb.result!.tied) {
      admin(engine, { type: 'tiebreak:roulette' });
      await waitFor(() => adminSnapshot(engine).tiebreak?.status === 'resolved', 2000);
    }
    admin(engine, { type: 'final:reveal' });
    expect(engine.getPhase()).toBe('FINAL.REVELADO');
    expect(participantSnapshot(engine, botIds[0]).revealed?.winners.length).toBeGreaterThanOrEqual(1);
  });
});

describe('persistencia tras reinicio', () => {
  it('retoma fase, datos y sesión desde SQLite y los respaldos siguen disponibles', async () => {
    const env = createTestEnv({ seed: FLOW_SEED, backupsEnabled: false });
    const engine1 = new GameEngine(env.config);
    const ana = addParticipant(engine1, 'Ana', 20);
    addParticipant(engine1, 'Beto', 22);
    addParticipant(engine1, 'Carla', 30);
    addParticipant(engine1, 'Dora', 40);
    startSurvey(engine1);
    // Enviar picks válidos
    const ids = (engine1.db.prepare('SELECT id FROM participant ORDER BY joined_at').all() as Array<{ id: string }>).map((r) => r.id);
    engine1.submitSurvey(ana.id, { categoryId: 'cat-todos', picks: [ids[1], ids[2], ids[3]] });
    admin(engine1, { type: 'phase:close_survey' });
    admin(engine1, { type: 'phase:start_awards' });
    const version = engine1.getVersion();
    engine1.dispose();
    engine1.db.close();

    // Reabrir con una nueva instancia sobre la misma base
    const env2 = { ...env };
    const engine2 = new GameEngine(env2.config);
    cleanups.push(() => {
      engine2.dispose();
      engine2.db.close();
      env.cleanup();
    });
    expect(engine2.getVersion()).toBe(version);
    expect(engine2.getPhase()).toBe('FINAL.PRESENTACION');
    expect(engine2.authenticateParticipantToken(ana.token)?.name).toBe('Ana');
    expect(participantSnapshot(engine2, ana.id).current?.finalistsTotal).toBeGreaterThanOrEqual(1);
    const adminAfter = adminSnapshot(engine2);
    expect(adminAfter.participants).toHaveLength(4);
  });
});

describe('reglas nuevas: encuesta y desempate', () => {
  it('rechaza elegirse a sí mismo en la encuesta', () => {
    const { engine } = setup(FLOW_SEED);
    const [ana, beto, carla] = ['Ana', 'Beto', 'Carla', 'Diego'].map((n) => addParticipant(engine, n, 22));
    startSurvey(engine);
    expectEngineError(
      () => engine.submitSurvey(ana.id, { categoryId: 'cat-todos', picks: [beto.id, carla.id, ana.id] }),
      'INVALID_PICKS',
    );
  });

  it('quien se une al desempate sin haber votado nunca baja el promedio del equipo', async () => {
    const { engine } = setup(FLOW_SEED, { timing: { countdownMs: 40, tapWindowMs: 300, rouletteMs: 50 } });
    const [ana, beto, carla, diego] = ['Ana', 'Beto', 'Carla', 'Diego'].map((n) => addParticipant(engine, n, 22));
    startSurvey(engine);
    admin(engine, { type: 'phase:close_survey' });
    admin(engine, { type: 'finalists:set', categoryId: 'cat-todos', participantIds: [ana.id, beto.id] });
    admin(engine, { type: 'phase:start_awards' });
    admin(engine, { type: 'final:open_voting' });
    engine.castVote(ana.id, { categoryId: 'cat-todos', round: 1, choiceId: ana.id });
    engine.castVote(beto.id, { categoryId: 'cat-todos', round: 1, choiceId: beto.id });
    admin(engine, { type: 'final:close_voting' });
    admin(engine, { type: 'final:start_tiebreak' });
    const join = (id: string, finalistId: string) =>
      engine.joinTiebreakTeam(id, { categoryId: 'cat-todos', round: 1, attempt: 1, finalistId });
    join(carla.id, ana.id); // se une y casi no toca
    join(diego.id, beto.id); // se une y toca mucho
    admin(engine, { type: 'tiebreak:launch' });
    await sleep(50);
    const tap = (id: string, count: number) =>
      engine.recordTaps(id, { categoryId: 'cat-todos', round: 1, attempt: 1, count });
    tap(ana.id, 4);
    tap(carla.id, 1);
    tap(beto.id, 2);
    tap(diego.id, 5);
    await waitFor(() => adminSnapshot(engine).tiebreak?.status === 'finished', 2000);
    const scores = adminSnapshot(engine).tiebreak!.result!.scores;
    expect(scores.find((r) => r.finalistId === ana.id)).toMatchObject({ taps: 4, base: 1, score: 4 });
    expect(scores.find((r) => r.finalistId === beto.id)).toMatchObject({ taps: 7, base: 2, score: 3.5 });
  });

  it('solo puede unirse al desempate quien vota en la categoría', () => {
    const { engine } = setup(TEST_SEED);
    const [ana, beto] = ['Ana', 'Beto', 'Carla', 'Diego'].map((n) => addParticipant(engine, n, 22));
    const mayor = addParticipant(engine, 'Eva', 40);
    startSurvey(engine);
    admin(engine, { type: 'phase:close_survey' });
    admin(engine, { type: 'finalists:set', categoryId: 'cat-jovenes', participantIds: [ana.id, beto.id] });
    admin(engine, { type: 'phase:start_awards' });
    admin(engine, { type: 'final:open_voting' });
    const round = engine.buildSnapshot({ participantId: ana.id }).round;
    engine.castVote(ana.id, { categoryId: 'cat-jovenes', round, choiceId: ana.id });
    engine.castVote(beto.id, { categoryId: 'cat-jovenes', round, choiceId: beto.id });
    admin(engine, { type: 'final:close_voting' });
    admin(engine, { type: 'final:start_tiebreak' });
    expect(participantSnapshot(engine, mayor.id).tiebreak?.canJoin).toBe(false);
    expectEngineError(
      () =>
        engine.joinTiebreakTeam(mayor.id, {
          categoryId: 'cat-jovenes',
          round,
          attempt: 1,
          finalistId: ana.id,
        }),
      'NOT_ELIGIBLE',
    );
  });
});

describe('orden de categorías', () => {
  it('se puede cambiar antes de la premiación, pero no con la encuesta abierta', () => {
    const { engine } = setup(TEST_SEED);
    const ids = () =>
      [...adminSnapshot(engine).categories]
        .sort((a, b) => a.position - b.position)
        .map((c) => c.id);
    const place = (categoryId: string, beforeCategoryId: string | null) =>
      admin(engine, { type: 'category:place', categoryId, beforeCategoryId });

    place('cat-mayores', 'cat-todos');
    expect(ids()).toEqual(['cat-mayores', 'cat-todos', 'cat-jovenes']);
    place('cat-mayores', null);
    expect(ids()).toEqual(['cat-todos', 'cat-jovenes', 'cat-mayores']);

    addParticipant(engine, 'Ana', 20);
    addParticipant(engine, 'Beto', 22);
    addParticipant(engine, 'Carla', 30);
    addParticipant(engine, 'Diego', 35);
    startSurvey(engine);
    expectEngineError(() => place('cat-jovenes', 'cat-todos'), 'CATEGORIES_LOCKED');
  });
});
