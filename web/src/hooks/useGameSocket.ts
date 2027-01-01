import { useCallback, useEffect, useRef, useState } from 'react';
import { io, type Socket } from 'socket.io-client';
import { CLIENT_EVENTS, SERVER_EVENTS } from '../../../shared/protocol';
import type {
  ClientToServerEvents,
  ServerToClientEvents,
} from '../../../shared/protocol';
import { REACTION_DURATION_MS, type ReactionEmoji } from '../../../shared/constants';
import type {
  Ack,
  AdminCommand,
  ReactionEvent,
  Snapshot,
  SurveyPicks,
  TiebreakProgress,
} from '../../../shared/types';
import { playReactionSound } from '../lib/reactionSound';
import {
  clearParticipantToken,
  clearRecoveryName,
  getAdminToken,
  getParticipantToken,
  getRecoveryName,
  setParticipantToken,
  setRecoveryName,
  type Seat,
} from '../lib/storage';

type GameSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

export interface GameSocketState {
  snapshot: Snapshot | null;
  connected: boolean;
  hasConnectedOnce: boolean;
  tiebreakProgress: TiebreakProgress | null;
  clockOffsetMs: number;
  kickedMessage: string | null;
  recoveryPendingName: string | null;
  reactions: ReactionEvent[];
  clearKickedMessage: () => void;
  sendHello: (overrideAdminToken?: string | null) => Promise<Ack<{ version: number }>>;
  requestRecovery: (name: string) => Promise<Ack<{ participantId: string }>>;
  cancelLocalRecovery: () => void;
  submitSurvey: (categoryId: string, picks: SurveyPicks) => Promise<Ack<{ version: number }>>;
  castVote: (
    categoryId: string,
    round: number,
    choiceId: string,
  ) => Promise<Ack<{ version: number; already?: boolean }>>;
  sendTiebreakTaps: (payload: {
    categoryId: string;
    round: number;
    attempt: number;
    seq: number;
    count: number;
  }) => Promise<Ack<{ accepted: number; serverTime: number }>>;
  joinTiebreakTeam: (payload: {
    categoryId: string;
    round: number;
    attempt: number;
    finalistId: string;
  }) => Promise<Ack<{ version: number; teamId: string }>>;
  sendAdminCommand: (command: AdminCommand) => Promise<Ack<{ version: number }>>;
  sendReaction: (emoji: ReactionEmoji) => Promise<Ack<{ id: string }>>;
  forceReconnect: () => void;
}

const ACK_TIMEOUT_MS = 18000;
const CLOCK_PING_SAMPLES = 5;
const CLOCK_RESYNC_INTERVAL_MS = 30000;

function withTimeout<T extends object>(
  socket: GameSocket | null,
  connected: boolean,
  invoke: (sock: GameSocket, done: (res: Ack<T>) => void) => void,
  timeoutMs = ACK_TIMEOUT_MS,
): Promise<Ack<T>> {
  if (!socket || !connected) {
    return Promise.resolve({
      ok: false,
      code: 'DISCONNECTED',
      message: 'Sin conexión con el servidor. Espera a que se reconecte e inténtalo de nuevo.',
    });
  }
  return new Promise((resolve) => {
    let settled = false;
    const timer = window.setTimeout(() => {
      if (settled) return;
      settled = true;
      resolve({
        ok: false,
        code: 'TIMEOUT',
        message: 'La respuesta tardó demasiado. Inténtalo de nuevo.',
      });
    }, timeoutMs);

    invoke(socket, (res) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      resolve(res);
    });
  });
}

/**
 * El puesto 1 nunca manda un token vacío: el servidor usaría la cookie, que es
 * la del puesto 0.
 */
const helloToken = (seat: Seat) => getParticipantToken(seat) ?? (seat === 0 ? null : 'none');

export function useGameSocket(seat: Seat = 0): GameSocketState {
  const socketRef = useRef<GameSocket | null>(null);
  const connectedRef = useRef(false);
  const bestRttRef = useRef<number>(Number.POSITIVE_INFINITY);
  const offsetRef = useRef<number>(0);
  const pingRunIdRef = useRef(0);

  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [connected, setConnected] = useState(false);
  const [hasConnectedOnce, setHasConnectedOnce] = useState(false);
  const [tiebreakProgress, setTiebreakProgress] = useState<TiebreakProgress | null>(null);
  const [clockOffsetMs, setClockOffsetMs] = useState(0);
  const [kickedMessage, setKickedMessage] = useState<string | null>(null);
  const [recoveryPendingName, setRecoveryPendingName] = useState<string | null>(() =>
    getRecoveryName(seat),
  );
  const [reactions, setReactions] = useState<ReactionEvent[]>([]);
  const reactionTimersRef = useRef<Map<string, number>>(new Map());

  const runClockSync = useCallback((samples = CLOCK_PING_SAMPLES) => {
    const socket = socketRef.current;
    if (!socket || !socket.connected) return;
    const runId = ++pingRunIdRef.current;
    let bestRtt = bestRttRef.current;
    let sampleIndex = 0;

    const sendNext = () => {
      if (runId !== pingRunIdRef.current || !socket.connected) return;
      if (sampleIndex >= samples) return;
      sampleIndex += 1;

      const sentAt = Date.now();
      socket.emit(CLIENT_EVENTS.timePing, { client: sentAt }, (res) => {
        if (runId !== pingRunIdRef.current) return;
        const receivedAt = Date.now();
        const rtt = Math.max(0, receivedAt - sentAt);
        const estimatedOffset = res.server - (sentAt + rtt / 2);

        if (rtt <= bestRtt || bestRtt === Number.POSITIVE_INFINITY) {
          bestRtt = rtt;
          bestRttRef.current = rtt;
          offsetRef.current = estimatedOffset;
          setClockOffsetMs(estimatedOffset);
        }

        if (sampleIndex < samples) {
          window.setTimeout(sendNext, 120);
        }
      });
    };

    sendNext();
  }, []);

  const sendHello = useCallback(
    (overrideAdminToken?: string | null): Promise<Ack<{ version: number }>> => {
      const socket = socketRef.current;
      const adminToken =
        overrideAdminToken === undefined ? getAdminToken() : overrideAdminToken;
      const token = helloToken(seat);

      return withTimeout<{ version: number }>(
        socket,
        Boolean(socket?.connected),
        (sock, done) => {
          sock.emit(CLIENT_EVENTS.hello, { token, adminToken }, done);
        },
      );
    },
    [seat],
  );

  const requestRecovery = useCallback((name: string): Promise<Ack<{ participantId: string }>> => {
    const clean = name.trim();
    if (!clean) {
      return Promise.resolve({
        ok: false,
        code: 'INVALID_NAME',
        message: 'Elige un participante para solicitar la recuperación.',
      });
    }
    return withTimeout<{ participantId: string }>(
      socketRef.current,
      connectedRef.current,
      (sock, done) => {
        sock.emit(CLIENT_EVENTS.recover, { name: clean }, (res) => {
          if (res.ok) {
            setRecoveryName(clean, seat);
            setRecoveryPendingName(clean);
          }
          done(res);
        });
      },
    );
  }, [seat]);

  const cancelLocalRecovery = useCallback(() => {
    clearRecoveryName(seat);
    setRecoveryPendingName(null);
  }, [seat]);

  const clearKickedMessage = useCallback(() => {
    setKickedMessage(null);
  }, []);

  const submitSurvey = useCallback(
    (categoryId: string, picks: SurveyPicks): Promise<Ack<{ version: number }>> => {
      return withTimeout<{ version: number }>(
        socketRef.current,
        connectedRef.current,
        (sock, done) => {
          sock.emit(CLIENT_EVENTS.surveySubmit, { categoryId, picks }, done);
        },
      );
    },
    [],
  );

  const castVote = useCallback(
    (
      categoryId: string,
      round: number,
      choiceId: string,
    ): Promise<Ack<{ version: number; already?: boolean }>> => {
      return withTimeout<{ version: number; already?: boolean }>(
        socketRef.current,
        connectedRef.current,
        (sock, done) => {
          sock.emit(CLIENT_EVENTS.voteCast, { categoryId, round, choiceId }, done);
        },
      );
    },
    [],
  );

  const sendTiebreakTaps = useCallback(
    (payload: {
      categoryId: string;
      round: number;
      attempt: number;
      seq: number;
      count: number;
    }): Promise<Ack<{ accepted: number; serverTime: number }>> => {
      return withTimeout<{ accepted: number; serverTime: number }>(
        socketRef.current,
        connectedRef.current,
        (sock, done) => {
          sock.emit(CLIENT_EVENTS.tiebreakTaps, payload, done);
        },
        6000,
      );
    },
    [],
  );

  const joinTiebreakTeam = useCallback(
    (payload: {
      categoryId: string;
      round: number;
      attempt: number;
      finalistId: string;
    }): Promise<Ack<{ version: number; teamId: string }>> => {
      return withTimeout<{ version: number; teamId: string }>(
        socketRef.current,
        connectedRef.current,
        (sock, done) => {
          sock.emit(CLIENT_EVENTS.tiebreakJoinTeam, payload, done);
        },
      );
    },
    [],
  );

  const sendAdminCommand = useCallback(
    (command: AdminCommand): Promise<Ack<{ version: number }>> => {
      return withTimeout<{ version: number }>(
        socketRef.current,
        connectedRef.current,
        (sock, done) => {
          sock.emit(CLIENT_EVENTS.adminCommand, command, done);
        },
      );
    },
    [],
  );

  const sendReaction = useCallback(
    (emoji: ReactionEmoji): Promise<Ack<{ id: string }>> => {
      return withTimeout<{ id: string }>(
        socketRef.current,
        connectedRef.current,
        (sock, done) => {
          sock.emit(CLIENT_EVENTS.reactionSend, { emoji }, done);
        },
        5000,
      );
    },
    [],
  );

  const forceReconnect = useCallback(() => {
    const socket = socketRef.current;
    if (!socket) return;
    if (socket.connected) {
      void sendHello();
      runClockSync(3);
    } else {
      socket.connect();
    }
  }, [runClockSync, sendHello]);

  useEffect(() => {
    const socket: GameSocket = io({
      // Cada puesto abre su propia conexión.
      forceNew: seat !== 0,
      autoConnect: true,
      reconnection: true,
      reconnectionAttempts: Infinity,
      reconnectionDelay: 600,
      reconnectionDelayMax: 4000,
      randomizationFactor: 0.3,
      timeout: 20000,
      transports: ['websocket', 'polling'],
      // Si la red no deja abrir el websocket, sigue funcionando por HTTP.
      tryAllTransports: true,
    });
    socketRef.current = socket;

    const handleConnect = () => {
      connectedRef.current = true;
      setConnected(true);
      setHasConnectedOnce(true);

      const token = helloToken(seat);
      const adminToken = getAdminToken();
      socket.emit(CLIENT_EVENTS.hello, { token, adminToken }, () => {
        const pendingName = getRecoveryName(seat);
        if (pendingName && !getParticipantToken(seat)) {
          socket.emit(CLIENT_EVENTS.recover, { name: pendingName }, (res) => {
            if (!res.ok && (res.code === 'NOT_FOUND' || res.code === 'ALREADY_ACTIVE')) {
              clearRecoveryName(seat);
              setRecoveryPendingName(null);
            }
          });
        }
      });

      bestRttRef.current = Number.POSITIVE_INFINITY;
      runClockSync(CLOCK_PING_SAMPLES);
    };

    const handleDisconnect = () => {
      connectedRef.current = false;
      setConnected(false);
    };

    const handleSnapshot = (next: Snapshot) => {
      setSnapshot(next);

      // Refresca el desfase de reloj si aún no hay muestra de RTT bajo
      if (typeof next.serverTime === 'number' && Number.isFinite(next.serverTime)) {
        const approxOffset = next.serverTime - Date.now();
        if (bestRttRef.current === Number.POSITIVE_INFINITY) {
          offsetRef.current = approxOffset;
          setClockOffsetMs(approxOffset);
        } else if (Math.abs(approxOffset - offsetRef.current) > 4000) {
          // Reloj local saltó o cambió drásticamente
          bestRttRef.current = Number.POSITIVE_INFINITY;
          offsetRef.current = approxOffset;
          setClockOffsetMs(approxOffset);
          runClockSync(3);
        }
      }

      if (next.me) {
        clearRecoveryName(seat);
        setRecoveryPendingName(null);
        setKickedMessage(null);
      }

      if (next.phase !== 'FINAL.DESEMPATE') {
        setTiebreakProgress(null);
      } else if (next.tiebreak) {
        setTiebreakProgress((prev) => {
          if (!prev) return null;
          if (
            prev.categoryId !== next.categoryId ||
            prev.round !== next.round ||
            prev.attempt !== next.tiebreak?.attempt
          ) {
            return null;
          }
          return prev;
        });
      }
    };

    const handleTiebreakProgress = (progress: TiebreakProgress) => {
      setTiebreakProgress(progress);
      if (typeof progress.serverTime === 'number' && bestRttRef.current === Number.POSITIVE_INFINITY) {
        const approxOffset = progress.serverTime - Date.now();
        offsetRef.current = approxOffset;
        setClockOffsetMs(approxOffset);
      }
    };

    const handleRecovered = (payload: { participantId: string; token: string }) => {
      setParticipantToken(payload.token, seat);
      clearRecoveryName(seat);
      setRecoveryPendingName(null);
      setKickedMessage(null);
      socket.emit(
        CLIENT_EVENTS.hello,
        { token: payload.token, adminToken: getAdminToken() },
        () => {},
      );
    };

    const handleReaction = (reaction: ReactionEvent) => {
      // Las reacciones llegan a las dos conexiones: solo las muestra la principal.
      if (seat !== 0) return;
      playReactionSound(reaction.emoji);
      setReactions((prev) => [...prev.slice(-11), reaction]);
      const timer = window.setTimeout(() => {
        setReactions((prev) => prev.filter((r) => r.id !== reaction.id));
        reactionTimersRef.current.delete(reaction.id);
      }, REACTION_DURATION_MS);
      reactionTimersRef.current.set(reaction.id, timer);
    };

    const handleKicked = (payload: { reason: string }) => {
      clearParticipantToken(seat);
      clearRecoveryName(seat);
      setRecoveryPendingName(null);
      const friendlyMessages: Record<string, string> = {
        removed: 'El administrador retiró tu participante del evento. Si fue un error, pide ayuda al anfitrión.',
        recovery: 'Tu sesión se recuperó en otro dispositivo. Si no fuiste tú, avisa al administrador.',
        wipe: 'El administrador reinició los datos del evento. Vuelve a registrarte para participar.',
      };
      setKickedMessage(
        friendlyMessages[payload.reason?.trim()] ||
          payload.reason?.trim() ||
          'Tu sesión fue cerrada por el administrador.',
      );
      socket.emit(
        CLIENT_EVENTS.hello,
        { token: seat === 0 ? null : 'none', adminToken: getAdminToken() },
        () => {},
      );
    };

    socket.on('connect', handleConnect);
    socket.on('disconnect', handleDisconnect);
    socket.on(SERVER_EVENTS.snapshot, handleSnapshot);
    socket.on(SERVER_EVENTS.tiebreakProgress, handleTiebreakProgress);
    socket.on(SERVER_EVENTS.sessionRecovered, handleRecovered);
    socket.on(SERVER_EVENTS.sessionKicked, handleKicked);
    socket.on(SERVER_EVENTS.reactionShow, handleReaction);

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        if (socket.connected) {
          socket.emit(
            CLIENT_EVENTS.hello,
            { token: helloToken(seat), adminToken: getAdminToken() },
            () => {},
          );
          runClockSync(2);
        } else {
          socket.connect();
        }
      }
    };

    const handleOnline = () => {
      if (!socket.connected) {
        socket.connect();
      } else {
        socket.emit(
          CLIENT_EVENTS.hello,
          { token: helloToken(seat), adminToken: getAdminToken() },
          () => {},
        );
        runClockSync(2);
      }
    };

    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('online', handleOnline);

    const resyncInterval = window.setInterval(() => {
      if (socket.connected) {
        runClockSync(2);
      }
    }, CLOCK_RESYNC_INTERVAL_MS);

    return () => {
      window.clearInterval(resyncInterval);
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('online', handleOnline);
      socket.off('connect', handleConnect);
      socket.off('disconnect', handleDisconnect);
      socket.off(SERVER_EVENTS.snapshot, handleSnapshot);
      socket.off(SERVER_EVENTS.tiebreakProgress, handleTiebreakProgress);
      socket.off(SERVER_EVENTS.sessionRecovered, handleRecovered);
      socket.off(SERVER_EVENTS.sessionKicked, handleKicked);
      socket.off(SERVER_EVENTS.reactionShow, handleReaction);
      for (const timer of reactionTimersRef.current.values()) {
        window.clearTimeout(timer);
      }
      reactionTimersRef.current.clear();
      socket.disconnect();
      socketRef.current = null;
      connectedRef.current = false;
    };
  }, [runClockSync, seat]);

  return {
    snapshot,
    connected,
    hasConnectedOnce,
    tiebreakProgress,
    clockOffsetMs,
    kickedMessage,
    recoveryPendingName,
    reactions,
    clearKickedMessage,
    sendHello,
    requestRecovery,
    cancelLocalRecovery,
    submitSurvey,
    castVote,
    sendTiebreakTaps,
    joinTiebreakTeam,
    sendAdminCommand,
    sendReaction,
    forceReconnect,
  };
}
