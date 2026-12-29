import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import ffmpegStatic from 'ffmpeg-static';
import { io, type Socket } from 'socket.io-client';
import { afterEach, describe, expect, it } from 'vitest';
import type {
  Ack,
  ClientToServerEvents,
  ServerToClientEvents,
  Snapshot,
  TiebreakProgress,
} from '../shared/protocol';
import { buildApp, type BuiltApp } from '../server/app';
import type { SeedCategory } from '../server/db';
import { jpeg, sleep, waitFor, type TestConfigOptions } from './helpers';

type ClientSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

interface TestClient {
  socket: ClientSocket;
  latest: Snapshot | null;
  progress: TiebreakProgress[];
  recovered: { participantId: string; token: string } | null;
  kicked: { reason: string } | null;
  waitFor: (predicate: (s: Snapshot) => boolean, timeoutMs?: number) => Promise<Snapshot>;
  close: () => void;
}

interface TestServer {
  built: BuiltApp;
  baseUrl: string;
  clients: TestClient[];
  cleanup: () => Promise<void>;
}

const SEED: SeedCategory[] = [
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

const serverCleanups: Array<() => Promise<void>> = [];

afterEach(async () => {
  while (serverCleanups.length > 0) {
    const fn = serverCleanups.pop();
    try {
      await fn?.();
    } catch {
      /* ignore */
    }
  }
});

async function startServer(
  seed: SeedCategory[] = SEED,
  options: TestConfigOptions = {},
): Promise<TestServer> {
  const { createTestEnv } = await import('./helpers');
  const env = createTestEnv({ seed, ...options });
  const built = await buildApp(env.config, {
    serveStatic: false,
    enableBots: false,
    autoStart: true,
  });
  await built.app.listen({ port: 0, host: '127.0.0.1' });
  const address = built.app.server.address();
  if (!address || typeof address === 'string') throw new Error('Sin puerto');
  const baseUrl = `http://127.0.0.1:${address.port}`;
  const server: TestServer = {
    built,
    baseUrl,
    clients: [],
    cleanup: async () => {
      for (const c of server.clients) c.close();
      await built.close();
      env.cleanup();
    },
  };
  serverCleanups.push(server.cleanup);
  return server;
}

async function registerHttp(
  baseUrl: string,
  name: string,
  age: number,
  options: { expectStatus?: number } = {},
): Promise<{ participantId: string; token: string }> {
  const form = new FormData();
  form.append('name', name);
  form.append('age', String(age));
  form.append('photo', new Blob([new Uint8Array(jpeg(`foto-${name}`))], { type: 'image/jpeg' }), 'photo.jpg');
  form.append('thumb', new Blob([new Uint8Array(jpeg(`thumb-${name}`))], { type: 'image/jpeg' }), 'thumb.jpg');
  const res = await fetch(`${baseUrl}/api/register`, { method: 'POST', body: form });
  if (res.status !== (options.expectStatus ?? 201)) {
    throw new Error(`Registro ${name}: estado ${res.status}: ${await res.text()}`);
  }
  return (await res.json()) as { participantId: string; token: string };
}

async function loginAdmin(baseUrl: string, pin = '1234'): Promise<{ token: string; status: number; retryAfterBody?: string }> {
  const res = await fetch(`${baseUrl}/api/admin/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ pin }),
  });
  if (!res.ok) {
    return { token: '', status: res.status, retryAfterBody: await res.text() };
  }
  const data = (await res.json()) as { token: string };
  return { token: data.token, status: res.status };
}

async function connectClient(baseUrl: string): Promise<TestClient> {
  const socket: ClientSocket = io(baseUrl, {
    transports: ['websocket'],
    forceNew: true,
    reconnection: false,
    timeout: 5000,
  });
  const client: TestClient = {
    socket,
    latest: null,
    progress: [],
    recovered: null,
    kicked: null,
    waitFor: async (predicate, timeoutMs = 4000) => {
      let found: Snapshot | null = null;
      await waitFor(() => {
        if (client.latest && predicate(client.latest)) {
          found = client.latest;
          return true;
        }
        return false;
      }, timeoutMs, 5);
      if (!found) throw new Error('Snapshot no encontrado');
      return found;
    },
    close: () => {
      socket.removeAllListeners();
      socket.disconnect();
    },
  };
  socket.on('state:snapshot', (s) => {
    client.latest = s;
  });
  socket.on('tiebreak:progress', (p) => {
    client.progress.push(p);
  });
  socket.on('session:recovered', (p) => {
    client.recovered = p;
  });
  socket.on('session:kicked', (p) => {
    client.kicked = p;
  });
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Tiempo de conexión agotado')), 5000);
    socket.once('connect', () => {
      clearTimeout(timer);
      resolve();
    });
    socket.once('connect_error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
  });
  return client;
}

function emitAck<T extends object>(
  socket: ClientSocket,
  event: keyof ClientToServerEvents,
  payload: unknown,
): Promise<Ack<T>> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`Ack tardío para ${String(event)}`)), 6000);
    const emitter = socket as unknown as {
      emit: (ev: string, data: unknown, cb: (res: Ack<T>) => void) => void;
    };
    emitter.emit(String(event), payload, (res: Ack<T>) => {
      clearTimeout(timer);
      resolve(res);
    });
  });
}

async function connectParticipant(server: TestServer, token: string, participantId: string): Promise<TestClient> {
  const client = await connectClient(server.baseUrl);
  server.clients.push(client);
  const ack = await emitAck<{ version: number }>(client.socket, 'session:hello', { token });
  expect(ack.ok).toBe(true);
  await client.waitFor((s) => s.me?.id === participantId);
  return client;
}

async function connectAdmin(server: TestServer, token: string): Promise<TestClient> {
  const client = await connectClient(server.baseUrl);
  server.clients.push(client);
  const ack = await emitAck<{ version: number }>(client.socket, 'session:hello', { adminToken: token });
  expect(ack.ok).toBe(true);
  await client.waitFor((s) => s.isAdmin === true && Boolean(s.admin));
  return client;
}

async function adminCmd(
  admin: TestClient,
  cmd: Record<string, unknown>,
  expectedVersion?: number,
): Promise<Ack<{ version: number }>> {
  const version = expectedVersion ?? admin.latest?.version ?? 0;
  return emitAck<{ version: number }>(admin.socket, 'admin:command', {
    ...cmd,
    expectedVersion: version,
  });
}

describe('HTTP: registro, fotos, login, exportación y SPA', () => {
  it('registra por multipart, sirve fotos, exige PIN para exportar y bloquea intentos', async () => {
    const server = await startServer(SEED);
    const { baseUrl } = server;

    // Registro correcto
    const ana = await registerHttp(baseUrl, 'Ana', 20);
    expect(ana.participantId).toBeTruthy();
    expect(ana.token.length).toBeGreaterThan(20);

    // Nombre duplicado
    const formDup = new FormData();
    formDup.append('name', 'ana');
    formDup.append('age', '22');
    formDup.append('photo', new Blob([new Uint8Array(jpeg('x'))], { type: 'image/jpeg' }), 'p.jpg');
    formDup.append('thumb', new Blob([new Uint8Array(jpeg('y'))], { type: 'image/jpeg' }), 't.jpg');
    const dupRes = await fetch(`${baseUrl}/api/register`, { method: 'POST', body: formDup });
    expect(dupRes.status).toBe(409);
    expect(await dupRes.json()).toMatchObject({ error: 'NAME_TAKEN' });

    // Sin foto
    const formMissing = new FormData();
    formMissing.append('name', 'Beto');
    formMissing.append('age', '22');
    const missRes = await fetch(`${baseUrl}/api/register`, { method: 'POST', body: formMissing });
    expect(missRes.status).toBe(400);

    // Foto
    const photoRes = await fetch(`${baseUrl}/api/photos/${ana.participantId}`);
    expect(photoRes.status).toBe(200);
    expect(photoRes.headers.get('content-type')).toContain('image/jpeg');
    const bytes = new Uint8Array(await photoRes.arrayBuffer());
    expect(bytes[0]).toBe(0xff);
    expect(bytes[1]).toBe(0xd8);
    const thumbRes = await fetch(`${baseUrl}/api/photos/${ana.participantId}?size=thumb`);
    expect(thumbRes.status).toBe(200);
    expect((await fetch(`${baseUrl}/api/photos/no-existe`)).status).toBe(404);

    // Login y exportación
    const bad = await loginAdmin(baseUrl, '0000');
    expect(bad.status).toBe(401);
    const login = await loginAdmin(baseUrl, '1234');
    expect(login.status).toBe(200);

    const noAuth = await fetch(`${baseUrl}/api/admin/export`);
    expect(noAuth.status).toBe(401);

    const authHeader = { Authorization: `Bearer ${login.token}` };
    const expJson = await fetch(`${baseUrl}/api/admin/export?format=json`, { headers: authHeader });
    expect(expJson.status).toBe(200);
    expect(expJson.headers.get('content-disposition')).toContain('.json');
    const exported = (await expJson.json()) as {
      participants: Array<{ name: string; age: number }>;
      categories: Array<{ id: string; name: string }>;
    };
    expect(exported.participants.map((p) => p.name)).toEqual(['Ana']);
    expect(exported.participants[0].age).toBe(20);
    expect(exported.categories[0].name).toBe('Categoría todos');

    const expCsv = await fetch(`${baseUrl}/api/admin/export?format=csv`, { headers: authHeader });
    expect(expCsv.status).toBe(200);
    expect(expCsv.headers.get('content-type')).toContain('text/csv');
    expect(await expCsv.text()).toContain('Categoría todos');

    // Cookie de sesión también autoriza
    const expCookie = await fetch(`${baseUrl}/api/admin/export`, {
      headers: { Cookie: `vot_admin=${login.token}` },
    });
    expect(expCookie.status).toBe(200);

    // Logout invalida el token
    const logout = await fetch(`${baseUrl}/api/admin/logout`, {
      method: 'POST',
      headers: authHeader,
    });
    expect(logout.status).toBe(200);
    const afterLogout = await fetch(`${baseUrl}/api/admin/export`, { headers: authHeader });
    expect(afterLogout.status).toBe(401);

    // Health
    const health = (await (await fetch(`${baseUrl}/api/health`)).json()) as {
      ok: boolean;
      phase: string;
      testMode: boolean;
    };
    expect(health).toMatchObject({ ok: true, phase: 'LOBBY', testMode: true });
  });

  it('sirve index.html para rutas SPA como /admin cuando existe el build', async () => {
    const { createTestEnv } = await import('./helpers');
    const env = createTestEnv({ seed: SEED });
    const distDir = path.join(env.dir, 'dist');
    mkdirSync(distDir, { recursive: true });
    writeFileSync(path.join(distDir, 'index.html'), '<!doctype html><title>SPA OK</title>', 'utf8');
    env.config.distDir = distDir;
    const built = await buildApp(env.config, { serveStatic: true, enableBots: false });
    await built.app.listen({ port: 0, host: '127.0.0.1' });
    serverCleanups.push(async () => {
      await built.close();
      env.cleanup();
    });
    const address = built.app.server.address();
    if (!address || typeof address === 'string') throw new Error('Sin puerto');
    const base = `http://127.0.0.1:${address.port}`;
    const root = await fetch(`${base}/`);
    expect(root.status).toBe(200);
    expect(await root.text()).toContain('SPA OK');
    const admin = await fetch(`${base}/admin`);
    expect(admin.status).toBe(200);
    expect(await admin.text()).toContain('SPA OK');
    const api404 = await fetch(`${base}/api/no-existe`);
    expect(api404.status).toBe(404);
  });

  it('bloquea el PIN tras 5 intentos fallidos', async () => {
    const server = await startServer(SEED);
    for (let i = 0; i < 5; i += 1) {
      const bad = await loginAdmin(server.baseUrl, '0000');
      expect(bad.status).toBe(401);
    }
    const locked = await loginAdmin(server.baseUrl, '1234');
    expect(locked.status).toBe(429);
    expect(locked.retryAfterBody).toContain('TOO_MANY_ATTEMPTS');
  });
});

describe('Socket.IO: juego completo, presencia, recuperación y expulsión', () => {
  it('sincroniza fases, votos, desempate, revelación, exportación y recuperación', async () => {
    const server = await startServer(SEED);
    const { baseUrl } = server;
    const ana = await registerHttp(baseUrl, 'Ana', 20);
    const beto = await registerHttp(baseUrl, 'Beto', 22);
    const carla = await registerHttp(baseUrl, 'Carla', 30);
    const diego = await registerHttp(baseUrl, 'Diego', 35);
    const login = await loginAdmin(baseUrl);
    const admin = await connectAdmin(server, login.token);
    const cAna = await connectParticipant(server, ana.token, ana.participantId);
    const cBeto = await connectParticipant(server, beto.token, beto.participantId);
    const cCarla = await connectParticipant(server, carla.token, carla.participantId);
    const cDiego = await connectParticipant(server, diego.token, diego.participantId);

    await admin.waitFor((s) => (s.admin?.participants.filter((p) => p.connected).length ?? 0) === 4);

    // Empezar encuesta
    let ack = await adminCmd(admin, { type: 'phase:start_survey' });
    expect(ack.ok).toBe(true);
    await cAna.waitFor((s) => s.phase === 'ENCUESTA');

    // Doble toque / versión obsoleta
    const stale = await adminCmd(admin, { type: 'phase:close_survey' }, admin.latest!.version - 1);
    expect(stale).toMatchObject({ ok: false, code: 'STALE_STATE' });

    // Encuesta por sockets, incluyendo reintento idempotente
    const picksFor = (self: string, other1: string, other2: string, third: string): [string, string, string] => [
      other1,
      other2,
      third,
    ];
    const anaPicks = picksFor(ana.participantId, beto.participantId, carla.participantId, diego.participantId);
    const betoPicks = picksFor(beto.participantId, ana.participantId, carla.participantId, diego.participantId);
    const carlaPicks = picksFor(carla.participantId, ana.participantId, beto.participantId, diego.participantId);
    const diegoPicks = picksFor(diego.participantId, beto.participantId, ana.participantId, carla.participantId);

    ack = await emitAck<{ version: number }>(cAna.socket, 'survey:submit', {
      categoryId: 'cat-todos',
      picks: anaPicks,
    });
    expect(ack.ok).toBe(true);
    const retry = await emitAck<{ version: number }>(cAna.socket, 'survey:submit', {
      categoryId: 'cat-todos',
      picks: anaPicks,
    });
    expect(retry.ok).toBe(true);
    await emitAck(cBeto.socket, 'survey:submit', { categoryId: 'cat-todos', picks: betoPicks });
    await emitAck(cCarla.socket, 'survey:submit', { categoryId: 'cat-todos', picks: carlaPicks });
    await emitAck(cDiego.socket, 'survey:submit', { categoryId: 'cat-todos', picks: diegoPicks });
    await admin.waitFor((s) => s.admin?.surveyStats.completed === 4);

    // Cerrar encuesta y ajustar finalistas
    ack = await adminCmd(admin, { type: 'phase:close_survey' });
    expect(ack.ok).toBe(true);
    const closedVersion = ack.ok ? ack.version : -1;
    await admin.waitFor((s) => s.phase === 'REVISION' && s.version === closedVersion);
    ack = await adminCmd(admin, {
      type: 'finalists:set',
      categoryId: 'cat-todos',
      participantIds: [ana.participantId, beto.participantId],
    });
    expect(ack.ok).toBe(true);
    await cAna.waitFor((s) => s.phase === 'REVISION');

    ack = await adminCmd(admin, { type: 'phase:start_awards' });
    expect(ack.ok).toBe(true);
    await cAna.waitFor((s) => s.phase === 'FINAL.PRESENTACION');
    const presentationOrder = cAna.latest!.current!.finalists.map((f) => f.id);
    expect(new Set(presentationOrder)).toEqual(new Set([ana.participantId, beto.participantId]));
    expect(cBeto.latest!.current!.finalists.map((f) => f.id)).toEqual(presentationOrder);

    ack = await adminCmd(admin, { type: 'final:open_voting' });
    expect(ack.ok).toBe(true);
    await cAna.waitFor((s) => s.phase === 'FINAL.VOTANDO');

    const aliceChoice = ana.participantId;
    const betoChoice = beto.participantId;
    const voteAck = await emitAck<{ version: number; already?: boolean }>(cAna.socket, 'vote:cast', {
      categoryId: 'cat-todos',
      round: cAna.latest!.round,
      choiceId: aliceChoice,
    });
    expect(voteAck.ok).toBe(true);
    const voteRetry = await emitAck<{ version: number; already?: boolean }>(cAna.socket, 'vote:cast', {
      categoryId: 'cat-todos',
      round: cAna.latest!.round,
      choiceId: aliceChoice,
    });
    expect(voteRetry).toMatchObject({ ok: true, already: true });
    const locked = await emitAck(cAna.socket, 'vote:cast', {
      categoryId: 'cat-todos',
      round: cAna.latest!.round,
      choiceId: betoChoice,
    });
    expect(locked).toMatchObject({ ok: false, code: 'VOTE_LOCKED' });

    await emitAck(cBeto.socket, 'vote:cast', {
      categoryId: 'cat-todos',
      round: cBeto.latest!.round,
      choiceId: aliceChoice,
    });
    await emitAck(cCarla.socket, 'vote:cast', {
      categoryId: 'cat-todos',
      round: cCarla.latest!.round,
      choiceId: betoChoice,
    });
    await emitAck(cDiego.socket, 'vote:cast', {
      categoryId: 'cat-todos',
      round: cDiego.latest!.round,
      choiceId: betoChoice,
    });
    await admin.waitFor((s) => s.admin?.voting?.votedCount === 4);
    // Participante nunca ve conteos antes de revelar
    expect(JSON.stringify(cAna.latest)).not.toContain('"votes"');
    expect(cAna.latest!.admin).toBeUndefined();

    ack = await adminCmd(admin, { type: 'final:close_voting' });
    expect(ack.ok).toBe(true);
    await admin.waitFor((s) => s.phase === 'FINAL.CERRADA' && s.admin?.closedOutcome === 'tie');

    ack = await adminCmd(admin, { type: 'final:start_tiebreak' });
    expect(ack.ok).toBe(true);
    await cAna.waitFor((s) => s.phase === 'FINAL.DESEMPATE' && s.tiebreak?.status === 'ready');
    expect(cAna.latest!.tiebreak?.myTeamId).toBe(ana.participantId);
    expect(cCarla.latest!.tiebreak?.myTeamId).toBe(beto.participantId);

    ack = await adminCmd(admin, { type: 'tiebreak:launch' });
    expect(ack.ok).toBe(true);
    await admin.waitFor((s) => s.tiebreak?.status === 'countdown');
    await admin.waitFor((s) => s.tiebreak?.status === 'active', 2000);

    // Toques por socket: primer lote aceptado, reintento con mismo seq no duplica
    const tap1 = await emitAck<{ accepted: number; serverTime: number }>(cAna.socket, 'tiebreak:taps', {
      categoryId: 'cat-todos',
      round: cAna.latest!.round,
      attempt: 1,
      seq: 1,
      count: 5,
    });
    expect(tap1.ok).toBe(true);
    if (tap1.ok) expect(tap1.accepted).toBeGreaterThan(0);
    const tapDup = await emitAck<{ accepted: number; serverTime: number }>(cAna.socket, 'tiebreak:taps', {
      categoryId: 'cat-todos',
      round: cAna.latest!.round,
      attempt: 1,
      seq: 1,
      count: 5,
    });
    expect(tapDup).toMatchObject({ ok: true, accepted: 0 });

    await emitAck(cBeto.socket, 'tiebreak:taps', {
      categoryId: 'cat-todos',
      round: 1,
      attempt: 1,
      seq: 1,
      count: 5,
    });
    await emitAck(cCarla.socket, 'tiebreak:taps', {
      categoryId: 'cat-todos',
      round: 1,
      attempt: 1,
      seq: 1,
      count: 5,
    });
    await emitAck(cDiego.socket, 'tiebreak:taps', {
      categoryId: 'cat-todos',
      round: 1,
      attempt: 1,
      seq: 1,
      count: 5,
    });

    await waitFor(() => admin.latest?.tiebreak?.status === 'finished', 3000);
    expect(admin.latest!.tiebreak?.result?.tied).toBe(true);
    await sleep(150);
    expect(admin.progress.length).toBeGreaterThan(0);

    // Repetir intento y sortear
    ack = await adminCmd(admin, { type: 'tiebreak:repeat' });
    expect(ack.ok).toBe(true);
    await admin.waitFor((s) => s.tiebreak?.attempt === 2 && s.tiebreak.status === 'active', 2000);
    for (const c of [cAna, cBeto, cCarla, cDiego]) {
      await emitAck(c.socket, 'tiebreak:taps', {
        categoryId: 'cat-todos',
        round: 1,
        attempt: 2,
        seq: 1,
        count: 4,
      });
    }
    await waitFor(() => admin.latest?.tiebreak?.status === 'finished', 3000);
    expect(admin.latest!.tiebreak?.result?.tied).toBe(true);

    ack = await adminCmd(admin, { type: 'tiebreak:roulette' });
    expect(ack.ok).toBe(true);
    await admin.waitFor((s) => s.tiebreak?.status === 'resolved', 3000);
    const winnerIds = admin.latest!.admin!.tiebreak!.winnerIds!;
    expect(winnerIds).toHaveLength(1);
    // Participante no ve el resultado antes de revelar
    expect(cAna.latest!.tiebreak?.status).toBe('resolved');
    expect(JSON.stringify(cAna.latest)).not.toContain('winnerIds');

    ack = await adminCmd(admin, { type: 'final:reveal' });
    expect(ack.ok).toBe(true);
    const revealed = await cAna.waitFor((s) => s.phase === 'FINAL.REVELADO' && Boolean(s.revealed));
    expect(revealed.revealed?.winners[0].id).toBe(winnerIds[0]);
    expect(revealed.revealed?.method).toBe('sorteo');
    expect(revealed.revealed?.counts.map((c) => c.votes)).toEqual([2, 2]);

    ack = await adminCmd(admin, { type: 'final:next_category' });
    expect(ack.ok).toBe(true);
    await cAna.waitFor((s) => s.phase === 'FIN' && Boolean(s.gallery));

    // Exportación por HTTP con token de admin
    const exp = await fetch(`${baseUrl}/api/admin/export?format=json`, {
      headers: { Authorization: `Bearer ${login.token}` },
    });
    expect(exp.status).toBe(200);
    const exported = (await exp.json()) as {
      phase: string;
      categories: Array<{ winners: Array<{ id: string }> }>;
    };
    expect(exported.phase).toBe('FIN');
    expect(exported.categories[0].winners[0].id).toBe(winnerIds[0]);

    // Recuperación de sesión: nuevo dispositivo solicita, admin aprueba, viejo socket es expulsado
    const anaNew = await connectClient(baseUrl);
    server.clients.push(anaNew);
    const helloAnon = await emitAck<{ version: number }>(anaNew.socket, 'session:hello', {});
    expect(helloAnon.ok).toBe(true);
    await anaNew.waitFor((s) => s.me === null);
    const rec = await emitAck<{ participantId: string }>(anaNew.socket, 'session:recover', { name: 'Ana' });
    expect(rec).toMatchObject({ ok: true, participantId: ana.participantId });
    await admin.waitFor((s) => s.admin?.pendingRecovery.some((r) => r.participantId === ana.participantId) === true);

    ack = await adminCmd(admin, { type: 'recovery:approve', participantId: ana.participantId });
    expect(ack.ok).toBe(true);
    await waitFor(() => anaNew.recovered !== null, 2000);
    await waitFor(() => cAna.kicked?.reason === 'recovery', 2000);
    expect(anaNew.recovered?.participantId).toBe(ana.participantId);

    // El nuevo token funciona; el viejo ya no
    const helloOld = await emitAck<{ version: number }>(cAna.socket, 'session:hello', { token: ana.token });
    expect(helloOld.ok).toBe(true);
    await cAna.waitFor((s) => s.me === null);
    const helloNew = await emitAck<{ version: number }>(anaNew.socket, 'session:hello', {
      token: anaNew.recovered!.token,
    });
    expect(helloNew.ok).toBe(true);
    await anaNew.waitFor((s) => s.me?.id === ana.participantId);

    // Quitar participante: su sesión se cierra y el admin lo ve inactivo
    ack = await adminCmd(admin, { type: 'participant:remove', participantId: beto.participantId });
    // En FIN no se puede quitar (fase final); primero volver al lobby
    expect(ack).toMatchObject({ ok: false, code: 'PARTICIPANT_LOCKED' });
    ack = await adminCmd(admin, { type: 'back:lobby' });
    expect(ack.ok).toBe(true);
    ack = await adminCmd(admin, { type: 'participant:remove', participantId: beto.participantId });
    expect(ack.ok).toBe(true);
    await waitFor(() => cBeto.kicked?.reason === 'removed', 2000);
    await admin.waitFor((s) => s.admin?.participants.find((p) => p.id === beto.participantId)?.active === false);
    ack = await adminCmd(admin, { type: 'participant:restore', participantId: beto.participantId });
    expect(ack.ok).toBe(true);
  });
});

describe('cántico de victoria', () => {
  const ffmpeg = ffmpegStatic as unknown as string;

  /** Genera lo que mandaría la cámara de un celular: un video con sonido. */
  function phoneVideo(seconds: number): Uint8Array<ArrayBuffer> {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'video-prueba-'));
    const out = path.join(dir, 'grito.mov');
    execFileSync(ffmpeg, [
      '-loglevel', 'error',
      '-f', 'lavfi', '-i', `testsrc=size=320x240:rate=15:duration=${seconds}`,
      '-f', 'lavfi', '-i', `sine=frequency=440:duration=${seconds}`,
      '-c:v', 'mpeg4', '-c:a', 'aac', '-shortest', out,
    ]);
    const bytes = new Uint8Array(readFileSync(out));
    rmSync(dir, { recursive: true, force: true });
    return bytes;
  }

  async function register(baseUrl: string, name: string, audio: Uint8Array<ArrayBuffer>) {
    const form = new FormData();
    form.append('name', name);
    form.append('age', '22');
    form.append('photo', new Blob([new Uint8Array(jpeg('f'))], { type: 'image/jpeg' }), 'photo.jpg');
    form.append('thumb', new Blob([new Uint8Array(jpeg('t'))], { type: 'image/jpeg' }), 'thumb.jpg');
    form.append('audio', new Blob([audio], { type: 'video/quicktime' }), 'cantico.mov');
    return fetch(`${baseUrl}/api/register`, { method: 'POST', body: form });
  }

  it('convierte un video del celular en MP3 y lo sirve por partes (lo exige Safari)', async () => {
    const server = await startServer();
    const res = await register(server.baseUrl, 'Grito', phoneVideo(12));
    expect(res.status).toBe(201);
    const { participantId } = (await res.json()) as { participantId: string };
    const url = `${server.baseUrl}/api/audio/${participantId}`;

    const whole = await fetch(url);
    expect(whole.headers.get('content-type')).toBe('audio/mpeg');
    expect(whole.headers.get('accept-ranges')).toBe('bytes');
    const size = (await whole.arrayBuffer()).byteLength;
    expect(whole.headers.get('content-length')).toBe(String(size));
    // recortado a 10 s: ~160 KB a 128 kbps
    expect(size).toBeGreaterThan(100_000);
    expect(size).toBeLessThan(200_000);

    const part = await fetch(url, { headers: { Range: 'bytes=0-1' } });
    expect(part.status).toBe(206);
    expect(part.headers.get('content-range')).toBe(`bytes 0-1/${size}`);
    expect((await part.arrayBuffer()).byteLength).toBe(2);

    const tail = await fetch(url, { headers: { Range: 'bytes=-10' } });
    expect((await tail.arrayBuffer()).byteLength).toBe(10);
    expect((await fetch(url, { headers: { Range: `bytes=${size}-` } })).status).toBe(416);
  });

  it('rechaza con un mensaje claro un archivo sin sonido utilizable', async () => {
    const server = await startServer();
    const res = await register(server.baseUrl, 'Mudo', new TextEncoder().encode('#EXTM3U\nfile:///etc/hostname\n'));
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ error: 'INVALID_AUDIO' });
  });
});
