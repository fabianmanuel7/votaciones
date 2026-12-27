import { io, type Socket } from 'socket.io-client';
import { afterEach, describe, expect, it } from 'vitest';
import type {
  Ack,
  ClientToServerEvents,
  ServerToClientEvents,
  Snapshot,
} from '../shared/protocol';
import { buildApp, type BuiltApp } from '../server/app';
import type { SeedCategory } from '../server/db';
import { createTestEnv, jpeg, waitFor } from './helpers';

type ClientSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

interface LoadClient {
  id: string;
  token: string;
  age: number;
  socket: ClientSocket;
  latest: Snapshot | null;
  waitFor: (predicate: (s: Snapshot) => boolean, timeoutMs?: number) => Promise<void>;
}

const SEED: SeedCategory[] = [
  {
    id: 'cat-todos',
    name: 'Categoría todos',
    voters: 'todos',
    nominees: 'todos',
    position: 1,
    finalistsCount: 6,
    enabled: true,
  },
  {
    id: 'cat-jovenes',
    name: 'Categoría jóvenes',
    voters: 'jovenes',
    nominees: 'todos',
    position: 2,
    finalistsCount: 6,
    enabled: true,
  },
  {
    id: 'cat-mayores',
    name: 'Categoría mayores',
    voters: 'mayores',
    nominees: 'todos',
    position: 3,
    finalistsCount: 6,
    enabled: true,
  },
];

const cleanupFns: Array<() => Promise<void>> = [];

afterEach(async () => {
  while (cleanupFns.length > 0) {
    const fn = cleanupFns.pop();
    try {
      await fn?.();
    } catch {
      /* ignore */
    }
  }
});

function emitAck<T extends object>(
  socket: ClientSocket,
  event: keyof ClientToServerEvents,
  payload: unknown,
): Promise<Ack<T>> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`Ack tardío: ${String(event)}`)), 15000);
    const emitter = socket as unknown as {
      emit: (ev: string, data: unknown, cb: (res: Ack<T>) => void) => void;
    };
    emitter.emit(String(event), payload, (res: Ack<T>) => {
      clearTimeout(timer);
      resolve(res);
    });
  });
}

describe('carga: 50 clientes simulados', () => {
  it(
    '50 participantes completan registro, encuesta, 3 finales y galería sin errores',
    async () => {
      const env = createTestEnv({ seed: SEED, timing: { countdownMs: 3000, tapWindowMs: 10000, rouletteMs: 3000 } });
      const built: BuiltApp = await buildApp(env.config, {
        serveStatic: false,
        enableBots: false,
        autoStart: true,
      });
      await built.app.listen({ port: 0, host: '127.0.0.1' });
      const address = built.app.server.address();
      if (!address || typeof address === 'string') throw new Error('Sin puerto');
      const baseUrl = `http://127.0.0.1:${address.port}`;

      const clients: LoadClient[] = [];
      const closeAll = async () => {
        for (const c of clients) {
          c.socket.removeAllListeners();
          c.socket.disconnect();
        }
        await built.close();
        env.cleanup();
      };
      cleanupFns.push(closeAll);

      const N = 50;

      // 1) Registro HTTP en paralelo
      const registered = await Promise.all(
        Array.from({ length: N }, async (_, i) => {
          const age = i % 2 === 0 ? 20 + (i % 6) : 26 + (i % 10);
          const form = new FormData();
          form.append('name', `Jugador ${i + 1}`);
          form.append('age', String(age));
          form.append(
            'photo',
            new Blob([new Uint8Array(jpeg(`foto-${i}`))], { type: 'image/jpeg' }),
            'photo.jpg',
          );
          form.append(
            'thumb',
            new Blob([new Uint8Array(jpeg(`thumb-${i}`))], { type: 'image/jpeg' }),
            'thumb.jpg',
          );
          const res = await fetch(`${baseUrl}/api/register`, { method: 'POST', body: form });
          if (res.status !== 201) throw new Error(`Registro ${i} falló: ${res.status} ${await res.text()}`);
          const data = (await res.json()) as { participantId: string; token: string };
          return { id: data.participantId, token: data.token, age };
        }),
      );

      // 50 conexiones Socket.IO
      await Promise.all(
        registered.map(async (reg) => {
          const socket: ClientSocket = io(baseUrl, {
            transports: ['websocket'],
            forceNew: true,
            reconnection: false,
            timeout: 10000,
          });
          const client: LoadClient = {
            id: reg.id,
            token: reg.token,
            age: reg.age,
            socket,
            latest: null,
            waitFor: async (predicate, timeoutMs = 15000) => {
              await waitFor(
                () => Boolean(client.latest && predicate(client.latest)),
                timeoutMs,
                3,
              );
            },
          };
          socket.on('state:snapshot', (s) => {
            client.latest = s;
          });
          await new Promise<void>((resolve, reject) => {
            const timer = setTimeout(() => reject(new Error('connect timeout')), 10000);
            socket.once('connect', () => {
              clearTimeout(timer);
              resolve();
            });
            socket.once('connect_error', (err) => {
              clearTimeout(timer);
              reject(err);
            });
          });
          clients.push(client);
          const hello = await emitAck<{ version: number }>(socket, 'session:hello', {
            token: reg.token,
          });
          if (!hello.ok) throw new Error(`hello falló: ${hello.code}`);
          await client.waitFor((s) => s.me?.id === reg.id);
        }),
      );
      expect(clients).toHaveLength(N);

      // Admin por HTTP + socket
      const loginRes = await fetch(`${baseUrl}/api/admin/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pin: '1234' }),
      });
      expect(loginRes.status).toBe(200);
      const { token: adminToken } = (await loginRes.json()) as { token: string };
      const adminSocket: ClientSocket = io(baseUrl, {
        transports: ['websocket'],
        forceNew: true,
        reconnection: false,
      });
      let adminLatest: Snapshot | null = null;
      adminSocket.on('state:snapshot', (s) => {
        adminLatest = s;
      });
      clients.push({
        id: 'admin',
        token: '',
        age: 0,
        socket: adminSocket,
        get latest() {
          return adminLatest;
        },
        set latest(v: Snapshot | null) {
          adminLatest = v;
        },
        waitFor: async (predicate, timeoutMs = 15000) => {
          await waitFor(() => Boolean(adminLatest && predicate(adminLatest)), timeoutMs, 3);
        },
      });
      const adminClient = clients[clients.length - 1];
      await new Promise<void>((resolve, reject) => {
        adminSocket.once('connect', () => resolve());
        adminSocket.once('connect_error', reject);
      });
      const adminHello = await emitAck<{ version: number }>(adminSocket, 'session:hello', {
        adminToken,
      });
      expect(adminHello.ok).toBe(true);
      await adminClient.waitFor((s) => s.isAdmin && Boolean(s.admin));
      await adminClient.waitFor(
        (s) => s.admin?.participants.filter((p) => p.connected).length === N,
      );

      const adminCmd = async (cmd: Record<string, unknown>) => {
        const ack = await emitAck<{ version: number }>(adminSocket, 'admin:command', {
          ...cmd,
          expectedVersion: adminLatest!.version,
        });
        if (!ack.ok) throw new Error(`admin ${String(cmd.type)} falló: ${ack.code} ${ack.message}`);
        return ack;
      };

      // 2) Encuesta
      await adminCmd({ type: 'phase:start_survey' });
      await Promise.all(clients.slice(0, N).map((c) => c.waitFor((s) => s.phase === 'ENCUESTA')));
      const firstIds = clients.slice(0, N).map((c) => c.id);
      await Promise.all(
        clients.slice(0, N).map(async (c, i) => {
          const picks: [string, string, string] = [
            firstIds[(i + 1) % N],
            firstIds[(i + 7) % N],
            firstIds[(i + 13) % N],
          ];
          for (const categoryId of ['cat-todos', 'cat-jovenes', 'cat-mayores']) {
            const ack = await emitAck<{ version: number }>(c.socket, 'survey:submit', {
              categoryId,
              picks,
            });
            if (!ack.ok) throw new Error(`survey ${i} ${categoryId}: ${ack.code} ${ack.message}`);
          }
        }),
      );
      await adminClient.waitFor((s) => s.admin?.surveyStats.completed === N, 30000);

      await adminCmd({ type: 'phase:close_survey' });
      await adminClient.waitFor((s) => s.phase === 'REVISION');
      const categories = adminLatest!.admin!.categories;
      for (const cat of categories) {
        expect(cat.finalists.length).toBeGreaterThanOrEqual(2);
      }
      // Los finalistas se calculan por puntos; para la prueba de carga fijamos 2 por categoría
      // y así garantizar un ganador único con todos los votos al primero.
      const activeIds = adminLatest!.admin!.participants
        .filter((p) => p.active)
        .sort((a, b) => a.name.localeCompare(b.name, 'es'))
        .map((p) => p.id);
      const finalTwo = [activeIds[0], activeIds[1]];
      for (const cat of categories) {
        await adminCmd({
          type: 'finalists:set',
          categoryId: cat.id,
          participantIds: finalTwo,
        });
      }
      await adminCmd({ type: 'phase:start_awards' });

      // 3) Tres categorías: presentación, votación, cierre, revelación
      const chosenByCategory: string[] = [];
      for (let catIndex = 0; catIndex < 3; catIndex += 1) {
        await Promise.all(
          clients.slice(0, N).map((c) => c.waitFor((s) => s.phase === 'FINAL.PRESENTACION')),
        );
        await adminCmd({ type: 'final:open_voting' });
        await Promise.all(
          clients.slice(0, N).map((c) => c.waitFor((s) => s.phase === 'FINAL.VOTANDO')),
        );
        const eligibleClients = clients.slice(0, N).filter((c) => c.latest!.me?.canVoteCurrent);
        if (catIndex === 0) {
          expect(eligibleClients).toHaveLength(N);
        } else {
          expect(eligibleClients.length).toBeGreaterThan(0);
          expect(eligibleClients.length).toBeLessThan(N);
        }
        // Todos los finalistas de la boleta deben estar en el mismo orden para todos.
        const finalistOrder = clients[0].latest!.current!.finalists.map((f) => f.id);
        expect(finalistOrder).toHaveLength(2);
        for (const c of clients.slice(0, N)) {
          expect(c.latest!.current!.finalists.map((f) => f.id)).toEqual(finalistOrder);
        }
        const chosen = finalistOrder[0];
        chosenByCategory.push(chosen);
        await Promise.all(
          eligibleClients.map(async (c) => {
            const ack = await emitAck<{ version: number }>(c.socket, 'vote:cast', {
              categoryId: c.latest!.categoryId,
              round: c.latest!.round,
              choiceId: chosen,
            });
            if (!ack.ok) throw new Error(`vote ${c.id}: ${ack.code} ${ack.message}`);
          }),
        );
        await adminClient.waitFor(
          (s) =>
            s.admin?.voting?.eligibleCount === eligibleClients.length &&
            s.admin.voting.votedCount === eligibleClients.length,
          20000,
        );
        await adminCmd({ type: 'final:close_voting' });
        await adminClient.waitFor((s) => s.phase === 'FINAL.CERRADA');
        await adminCmd({ type: 'final:reveal' });
        await Promise.all(
          clients.slice(0, N).map((c) =>
            c.waitFor(
              (s) =>
                s.phase === 'FINAL.REVELADO' &&
                s.revealed?.winners[0]?.id === chosen,
            ),
          ),
        );
        await adminCmd({ type: 'final:next_category' });
      }

      // 4) Galería final y comprobaciones
      await Promise.all(
        clients.slice(0, N).map((c) =>
          c.waitFor((s) => s.phase === 'FIN' && (s.gallery?.length ?? 0) === 3),
        ),
      );
      const finalGallery = clients[0].latest!.gallery!;
      expect(finalGallery).toHaveLength(3);
      expect(
        finalGallery.every(
          (g, index) => g.winners.length === 1 && g.winners[0].id === chosenByCategory[index],
        ),
      ).toBe(true);
      const health = (await (await fetch(`${baseUrl}/api/health`)).json()) as {
        phase: string;
        version: number;
      };
      expect(health.phase).toBe('FIN');
    },
    120000,
  );
});
