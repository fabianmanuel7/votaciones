import { afterEach, describe, expect, it } from 'vitest';
import { buildApp, type BuiltApp } from '../server/app';
import type { SeedCategory } from '../server/db';
import { createTestEnv, jpeg } from './helpers';

const SEED: SeedCategory[] = [
  { id: 'c', name: 'Categoría', voters: 'todos', nominees: 'todos', position: 1, finalistsCount: 4, enabled: true },
];

let cleanup: (() => Promise<void>) | null = null;
afterEach(async () => {
  await cleanup?.();
  cleanup = null;
});

async function start() {
  const env = createTestEnv({ seed: SEED });
  const built: BuiltApp = await buildApp(env.config, { serveStatic: false, enableBots: false });
  await built.app.ready();
  cleanup = async () => {
    await built.close();
    env.cleanup();
  };
  const url = await built.app.listen({ port: 0, host: '127.0.0.1' });
  return { built, url };
}

function form(name: string) {
  const data = new FormData();
  data.append('name', name);
  data.append('age', '40');
  data.append('photo', new Blob([new Uint8Array(jpeg('f'))], { type: 'image/jpeg' }), 'photo.jpg');
  data.append('thumb', new Blob([new Uint8Array(jpeg('t'))], { type: 'image/jpeg' }), 'thumb.jpg');
  return data;
}

async function register(url: string, path: string, name: string, token?: string) {
  return fetch(`${url}${path}`, {
    method: 'POST',
    body: form(name),
    headers: token ? { Authorization: `Bearer ${token}` } : undefined,
  });
}

describe('personas sin celular', () => {
  it('solo el administrador las agrega; se pueden nominar pero no se les espera', async () => {
    const { built, url } = await start();
    const { engine } = built;

    expect((await register(url, '/api/admin/participants', 'Abuela')).status).toBe(401);

    const admin = engine.loginAdmin('1234', '127.0.0.1').token;
    const added = await register(url, '/api/admin/participants', 'Abuela', admin);
    expect(added.status).toBe(201);
    // No debe pisar la sesión de quien administra desde su celular.
    expect(added.headers.get('set-cookie')).toBeNull();
    const abuela = (await added.json()) as { participantId: string; token: string };
    expect(abuela.token).toBe('');

    const phones: string[] = [];
    for (const name of ['Ana', 'Beto', 'Carla']) {
      const res = await register(url, '/api/register', name);
      phones.push(((await res.json()) as { participantId: string }).participantId);
    }
    const [ana, beto, carla] = phones;

    const run = (type: 'phase:start_survey' | 'phase:close_survey' | 'phase:start_awards' | 'final:reveal_next_finalist' | 'final:open_voting') =>
      engine.executeAdminCommand({ type, expectedVersion: engine.getVersion() });

    run('phase:start_survey');
    const snapshot = engine.buildSnapshot({ participantId: ana, isAdmin: true });
    expect(snapshot.participants.map((p) => p.id)).toContain(abuela.participantId);
    expect(snapshot.survey?.totalActive).toBe(3);

    for (const voter of phones) {
      const others = [abuela.participantId, ...phones.filter((id) => id !== voter)];
      engine.submitSurvey(voter, { categoryId: 'c', picks: [others[0], others[1], others[2]] });
    }
    const done = engine.buildSnapshot({ participantId: ana });
    expect(done.survey?.completedCount).toBe(3);

    run('phase:close_survey');
    run('phase:start_awards');
    for (let i = 0; i < 4; i += 1) run('final:reveal_next_finalist');
    run('final:open_voting');
    const vote = (voter: string, choiceId: string) =>
      engine.castVote(voter, { categoryId: 'c', round: engine.buildSnapshot().round, choiceId });
    vote(ana, abuela.participantId);
    vote(beto, abuela.participantId);
    vote(carla, ana);
    expect(engine.buildSnapshot({ isAdmin: true }).admin?.voting?.missingIds).toEqual([]);
    expect(() => vote(abuela.participantId, ana)).toThrow();
  });

  it('si después entra desde un celular, pasa a votar como los demás', async () => {
    const { built, url } = await start();
    const { engine } = built;
    const admin = engine.loginAdmin('1234', '127.0.0.1').token;
    const res = await register(url, '/api/admin/participants', 'Tío Pacho', admin);
    const { participantId } = (await res.json()) as { participantId: string };

    engine.requestRecovery('tío pacho');
    const { token } = engine.approveRecovery(participantId);
    expect(engine.authenticateParticipantToken(token)?.no_phone).toBe(0);
  });
});
