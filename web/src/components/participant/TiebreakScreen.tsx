import { useEffect, useMemo, useRef, useState, type PointerEvent } from 'react';
import { motion } from 'motion/react';
import {
  COUNTDOWN_MS,
  MAX_TAPS_PER_BATCH,
  ROULETTE_MS,
  TAP_BATCH_MS,
  TAP_WINDOW_MS,
} from '../../../../shared/constants';
import type {
  Ack,
  PublicCurrent,
  PublicParticipant,
  PublicTiebreak,
  TiebreakProgress,
  TiebreakScoreRow,
} from '../../../../shared/types';
import { useReducedMotion } from '../../hooks/useReducedMotion';
import { useServerClock } from '../../hooks/useServerClock';
import { Avatar, GalaCard, InlineAlert } from '../ui/GalaUI';
import { BoltIcon, CrownIcon, SparklesIcon } from '../ui/Icons';
import { SuspenseScreen } from './SuspenseScreen';

interface TiebreakScreenProps {
  current?: PublicCurrent;
  categoryId: string | null;
  round: number;
  tiebreak?: PublicTiebreak;
  progress: TiebreakProgress | null;
  clockOffsetMs: number;
  connected: boolean;
  onSendTaps: (payload: {
    categoryId: string;
    round: number;
    attempt: number;
    seq: number;
    count: number;
  }) => Promise<Ack<{ accepted: number; serverTime: number }>>;
}

interface PendingBatch {
  seq: number;
  count: number;
}

export function TiebreakScreen({
  current,
  categoryId,
  round,
  tiebreak,
  progress,
  clockOffsetMs,
  connected,
  onSendTaps,
}: TiebreakScreenProps) {
  const reducedMotion = useReducedMotion();
  const [localTaps, setLocalTaps] = useState(0);
  const [acceptedTaps, setAcceptedTaps] = useState(0);
  const [tapPulseKey, setTapPulseKey] = useState(0);
  const [syncError, setSyncError] = useState<string | null>(null);

  const queuedTapsRef = useRef(0);
  const seqRef = useRef(0);
  const inFlightBatchRef = useRef<PendingBatch | null>(null);
  const sendingRef = useRef(false);
  const prevConnectedRef = useRef(connected);
  const activeAttemptKeyRef = useRef('');

  const status = tiebreak?.status ?? 'ready';
  const attempt = tiebreak?.attempt ?? 1;
  const myTeamId = tiebreak?.myTeamId ?? null;
  const isTimedPhase =
    status === 'countdown' || status === 'active' || status === 'roulette';

  const serverNow = useServerClock(clockOffsetMs, isTimedPhase, 60);

  const attemptKey = `${categoryId ?? ''}|${round}|${attempt}`;

  // Reset tap counters on new attempt/category/round
  useEffect(() => {
    if (activeAttemptKeyRef.current !== attemptKey) {
      activeAttemptKeyRef.current = attemptKey;
      queuedTapsRef.current = 0;
      seqRef.current = 0;
      inFlightBatchRef.current = null;
      sendingRef.current = false;
      setLocalTaps(0);
      setAcceptedTaps(0);
      setSyncError(null);
    }
  }, [attemptKey]);

  // Reset seq on reconnect as specified by the brief
  useEffect(() => {
    if (!prevConnectedRef.current && connected) {
      seqRef.current = 0;
      inFlightBatchRef.current = null;
    }
    prevConnectedRef.current = connected;
  }, [connected]);

  const relevantProgress = useMemo(() => {
    if (!progress || !tiebreak) return null;
    if (
      progress.categoryId !== categoryId ||
      progress.round !== round ||
      progress.attempt !== tiebreak.attempt
    ) {
      return null;
    }
    return progress;
  }, [progress, tiebreak, categoryId, round]);

  const activeResult = relevantProgress?.result ?? tiebreak?.result;

  const scoreMap = useMemo(() => {
    const map = new Map<string, TiebreakScoreRow>();
    if (activeResult?.scores) {
      for (const row of activeResult.scores) {
        map.set(row.finalistId, row);
      }
    }
    return map;
  }, [activeResult]);

  const contenders: PublicParticipant[] = tiebreak?.contenders ?? [];
  const maxScore = useMemo(() => {
    let best = 0;
    for (const c of contenders) {
      const s = scoreMap.get(c.id)?.score ?? 0;
      if (s > best) best = s;
    }
    return Math.max(best, 1);
  }, [contenders, scoreMap]);

  const startAt =
    tiebreak?.startAt ??
    (typeof tiebreak?.launchAt === 'number' ? tiebreak.launchAt + COUNTDOWN_MS : undefined);
  const endAt =
    tiebreak?.endAt ??
    (typeof startAt === 'number' ? startAt + TAP_WINDOW_MS : undefined);

  const countdownRemainingMs =
    status === 'countdown' && typeof startAt === 'number'
      ? Math.max(0, startAt - serverNow)
      : 0;
  const countdownNumber = Math.min(3, Math.max(1, Math.ceil(countdownRemainingMs / 1000)));

  const tapWindowRemainingMs =
    status === 'active' && typeof endAt === 'number'
      ? Math.max(0, endAt - serverNow)
      : 0;
  const tapWindowSeconds = Math.ceil(tapWindowRemainingMs / 1000);
  const canTapNow =
    status === 'active' &&
    Boolean(myTeamId) &&
    (typeof endAt !== 'number' || serverNow <= endAt + 120);

  // Batch sender every 200ms while active (plus one final drain when leaving active)
  useEffect(() => {
    if (!categoryId || !tiebreak || !myTeamId) return;
    if (status !== 'active' && status !== 'finished') return;

    const flushBatch = async () => {
      if (sendingRef.current) return;

      let batch: PendingBatch | null = inFlightBatchRef.current;
      if (!batch) {
        if (queuedTapsRef.current <= 0) return;
        const count = Math.min(queuedTapsRef.current, MAX_TAPS_PER_BATCH);
        queuedTapsRef.current -= count;
        seqRef.current += 1;
        batch = { seq: seqRef.current, count };
        inFlightBatchRef.current = batch;
      }

      sendingRef.current = true;
      try {
        const ack = await onSendTaps({
          categoryId,
          round,
          attempt: tiebreak.attempt,
          seq: batch.seq,
          count: batch.count,
        });
        if (ack.ok) {
          inFlightBatchRef.current = null;
          setAcceptedTaps((prev) => prev + ack.accepted);
          setSyncError(null);
        } else if (
          ack.code === 'WINDOW_CLOSED' ||
          ack.code === 'NOT_ACTIVE' ||
          ack.code === 'INVALID_ATTEMPT' ||
          ack.code === 'NOT_IN_TEAM' ||
          ack.code === 'TAPS_CLOSED' ||
          ack.code === 'STALE_TIEBREAK' ||
          ack.code === 'INVALID_PHASE' ||
          ack.code === 'NOT_TEAM_MEMBER' ||
          ack.code === 'NOT_REGISTERED'
        ) {
          inFlightBatchRef.current = null;
          queuedTapsRef.current = 0;
          setSyncError(null);
        } else {
          // Keep batch for retry on transient error / disconnect
          setSyncError('Reconectando toques…');
        }
      } finally {
        sendingRef.current = false;
      }
    };

    void flushBatch();
    const interval = window.setInterval(() => {
      void flushBatch();
    }, TAP_BATCH_MS);

    return () => {
      window.clearInterval(interval);
    };
  }, [categoryId, round, tiebreak, status, myTeamId, onSendTaps]);

  const handleTapPointerDown = (event: PointerEvent<HTMLButtonElement>) => {
    if (!event.isPrimary) return;
    if (!canTapNow) return;
    event.preventDefault();
    queuedTapsRef.current += 1;
    setLocalTaps((prev) => prev + 1);
    setTapPulseKey((prev) => prev + 1);
  };

  // Roulette highlight index synced to rouletteEndsAt
  const rouletteIndex = useMemo(() => {
    if (status !== 'roulette' || contenders.length === 0) return 0;
    const endsAt = tiebreak?.rouletteEndsAt ?? serverNow + ROULETTE_MS;
    const remaining = Math.max(0, endsAt - serverNow);
    const elapsed = Math.max(0, ROULETTE_MS - remaining);
    // Decelerates smoothly as elapsed approaches ROULETTE_MS
    const progressRatio = Math.min(1, elapsed / ROULETTE_MS);
    const eased = 1 - Math.pow(1 - progressRatio, 2.2);
    const totalSteps = contenders.length * 6;
    return Math.floor(eased * totalSteps) % contenders.length;
  }, [status, contenders.length, tiebreak?.rouletteEndsAt, serverNow]);

  if (!tiebreak) {
    return (
      <SuspenseScreen
        eyebrow={current?.name ?? 'Desempate'}
        title="Preparando el desempate…"
        message="En unos instantes verás los equipos enfrentados."
      />
    );
  }

  // Resolved state: suspense without revealing winner
  if (status === 'resolved') {
    return (
      <SuspenseScreen
        eyebrow={current?.name ?? 'Desempate'}
        title="¡Resultado listo!"
        message="La batalla terminó. Mira hacia el anfitrión mientras se revela el ganador."
        icon="sparkles"
      />
    );
  }

  const myContender = contenders.find((c) => c.id === myTeamId) ?? null;

  const renderContenderCards = (showScores: boolean) => (
    <div
      className={`grid gap-3 ${
        contenders.length === 2 ? 'grid-cols-2' : 'grid-cols-2 sm:grid-cols-3'
      }`}
    >
      {contenders.map((contender, idx) => {
        const isMyTeam = myTeamId === contender.id;
        const row = scoreMap.get(contender.id);
        const isRouletteHighlighted = status === 'roulette' && idx === rouletteIndex;
        const isLeader =
          status === 'finished' &&
          Boolean(activeResult && !activeResult.tied && activeResult.leaderIds.includes(contender.id));

        return (
          <div
            key={contender.id}
            className={`relative flex flex-col items-center gap-2 rounded-3xl border p-3.5 text-center transition-transform ${
              isRouletteHighlighted
                ? 'scale-[1.04] border-gold-bright bg-gold/25 shadow-[0_0_32px_rgba(232,195,106,0.55)]'
                : isLeader
                  ? 'border-gold-bright bg-gold/18 shadow-[0_0_26px_rgba(232,195,106,0.35)]'
                  : isMyTeam
                    ? 'border-gold-bright bg-gold/14'
                    : 'surface-card border-gold/25'
            }`}
          >
            {isMyTeam && (
              <span className="rounded-full bg-gold-bright px-2.5 py-0.5 text-[10px] font-black uppercase tracking-[0.08em] text-obsidian">
                Tu equipo
              </span>
            )}
            {isLeader && !isMyTeam && (
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-soft/20 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-[0.08em] text-emerald-soft">
                <CrownIcon className="h-3 w-3" />
                Líder
              </span>
            )}

            <Avatar
              src={contender.photo || contender.thumb}
              name={contender.name}
              size="lg"
              ring={isMyTeam || isRouletteHighlighted || isLeader}
            />

            <p className="w-full break-words font-display text-sm sm:text-base font-bold leading-snug text-ivory">
              {contender.name}
            </p>

            {showScores && row && (
              <div className="w-full space-y-1.5 pt-1">
                <div className="flex items-baseline justify-center gap-1 text-gold-bright">
                  <span className="font-display text-xl font-bold tabular-nums">
                    {row.score.toFixed(1)}
                  </span>
                  <span className="text-[11px] font-semibold text-sand">pts</span>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-white/10">
                  <div
                    className="h-full origin-left rounded-full bg-gradient-to-r from-gold-deep via-gold to-gold-bright transition-transform duration-150"
                    style={{ transform: `scaleX(${Math.min(1, row.score / maxScore)})` }}
                  />
                </div>
                <p className="text-[11px] text-sand/85 tabular-nums">
                  {row.taps} toques · base {row.base}
                </p>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );

  // Active battle view for players ON a team: GIANT tap button
  if (status === 'active' && myContender) {
    return (
      <div className="mx-auto flex w-full max-w-md flex-1 flex-col gap-3 min-h-[calc(100dvh-110px)]">
        <div className="flex items-center justify-between rounded-2xl border border-gold/35 bg-obsidian/80 px-4 py-2.5">
          <div className="flex items-center gap-2.5 min-w-0">
            <Avatar
              src={myContender.thumb || myContender.photo}
              name={myContender.name}
              size="xs"
              ring
            />
            <div className="min-w-0">
              <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-gold-bright">
                Tu equipo · Ronda {tiebreak.attempt}
              </p>
              <p className="truncate text-sm font-bold text-ivory">{myContender.name}</p>
            </div>
          </div>

          <div className="shrink-0 text-right">
            <p className="text-[10px] font-bold uppercase tracking-[0.1em] text-sand">
              Tiempo
            </p>
            <p className="font-display text-2xl font-extrabold leading-none text-gold-bright tabular-nums">
              {tapWindowSeconds}s
            </p>
          </div>
        </div>

        {/* Live timer bar */}
        <div className="h-2.5 w-full overflow-hidden rounded-full bg-white/12">
          <div
            className="h-full origin-left rounded-full bg-gradient-to-r from-ruby-soft via-gold to-gold-bright transition-transform duration-75"
            style={{
              transform: `scaleX(${Math.max(0, Math.min(1, tapWindowRemainingMs / TAP_WINDOW_MS))})`,
            }}
          />
        </div>

        {syncError && <InlineAlert tone="warning">{syncError}</InlineAlert>}

        {/* GIANT TAP BUTTON */}
        <button
          type="button"
          onPointerDown={handleTapPointerDown}
          disabled={!canTapNow}
          aria-label="Toca rápido para sumar puntos para tu equipo"
          className="btn-tap-arena relative flex flex-1 min-h-[300px] w-full flex-col items-center justify-center gap-3 overflow-hidden rounded-[2rem] p-6 text-center"
        >
          <motion.div
            key={tapPulseKey}
            initial={reducedMotion ? false : { scale: 1.09, opacity: 1 }}
            animate={{ scale: 1, opacity: 1 }}
            transition={{ duration: 0.14 }}
            className="flex flex-col items-center gap-2"
          >
            <BoltIcon className="h-14 w-14 text-obsidian drop-shadow-sm" />
            <span className="font-display text-4xl sm:text-5xl font-black tracking-[0.04em] text-obsidian">
              ¡TOCA!
            </span>
            <span className="font-display text-5xl sm:text-6xl font-black tabular-nums leading-none text-obsidian">
              {localTaps}
            </span>
            <span className="text-sm font-bold uppercase tracking-[0.12em] text-obsidian/80">
              Tus toques
            </span>
          </motion.div>
        </button>

        <p className="text-center text-xs font-medium text-sand/85 tabular-nums">
          Usa un solo dedo rápido · Confirmados: {acceptedTaps}
        </p>
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-lg space-y-4">
      <GalaCard highlight className="text-center py-5 space-y-2">
        <div className="inline-flex items-center gap-1.5 rounded-full border border-gold/40 bg-gold/12 px-3 py-1 text-xs font-bold uppercase tracking-[0.12em] text-gold-bright">
          <BoltIcon className="h-3.5 w-3.5" />
          Desempate · Intento {tiebreak.attempt} de {tiebreak.maxAttempts}
        </div>
        <h1 className="font-display text-2xl sm:text-3xl font-bold text-gold-gradient leading-tight">
          {current?.name ?? 'Batalla de toques'}
        </h1>

        {status === 'ready' && (
          <p className="text-sm sm:text-[15px] text-sand">
            Esperando que el admin lance la batalla.
          </p>
        )}

        {status === 'countdown' && (
          <div className="py-3">
            <motion.div
              key={countdownNumber}
              initial={reducedMotion ? false : { scale: 1.45, opacity: 0.4 }}
              animate={{ scale: 1, opacity: 1 }}
              transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
              className="font-display text-7xl font-black leading-none text-gold-gradient tabular-nums"
            >
              {countdownNumber}
            </motion.div>
            <p className="mt-2 text-sm font-bold uppercase tracking-[0.14em] text-gold-bright">
              ¡Prepárate!
            </p>
          </div>
        )}

        {status === 'active' && !myContender && (
          <div className="space-y-2 pt-1">
            <p className="text-sm text-sand">
              Sigue la batalla en vivo entre los equipos.
            </p>
            <p className="font-display text-4xl font-black text-gold-bright tabular-nums">
              {tapWindowSeconds}s
            </p>
          </div>
        )}

        {status === 'finished' && (
          <p className="text-sm sm:text-[15px] font-semibold text-ivory">
            {activeResult?.tied
              ? '¡Hubo empate otra vez! Espera la decisión del administrador.'
              : 'Batalla terminada. Estos son los puntajes de la ronda.'}
          </p>
        )}

        {status === 'roulette' && (
          <div className="inline-flex items-center gap-2 text-sm font-bold text-gold-bright pt-1">
            <SparklesIcon className="h-4 w-4 animate-spin" />
            <span>Sorteando el ganador en vivo…</span>
          </div>
        )}
      </GalaCard>

      {renderContenderCards(status === 'active' || status === 'finished')}

      {status === 'ready' && (
        <GalaCard className="text-center text-sm text-sand space-y-1">
          {myContender ? (
            <p>
              Defiendes a <strong className="text-gold-bright">{myContender.name}</strong>. Cuando
              llegue a 0, toca el botón gigante tan rápido como puedas con un solo dedo.
            </p>
          ) : (
            <p>
              Esta vez miras las barras en vivo mientras los equipos compiten.
            </p>
          )}
        </GalaCard>
      )}
    </div>
  );
}
