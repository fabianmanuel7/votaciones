import { createHash, randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { Server } from 'socket.io';
import type { Socket } from 'socket.io';
import { z } from 'zod';
import {
  ADMIN_COOKIE,
  NOMINEE_RULES,
  PARTICIPANT_COOKIE,
  REACTION_COOLDOWN_MS,
  REACTION_EMOJIS,
  VOTER_GROUPS,
} from '../shared/constants';
import type {
  Ack,
  AdminCommand,
  ClientToServerEvents,
  InterServerEvents,
  ReactionEvent,
  ServerToClientEvents,
  Snapshot,
  TiebreakProgress,
} from '../shared/protocol';
import { EngineError, type ChangeInfo, type GameEngine } from './engine';

interface SocketData {
  participantId: string | null;
  isAdmin: boolean;
  tapSeq: { key: string; seq: number } | null;
  /** Huella del último estado enviado, para no repetir lo que el celular ya tiene. */
  lastSent: string | null;
}

type AppSocket = Socket<ClientToServerEvents, ServerToClientEvents, InterServerEvents, SocketData>;
type AppServer = Server<ClientToServerEvents, ServerToClientEvents, InterServerEvents, SocketData>;

export interface RealtimeHandle {
  io: AppServer;
  broadcastSnapshots: () => void;
  close: () => Promise<void>;
}

function parseCookies(header: string | undefined): Record<string, string> {
  const result: Record<string, string> = {};
  if (!header) return result;
  for (const part of header.split(';')) {
    const index = part.indexOf('=');
    if (index < 0) continue;
    const key = part.slice(0, index).trim();
    const raw = part.slice(index + 1).trim();
    if (!key) continue;
    try {
      result[key] = decodeURIComponent(raw);
    } catch {
      result[key] = raw;
    }
  }
  return result;
}

function toAckError(err: unknown): Ack<never> {
  if (err instanceof EngineError) {
    return { ok: false, code: err.code, message: err.message };
  }
  if (err instanceof z.ZodError) {
    return { ok: false, code: 'INVALID_INPUT', message: 'Datos inválidos.' };
  }
  return { ok: false, code: 'INTERNAL_ERROR', message: 'Ocurrió un error inesperado.' };
}

function logUnexpected(context: string, err: unknown): void {
  if (err instanceof EngineError || err instanceof z.ZodError) return;
  console.error(`[realtime] ${context}:`, err);
}

const helloSchema = z.object({
  token: z.string().nullish(),
  adminToken: z.string().nullish(),
});

const recoverSchema = z.object({
  name: z.string().trim().min(1).max(64),
});

const surveySubmitSchema = z.object({
  categoryId: z.string().min(1).max(80),
  picks: z.tuple([z.string().min(1), z.string().min(1), z.string().min(1)]),
});

const voteCastSchema = z.object({
  categoryId: z.string().min(1).max(80),
  round: z.number().int().min(0),
  choiceId: z.string().min(1).max(80),
});

const tapsSchema = z.object({
  categoryId: z.string().min(1).max(80),
  round: z.number().int().min(0),
  attempt: z.number().int().min(1).max(10),
  seq: z.number().int().min(1),
  count: z.number().int().min(1).max(50),
});

const joinTeamSchema = z.object({
  categoryId: z.string().min(1).max(80),
  round: z.number().int().min(0),
  attempt: z.number().int().min(1).max(10),
  finalistId: z.string().min(1).max(80),
});

const timePingSchema = z.object({
  client: z.number().finite(),
});

const reactionSchema = z.object({
  emoji: z.enum(REACTION_EMOJIS),
});

const cmdBase = { expectedVersion: z.number().int().min(0) };

const adminCommandSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('phase:start_survey'), ...cmdBase }),
  z.object({ type: z.literal('phase:close_survey'), ...cmdBase }),
  z.object({ type: z.literal('phase:start_awards'), ...cmdBase }),
  z.object({ type: z.literal('final:reveal_next_finalist'), ...cmdBase }),
  z.object({ type: z.literal('final:open_voting'), ...cmdBase }),
  z.object({ type: z.literal('final:close_voting'), ...cmdBase }),
  z.object({ type: z.literal('final:reveal'), ...cmdBase }),
  z.object({ type: z.literal('final:next_category'), ...cmdBase }),
  z.object({ type: z.literal('final:go_category'), ...cmdBase, categoryId: z.string().min(1).max(80) }),
  z.object({ type: z.literal('final:start_tiebreak'), ...cmdBase }),
  z.object({ type: z.literal('tiebreak:launch'), ...cmdBase }),
  z.object({ type: z.literal('tiebreak:repeat'), ...cmdBase }),
  z.object({ type: z.literal('tiebreak:roulette'), ...cmdBase }),
  z.object({ type: z.literal('tiebreak:shared'), ...cmdBase }),
  z.object({ type: z.literal('back:lobby'), ...cmdBase }),
  z.object({ type: z.literal('back:reopen_survey'), ...cmdBase }),
  z.object({ type: z.literal('back:reopen_voting'), ...cmdBase }),
  z.object({ type: z.literal('back:cancel_voting'), ...cmdBase }),
  z.object({ type: z.literal('back:repeat_category'), ...cmdBase }),
  z.object({
    type: z.literal('participant:rename'),
    ...cmdBase,
    participantId: z.string().min(1).max(80),
    name: z.string().min(1).max(64),
  }),
  z.object({ type: z.literal('participant:remove'), ...cmdBase, participantId: z.string().min(1).max(80) }),
  z.object({ type: z.literal('participant:restore'), ...cmdBase, participantId: z.string().min(1).max(80) }),
  z.object({
    type: z.literal('participant:update_age'),
    ...cmdBase,
    participantId: z.string().min(1).max(80),
    age: z.number().int().min(1).max(120),
  }),
  z.object({ type: z.literal('recovery:approve'), ...cmdBase, participantId: z.string().min(1).max(80) }),
  z.object({ type: z.literal('recovery:dismiss'), ...cmdBase, participantId: z.string().min(1).max(80) }),
  z.object({
    type: z.literal('category:add'),
    ...cmdBase,
    name: z.string().min(1).max(120),
    description: z.string().max(300).optional(),
    voters: z.enum(VOTER_GROUPS),
    nominees: z.enum(NOMINEE_RULES),
    finalistsCount: z.number().int().min(1).max(8),
  }),
  z.object({
    type: z.literal('category:update'),
    ...cmdBase,
    categoryId: z.string().min(1).max(80),
    name: z.string().min(1).max(120),
    description: z.string().max(300).optional(),
    voters: z.enum(VOTER_GROUPS),
    nominees: z.enum(NOMINEE_RULES),
    finalistsCount: z.number().int().min(1).max(8),
    enabled: z.boolean(),
  }),
  z.object({ type: z.literal('category:delete'), ...cmdBase, categoryId: z.string().min(1).max(80) }),
  z.object({
    type: z.literal('category:place'),
    ...cmdBase,
    categoryId: z.string().min(1).max(80),
    beforeCategoryId: z.string().min(1).max(80).nullable(),
  }),
  z.object({
    type: z.literal('category:move'),
    ...cmdBase,
    categoryId: z.string().min(1).max(80),
    direction: z.enum(['up', 'down']),
  }),
  z.object({
    type: z.literal('finalists:set'),
    ...cmdBase,
    categoryId: z.string().min(1).max(80),
    participantIds: z.array(z.string().min(1).max(80)).max(8),
  }),
  z.object({ type: z.literal('test:create_bots'), ...cmdBase, count: z.number().int().min(1).max(20) }),
  z.object({ type: z.literal('test:delete_bots'), ...cmdBase }),
  z.object({ type: z.literal('test:force_tie'), ...cmdBase }),
  z.object({ type: z.literal('admin:wipe_all'), ...cmdBase }),
]);

const recoveryRoom = (participantId: string) => `recovery:${participantId}`;
const participantRoom = (participantId: string) => `p:${participantId}`;

export function attachRealtime(app: FastifyInstance, engine: GameEngine): RealtimeHandle {
  const io: AppServer = new Server<
    ClientToServerEvents,
    ServerToClientEvents,
    InterServerEvents,
    SocketData
  >(app.server, {
    serveClient: false,
    pingInterval: 10000,
    // Con señal floja un margen corto corta la conexión y obliga a reenviar todo.
    pingTimeout: 15000,
    maxHttpBufferSize: 1_000_000,
    // Los estados son JSON muy repetitivo: comprimidos (y con el contexto
    // compartido entre mensajes) pesan una fracción.
    perMessageDeflate: { threshold: 512 },
  });

  /** Cuántos sockets autenticados tiene cada participante. */
  const socketsByParticipant = new Map<string, Set<string>>();
  const reactionCooldowns = new Map<string, number>();

  const snapshotFor = (socket: AppSocket): Snapshot =>
    engine.buildSnapshot({
      participantId: socket.data.participantId,
      isAdmin: socket.data.isAdmin,
    });

  /** Envía el estado solo si cambió algo que ese celular pueda ver. */
  const sendSnapshot = (socket: AppSocket): void => {
    const snapshot = snapshotFor(socket);
    // La hora cambia siempre; la versión solo la usa el panel para sus comandos.
    const fingerprint = createHash('sha1')
      .update(
        JSON.stringify({
          ...snapshot,
          serverTime: 0,
          version: socket.data.isAdmin ? snapshot.version : 0,
        }),
      )
      .digest('base64');
    if (socket.data.lastSent === fingerprint) return;
    socket.data.lastSent = fingerprint;
    socket.emit('state:snapshot', snapshot);
  };

  const broadcastSnapshots = (): void => {
    for (const socket of io.sockets.sockets.values()) {
      if (!socket.data) continue;
      sendSnapshot(socket);
    }
  };

  const addPresence = (socket: AppSocket, participantId: string): void => {
    let set = socketsByParticipant.get(participantId);
    const wasEmpty = !set || set.size === 0;
    if (!set) {
      set = new Set<string>();
      socketsByParticipant.set(participantId, set);
    }
    set.add(socket.id);
    if (wasEmpty) engine.setConnected(participantId, true);
    socket.join(participantRoom(participantId));
  };

  const removePresence = (socket: AppSocket, participantId: string): void => {
    const set = socketsByParticipant.get(participantId);
    if (!set) return;
    set.delete(socket.id);
    socket.leave(participantRoom(participantId));
    if (set.size === 0) {
      socketsByParticipant.delete(participantId);
      engine.setConnected(participantId, false);
    }
  };

  const leaveRecoveryRooms = (socket: AppSocket): void => {
    for (const room of socket.rooms) {
      if (room.startsWith('recovery:')) socket.leave(room);
    }
  };

  const clearParticipantSession = (socket: AppSocket): void => {
    const previous = socket.data.participantId;
    if (previous) removePresence(socket, previous);
    socket.data.participantId = null;
    socket.data.tapSeq = null;
  };

  const applySession = (
    socket: AppSocket,
    nextParticipantId: string | null,
    nextIsAdmin: boolean,
  ): boolean => {
    const previous = socket.data.participantId;
    const presenceChanged = previous !== nextParticipantId;
    if (previous && presenceChanged) removePresence(socket, previous);
    if (nextParticipantId && presenceChanged) {
      addPresence(socket, nextParticipantId);
      leaveRecoveryRooms(socket);
    }
    socket.data.participantId = nextParticipantId;
    socket.data.isAdmin = nextIsAdmin;
    if (presenceChanged) socket.data.tapSeq = null;
    return presenceChanged;
  };

  const onChange = (info: ChangeInfo): void => {
    if (info.wiped) {
      for (const socket of io.sockets.sockets.values()) {
        if (!socket.data?.participantId) continue;
        clearParticipantSession(socket);
        socket.emit('session:kicked', { reason: 'wipe' });
      }
    }
    broadcastSnapshots();
  };

  const onKicked = (payload: { participantIds: string[]; reason: string }): void => {
    const target = new Set(payload.participantIds);
    for (const socket of io.sockets.sockets.values()) {
      const pid = socket.data?.participantId;
      if (pid && target.has(pid)) {
        clearParticipantSession(socket);
        socket.emit('session:kicked', { reason: payload.reason });
      }
    }
  };

  const onRecovered = (payload: { participantId: string; token: string }): void => {
    io.to(recoveryRoom(payload.participantId)).emit('session:recovered', {
      participantId: payload.participantId,
      token: payload.token,
    });
  };

  const onProgress = (progress: TiebreakProgress): void => {
    const publicProgress: TiebreakProgress =
      progress.result && !progress.result.tied && progress.status === 'finished'
        ? {
            categoryId: progress.categoryId,
            round: progress.round,
            attempt: progress.attempt,
            status: progress.status,
            serverTime: progress.serverTime,
          }
        : progress.status === 'active'
          ? {
              categoryId: progress.categoryId,
              round: progress.round,
              attempt: progress.attempt,
              status: progress.status,
              serverTime: progress.serverTime,
            }
          : progress;
    for (const socket of io.sockets.sockets.values()) {
      const payload = socket.data?.isAdmin ? progress : publicProgress;
      // Durante la batalla solo importa el dato más reciente: si la señal va
      // atrasada es mejor descartar los viejos que encolarlos.
      if (progress.status === 'active') socket.volatile.emit('tiebreak:progress', payload);
      else socket.emit('tiebreak:progress', payload);
    }
  };

  engine.on('change', onChange);
  engine.on('kicked', onKicked);
  engine.on('recovered', onRecovered);
  engine.on('progress', onProgress);

  io.on('connection', (socket) => {
    socket.data = { participantId: null, isAdmin: false, tapSeq: null, lastSent: null };

    socket.on('session:hello', (payload, ack) => {
      const parsed = helloSchema.safeParse(payload ?? {});
      if (!parsed.success) {
        if (typeof ack === 'function') {
          ack({ ok: false, code: 'INVALID_INPUT', message: 'Sesión inválida.' });
        }
        return;
      }
      const cookies = parseCookies(socket.handshake.headers.cookie);
      const token = parsed.data.token || cookies[PARTICIPANT_COOKIE] || null;
      const adminToken = parsed.data.adminToken || cookies[ADMIN_COOKIE] || null;
      const participant = engine.authenticateParticipantToken(token);
      const isAdmin = engine.isAdminToken(adminToken);
      const presenceChanged = applySession(socket, participant?.id ?? null, isAdmin);
      if (presenceChanged) broadcastSnapshots();
      else sendSnapshot(socket);
      if (typeof ack === 'function') ack({ ok: true, version: engine.getVersion() });
    });

    socket.on('session:recover', (payload, ack) => {
      const parsed = recoverSchema.safeParse(payload);
      if (!parsed.success) {
        if (typeof ack === 'function') {
          ack({ ok: false, code: 'INVALID_INPUT', message: 'Escribe un nombre válido.' });
        }
        return;
      }
      try {
        leaveRecoveryRooms(socket);
        const result = engine.requestRecovery(parsed.data.name);
        socket.join(recoveryRoom(result.participantId));
        if (typeof ack === 'function') ack({ ok: true, participantId: result.participantId });
      } catch (err) {
        logUnexpected('session:recover', err);
        if (typeof ack === 'function') ack(toAckError(err));
      }
    });

    socket.on('survey:submit', (payload, ack) => {
      const parsed = surveySubmitSchema.safeParse(payload);
      if (!parsed.success) {
        if (typeof ack === 'function') {
          ack({ ok: false, code: 'INVALID_INPUT', message: 'Debes elegir 3 personas distintas.' });
        }
        return;
      }
      const participantId = socket.data.participantId;
      if (!participantId) {
        if (typeof ack === 'function') {
          ack({ ok: false, code: 'NOT_REGISTERED', message: 'Primero completa tu registro.' });
        }
        return;
      }
      try {
        const result = engine.submitSurvey(participantId, parsed.data);
        if (typeof ack === 'function') ack({ ok: true, version: result.version });
      } catch (err) {
        logUnexpected('survey:submit', err);
        if (typeof ack === 'function') ack(toAckError(err));
      }
    });

    socket.on('vote:cast', (payload, ack) => {
      const parsed = voteCastSchema.safeParse(payload);
      if (!parsed.success) {
        if (typeof ack === 'function') {
          ack({ ok: false, code: 'INVALID_INPUT', message: 'Voto inválido.' });
        }
        return;
      }
      const participantId = socket.data.participantId;
      if (!participantId) {
        if (typeof ack === 'function') {
          ack({ ok: false, code: 'NOT_REGISTERED', message: 'Primero completa tu registro.' });
        }
        return;
      }
      try {
        const result = engine.castVote(participantId, parsed.data);
        if (typeof ack === 'function') {
          ack({
            ok: true,
            version: result.version,
            ...(result.already ? { already: true } : {}),
          });
        }
      } catch (err) {
        logUnexpected('vote:cast', err);
        if (typeof ack === 'function') ack(toAckError(err));
      }
    });

    socket.on('tiebreak:taps', (payload, ack) => {
      const parsed = tapsSchema.safeParse(payload);
      if (!parsed.success) {
        if (typeof ack === 'function') {
          ack({ ok: false, code: 'INVALID_INPUT', message: 'Lote de toques inválido.' });
        }
        return;
      }
      const participantId = socket.data.participantId;
      if (!participantId) {
        if (typeof ack === 'function') {
          ack({ ok: false, code: 'NOT_REGISTERED', message: 'Primero completa tu registro.' });
        }
        return;
      }
      const key = `${parsed.data.categoryId}:${parsed.data.round}:${parsed.data.attempt}`;
      const seqState = socket.data.tapSeq;
      if (seqState && seqState.key === key && parsed.data.seq <= seqState.seq) {
        if (typeof ack === 'function') {
          ack({ ok: true, accepted: 0, serverTime: engine.nowMs() });
        }
        return;
      }
      try {
        const result = engine.recordTaps(participantId, parsed.data);
        socket.data.tapSeq = { key, seq: parsed.data.seq };
        if (typeof ack === 'function') {
          ack({ ok: true, accepted: result.accepted, serverTime: result.serverTime });
        }
      } catch (err) {
        logUnexpected('tiebreak:taps', err);
        if (typeof ack === 'function') ack(toAckError(err));
      }
    });

    socket.on('tiebreak:join_team', (payload, ack) => {
      const parsed = joinTeamSchema.safeParse(payload);
      if (!parsed.success) {
        if (typeof ack === 'function') {
          ack({ ok: false, code: 'INVALID_INPUT', message: 'Equipo inválido.' });
        }
        return;
      }
      const participantId = socket.data.participantId;
      if (!participantId) {
        if (typeof ack === 'function') {
          ack({ ok: false, code: 'NOT_REGISTERED', message: 'Primero completa tu registro.' });
        }
        return;
      }
      try {
        const result = engine.joinTiebreakTeam(participantId, parsed.data);
        if (typeof ack === 'function') {
          ack({ ok: true, version: result.version, teamId: result.teamId });
        }
      } catch (err) {
        logUnexpected('tiebreak:join_team', err);
        if (typeof ack === 'function') ack(toAckError(err));
      }
    });

    socket.on('reaction:send', (payload, ack) => {
      const parsed = reactionSchema.safeParse(payload);
      if (!parsed.success) {
        if (typeof ack === 'function') {
          ack({ ok: false, code: 'INVALID_INPUT', message: 'Reacción inválida.' });
        }
        return;
      }
      const participantId = socket.data.participantId;
      if (!participantId) {
        if (typeof ack === 'function') {
          ack({ ok: false, code: 'NOT_REGISTERED', message: 'Primero completa tu registro.' });
        }
        return;
      }
      const participant = engine.getReactionParticipant(participantId);
      if (!participant) {
        if (typeof ack === 'function') {
          ack({ ok: false, code: 'NOT_REGISTERED', message: 'Tu sesión no es válida.' });
        }
        return;
      }
      const now = engine.nowMs();
      const last = reactionCooldowns.get(participantId) ?? 0;
      if (now - last < REACTION_COOLDOWN_MS) {
        if (typeof ack === 'function') {
          ack({
            ok: false,
            code: 'RATE_LIMITED',
            message: 'Espera un momento para mandar otra reacción.',
          });
        }
        return;
      }
      reactionCooldowns.set(participantId, now);
      const reaction: ReactionEvent = {
        id: randomUUID(),
        emoji: parsed.data.emoji,
        participantId,
        participantName: participant.name,
        participantPhoto: participant.thumb || participant.photo,
        sentAt: now,
      };
      // Una reacción atrasada ya no sirve: se descarta en vez de encolarse.
      io.volatile.emit('reaction:show', reaction);
      if (typeof ack === 'function') ack({ ok: true, id: reaction.id });
    });

    socket.on('admin:command', (payload, ack) => {
      if (!socket.data.isAdmin) {
        if (typeof ack === 'function') {
          ack({ ok: false, code: 'FORBIDDEN', message: 'Se requiere sesión de administrador.' });
        }
        return;
      }
      const parsed = adminCommandSchema.safeParse(payload);
      if (!parsed.success) {
        if (typeof ack === 'function') {
          ack({ ok: false, code: 'INVALID_INPUT', message: 'Comando inválido.' });
        }
        return;
      }
      try {
        const result = engine.executeAdminCommand(parsed.data as unknown as AdminCommand);
        if (typeof ack === 'function') ack({ ok: true, version: result.version });
      } catch (err) {
        logUnexpected('admin:command', err);
        if (typeof ack === 'function') ack(toAckError(err));
      }
    });

    socket.on('time:ping', (payload, ack) => {
      if (typeof ack !== 'function') return;
      const parsed = timePingSchema.safeParse(payload);
      ack({ client: parsed.success ? parsed.data.client : 0, server: engine.nowMs() });
    });

    socket.on('disconnect', () => {
      const participantId = socket.data?.participantId;
      if (!participantId) return;
      const set = socketsByParticipant.get(participantId);
      if (set) {
        set.delete(socket.id);
        if (set.size === 0) {
          socketsByParticipant.delete(participantId);
          engine.setConnected(participantId, false);
          broadcastSnapshots();
        }
      }
    });
  });

  const close = (): Promise<void> =>
    new Promise((resolve) => {
      engine.off('change', onChange);
      engine.off('kicked', onKicked);
      engine.off('recovered', onRecovered);
      engine.off('progress', onProgress);
      io.close(() => resolve());
    });

  return { io, broadcastSnapshots, close };
}
