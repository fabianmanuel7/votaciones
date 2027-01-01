import { useEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent } from 'react';
import { motion } from 'motion/react';
import {
  COUNTDOWN_MS,
  MAX_TAPS_PER_BATCH,
  ROULETTE_MS,
  TAP_BATCH_MS,
  TAP_WINDOW_MS,
  type ReactionEmoji,
} from '../../../../shared/constants';
import type {
  Ack,
  PublicCurrent,
  PublicParticipant,
  PublicTiebreak,
  TiebreakProgress,
} from '../../../../shared/types';
import { useReducedMotion } from '../../hooks/useReducedMotion';
import { useServerClock } from '../../hooks/useServerClock';
import { CategoryName } from '../ui/CategoryName';
import { Avatar, GalaCard, GoldButton, InlineAlert } from '../ui/GalaUI';
import { useReactionPanel } from '../ui/Reactions';
import { BoltIcon, SparklesIcon, UsersIcon } from '../ui/Icons';
import { SuspenseScreen } from './SuspenseScreen';

interface TiebreakScreenProps {
  current?: PublicCurrent;
  categoryId: string | null;
  round: number;
  tiebreak?: PublicTiebreak;
  progress: TiebreakProgress | null;
  clockOffsetMs: number;
  connected: boolean;
  meId?: string;
  onReact: (emoji: ReactionEmoji) => void;
  onSendTaps: (payload: {
    categoryId: string;
    round: number;
    attempt: number;
    seq: number;
    count: number;
  }) => Promise<Ack<{ accepted: number; serverTime: number }>>;
  onJoinTeam: (payload: {
    categoryId: string;
    round: number;
    attempt: number;
    finalistId: string;
  }) => Promise<Ack<{ version: number; teamId: string }>>;
  /** Media pantalla para un jugador cuando dos comparten el celular. */
  compact?: { name: string; color: string };
}

interface PendingBatch {
  seq: number;
  count: number;
}

interface TapParticle {
  id: number;
  x: number;
  y: number;
  dx: number;
  rot: number;
  glyph: string;
  color: string;
  size: number;
}

interface TapPlus {
  id: number;
  x: number;
  y: number;
}

interface TapRipple {
  id: number;
  x: number;
  y: number;
}

const PARTICLE_GLYPHS = ['✦', '★', '◆', '●', '✨'];
const PARTICLE_COLORS = ['#fff1c5', '#f6dc9a', '#e8c36a', '#ff9db1', '#7ae4b3'];

export function TiebreakScreen({
  current,
  categoryId,
  round,
  tiebreak,
  progress,
  clockOffsetMs,
  connected,
  meId,
  onReact,
  onSendTaps,
  onJoinTeam,
  compact,
}: TiebreakScreenProps) {
  const heldPointerRef = useRef(0);
  const { openPanel, panel } = useReactionPanel(onReact);
  const reducedMotion = useReducedMotion();
  const [localTaps, setLocalTaps] = useState(0);
  const [acceptedTaps, setAcceptedTaps] = useState(0);
  const [tapPulseKey, setTapPulseKey] = useState(0);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [joiningId, setJoiningId] = useState<string | null>(null);
  const [joinError, setJoinError] = useState<string | null>(null);

  const [particles, setParticles] = useState<TapParticle[]>([]);
  const [plusBadges, setPlusBadges] = useState<TapPlus[]>([]);
  const [ripples, setRipples] = useState<TapRipple[]>([]);

  const fxSeqRef = useRef(0);
  const cleanupTimersRef = useRef<number[]>([]);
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

  useEffect(() => {
    return () => {
      for (const id of cleanupTimersRef.current) {
        window.clearTimeout(id);
      }
      cleanupTimersRef.current = [];
    };
  }, []);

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
      setJoinError(null);
      setParticles([]);
      setPlusBadges([]);
      setRipples([]);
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

  const contenders: PublicParticipant[] = tiebreak?.contenders ?? [];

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

  const spawnTapEffects = (clientX: number, clientY: number) => {
    if (reducedMotion) return;
    const x = clientX > 0 ? clientX : window.innerWidth / 2;
    const y = clientY > 0 ? clientY : window.innerHeight / 2;

    const batchParticles: TapParticle[] = [];
    const particleCount = 4;
    for (let i = 0; i < particleCount; i++) {
      fxSeqRef.current += 1;
      batchParticles.push({
        id: fxSeqRef.current,
        x: x + (Math.random() - 0.5) * 44,
        y: y + (Math.random() - 0.5) * 20,
        dx: Math.round((Math.random() - 0.5) * 140),
        rot: Math.round((Math.random() - 0.5) * 480),
        glyph: PARTICLE_GLYPHS[Math.floor(Math.random() * PARTICLE_GLYPHS.length)],
        color: PARTICLE_COLORS[Math.floor(Math.random() * PARTICLE_COLORS.length)],
        size: 16 + Math.floor(Math.random() * 14),
      });
    }

    fxSeqRef.current += 1;
    const plusId = fxSeqRef.current;
    fxSeqRef.current += 1;
    const rippleId = fxSeqRef.current;

    const pIds = new Set(batchParticles.map((p) => p.id));

    setParticles((prev) => [...prev.slice(-24), ...batchParticles]);
    setPlusBadges((prev) => [...prev.slice(-8), { id: plusId, x, y }]);
    setRipples((prev) => [...prev.slice(-5), { id: rippleId, x, y }]);

    const timer = window.setTimeout(() => {
      setParticles((prev) => prev.filter((p) => !pIds.has(p.id)));
      setPlusBadges((prev) => prev.filter((b) => b.id !== plusId));
      setRipples((prev) => prev.filter((r) => r.id !== rippleId));
      cleanupTimersRef.current = cleanupTimersRef.current.filter((t) => t !== timer);
    }, 920);
    cleanupTimersRef.current.push(timer);
  };

  const handleTapPointerDown = (event: PointerEvent<HTMLButtonElement>) => {
    // Con dos jugadores, el dedo del segundo no es el "principal": se admite,
    // pero solo un dedo a la vez por botón.
    if (compact) {
      if (Date.now() - heldPointerRef.current < 300) return;
      heldPointerRef.current = Date.now();
    } else if (!event.isPrimary) {
      return;
    }
    if (!canTapNow) return;
    event.preventDefault();
    queuedTapsRef.current += 1;
    setLocalTaps((prev) => prev + 1);
    setTapPulseKey((prev) => prev + 1);
    spawnTapEffects(event.clientX, event.clientY);
  };

  const handleJoinTeam = async (finalistId: string) => {
    if (!categoryId || !tiebreak || joiningId !== null) return;
    setJoinError(null);
    setJoiningId(finalistId);
    try {
      const ack = await onJoinTeam({
        categoryId,
        round,
        attempt: tiebreak.attempt,
        finalistId,
      });
      if (!ack.ok) {
        setJoinError(ack.message || 'No pudimos unirte a ese equipo. Inténtalo de nuevo.');
      }
    } finally {
      setJoiningId(null);
    }
  };

  // Roulette highlight index synced to rouletteEndsAt
  const rouletteIndex = useMemo(() => {
    if (status !== 'roulette' || contenders.length === 0) return 0;
    const endsAt = tiebreak?.rouletteEndsAt ?? serverNow + ROULETTE_MS;
    const remaining = Math.max(0, endsAt - serverNow);
    const elapsed = Math.max(0, ROULETTE_MS - remaining);
    const progressRatio = Math.min(1, elapsed / ROULETTE_MS);
    const eased = 1 - Math.pow(1 - progressRatio, 2.2);
    const totalSteps = contenders.length * 6;
    return Math.floor(eased * totalSteps) % contenders.length;
  }, [status, contenders.length, tiebreak?.rouletteEndsAt, serverNow]);

  if (compact) {
    const team = tiebreak?.contenders?.find((c) => c.id === myTeamId) ?? null;
    const canJoin =
      !team &&
      tiebreak?.canJoin !== false &&
      (status === 'ready' || status === 'countdown' || status === 'active');
    const over = status === 'finished' || status === 'resolved' || status === 'roulette';
    const release = () => {
      heldPointerRef.current = 0;
    };
    return (
      <section
        className="flex min-h-0 flex-1 touch-none select-none flex-col gap-1.5 overflow-y-auto border-4 p-2"
        style={{ borderColor: compact.color }}
      >
        <p className="flex items-baseline justify-between gap-2 text-sm font-black">
          <span className="min-w-0 truncate" style={{ color: compact.color }}>
            {compact.name}
            {team ? `, equipo ${team.name}` : ''}
          </span>
          {status === 'active' && (
            <span className="shrink-0 font-display text-xl tabular-nums text-ivory">
              {tapWindowSeconds}s
            </span>
          )}
        </p>

        {status === 'active' && team ? (
          <button
            type="button"
            onPointerDown={handleTapPointerDown}
            onPointerUp={release}
            onPointerCancel={release}
            onPointerLeave={release}
            disabled={!canTapNow}
            aria-label={`${compact.name}: toca rápido`}
            className="flex min-h-[120px] w-full flex-1 touch-none flex-col items-center justify-center rounded-3xl text-obsidian active:scale-95"
            style={{ background: compact.color }}
          >
            <span className="font-display text-3xl font-black">¡TOCA, {compact.name}!</span>
            <span className="font-display text-6xl font-black tabular-nums">{localTaps}</span>
          </button>
        ) : (
          <div className="flex flex-1 flex-col items-center justify-center gap-2 text-center">
            {over ? (
              <p className="text-base font-bold text-ivory">Terminó. Mira al anfitrión.</p>
            ) : (
              <>
                {status === 'countdown' && (
                  <p
                    className="font-display text-6xl font-black tabular-nums"
                    style={{ color: compact.color }}
                  >
                    {countdownNumber}
                  </p>
                )}
                {team && status === 'ready' && (
                  <p className="text-sm font-semibold text-ivory">
                    Pon el dedo aquí. Van a tocar al mismo tiempo.
                  </p>
                )}
                {canJoin && (
                  <>
                    <p className="text-sm font-semibold text-ivory">Elige a quién apoyar</p>
                    <div className="flex flex-wrap justify-center gap-2">
                      {(tiebreak?.contenders ?? []).map((c) => (
                        <button
                          key={c.id}
                          type="button"
                          disabled={joiningId !== null}
                          onClick={() => void handleJoinTeam(c.id)}
                          className="min-h-[48px] rounded-xl border-2 px-4 text-base font-black text-ivory"
                          style={{ borderColor: compact.color }}
                        >
                          {c.name}
                        </button>
                      ))}
                    </div>
                  </>
                )}
                {!team && !canJoin && tiebreak && (
                  <p className="text-sm font-semibold text-ivory">Esta vez le toca mirar.</p>
                )}
                {joinError && <p className="text-sm text-ruby-soft">{joinError}</p>}
              </>
            )}
          </div>
        )}
      </section>
    );
  }

  if (!tiebreak) {
    return (
      <SuspenseScreen
        eyebrow={current ? <CategoryName name={current.name} /> : 'Desempate'}
        title="Preparando el desempate…"
        message="En unos instantes verás los equipos enfrentados."
      />
    );
  }

  // Resolved state: suspense without revealing winner
  if (status === 'resolved') {
    return (
      <SuspenseScreen
        eyebrow={current ? <CategoryName name={current.name} /> : 'Desempate'}
        title="¡Resultado listo!"
        message="La batalla terminó. Mira hacia el anfitrión mientras se revela el ganador."
        icon="sparkles"
      />
    );
  }

  const myContender = contenders.find((c) => c.id === myTeamId) ?? null;
  const mayJoin = tiebreak.canJoin !== false;
  const canJoinTeam =
    mayJoin && !myTeamId && (status === 'ready' || status === 'countdown' || status === 'active');

  const renderContenderCards = (mode: 'plain' | 'live_mystery' | 'sealed') => (
    <div
      className={`grid gap-3 ${
        contenders.length === 2 ? 'grid-cols-2' : 'grid-cols-2 sm:grid-cols-3'
      }`}
    >
      {contenders.map((contender, idx) => {
        const isMyTeam = myTeamId === contender.id;
        const isRouletteHighlighted = status === 'roulette' && idx === rouletteIndex;
        const roster = tiebreak.rosters?.[contender.id] ?? [];

        return (
          <div key={contender.id} className="flex flex-col gap-2 min-w-0">
            <div
              className={`relative flex flex-col items-center gap-2.5 rounded-3xl border p-3.5 text-center transition-transform ${
                isRouletteHighlighted
                  ? 'scale-[1.04] border-gold-bright bg-gold/25'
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

              <Avatar
                src={contender.photo || contender.thumb}
                name={contender.name}
                size="lg"
                ring={isMyTeam || isRouletteHighlighted}
                participantId={contender.id}
              />

              <p className="w-full break-words font-display text-sm sm:text-base font-bold leading-snug text-ivory">
                {contender.name}
              </p>

              {mode === 'sealed' && (
                <div className="w-full space-y-1.5 pt-1">
                  <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl border border-gold/45 bg-gold/20">
                    <span className="mystery-q font-display text-3xl font-black leading-none text-gold-gradient">
                      ?
                    </span>
                  </div>
                  <p className="text-[11px] font-semibold uppercase tracking-[0.1em] text-sand/85">
                    Resultado oculto
                  </p>
                </div>
              )}

              {mode === 'live_mystery' && (
                <div className="w-full space-y-1.5 pt-1">
                  <div className="h-2.5 w-full overflow-hidden rounded-full bg-white/10">
                    <motion.div
                      animate={
                        reducedMotion
                          ? undefined
                          : { scaleX: [0.3, 0.92, 0.45, 0.85, 0.35] }
                      }
                      transition={{
                        duration: 2.1,
                        repeat: Infinity,
                        delay: idx * 0.35,
                        ease: 'easeInOut',
                      }}
                      className="h-full origin-left rounded-full bg-gold-deep"
                    />
                  </div>
                  <p className="text-[11px] font-semibold text-gold-bright">
                    ¡Sumando toques…!
                  </p>
                </div>
              )}

              {canJoinTeam && (
                <GoldButton
                  size="sm"
                  fullWidth
                  disabled={joiningId !== null}
                  onClick={() => void handleJoinTeam(contender.id)}
                  className="mt-1 text-xs"
                >
                  <UsersIcon className="h-3.5 w-3.5 shrink-0" />
                  {joiningId === contender.id ? 'Uniéndote…' : 'Unirme'}
                </GoldButton>
              )}
            </div>

            {/* Compact team roster: photo + name underneath each team card */}
            {roster.length > 0 && (
              <div className="rounded-2xl border border-gold/18 bg-obsidian/65 p-2.5">
                <ul className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                  {roster.map((member) => {
                    const isMe = Boolean(meId && member.id === meId);
                    const memberInner = (
                      <>
                        <Avatar
                          src={member.thumb || member.photo}
                          name={member.name}
                          size="xs"
                          ring={isMe}
                          participantId={member.id}
                        />
                        <span
                          className={`truncate text-xs font-semibold ${
                            isMe ? 'text-gold-bright' : 'text-ivory/90'
                          }`}
                        >
                          {member.name}
                          {isMe ? ' (Tú)' : ''}
                        </span>
                      </>
                    );
                    return (
                      <li key={member.id} className="min-w-0">
                        {isMe ? (
                          <button
                            type="button"
                            onClick={openPanel}
                            aria-label="Mandar una reacción con tu foto"
                            aria-haspopup="dialog"
                            className="flex w-full items-center gap-2 rounded-xl border border-gold/40 bg-gold/14 px-2 py-1.5 text-left min-w-0 active:scale-[0.98]"
                          >
                            {memberInner}
                          </button>
                        ) : (
                          <div className="flex items-center gap-2 rounded-xl bg-white/[0.03] px-2 py-1.5 min-w-0">
                            {memberInner}
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );

  // Active battle view for players ON a team: GIANT tap button with falling particles!
  if (status === 'active' && myContender) {
    return (
      <div className="mx-auto flex w-full max-w-md flex-1 flex-col gap-3 min-h-[calc(100dvh-var(--hueco-fijo,110px))]">
        {/* Tap feedback overlay */}
        {ripples.map((r) => (
          <span
            key={r.id}
            className="tap-ripple-ring"
            style={{ left: `${r.x}px`, top: `${r.y}px` }}
            aria-hidden="true"
          />
        ))}
        {particles.map((p) => {
          const style: CSSProperties = {
            left: `${p.x}px`,
            top: `${p.y}px`,
            color: p.color,
            fontSize: `${p.size}px`,
            ['--dx' as string]: `${p.dx}px`,
            ['--rot' as string]: `${p.rot}deg`,
          };
          return (
            <span key={p.id} className="tap-particle" style={style} aria-hidden="true">
              {p.glyph}
            </span>
          );
        })}
        {plusBadges.map((b) => (
          <span
            key={b.id}
            className="tap-plus-badge font-display text-2xl font-black text-ivory drop-shadow-[0_2px_8px_rgba(0,0,0,0.65)]"
            style={{ left: `${b.x}px`, top: `${b.y}px` }}
            aria-hidden="true"
          >
            +1
          </span>
        ))}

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
            className="h-full origin-left rounded-full bg-ruby-soft transition-transform duration-75"
            style={{
              transform: `scaleX(${Math.max(0, Math.min(1, tapWindowRemainingMs / TAP_WINDOW_MS))})`,
            }}
          />
        </div>

        <p className="text-center text-xs sm:text-sm font-semibold text-gold-bright">
          ¡Pulsa rápido el botón para que gane{' '}
          <strong className="text-ivory">{myContender.name}</strong>!
        </p>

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
            className="flex flex-col items-center gap-2.5"
          >
            <Avatar
              src={myContender.photo || myContender.thumb}
              name={myContender.name}
              size="lg"
              ring
            />
            <span className="font-display text-lg font-extrabold text-obsidian/90 leading-tight">
              ¡Vamos, {myContender.name}!
            </span>
            <span className="font-display text-4xl sm:text-5xl font-black tracking-[0.04em] text-obsidian">
              ¡TOCA!
            </span>
            <div className="inline-flex items-center gap-2">
              <BoltIcon className="h-7 w-7 text-obsidian" />
              <span className="font-display text-5xl sm:text-6xl font-black tabular-nums leading-none text-obsidian">
                {localTaps}
              </span>
            </div>
            <span className="text-xs font-bold uppercase tracking-[0.14em] text-obsidian/80">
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
    <div className="mx-auto w-full max-w-2xl space-y-4">
      <GalaCard highlight className="text-center py-5 space-y-2.5">
        <div className="inline-flex items-center gap-1.5 rounded-full border border-gold/40 bg-gold/12 px-3 py-1 text-xs font-bold uppercase tracking-[0.12em] text-gold-bright">
          <BoltIcon className="h-3.5 w-3.5" />
          Desempate · Intento {tiebreak.attempt} de {tiebreak.maxAttempts}
        </div>
        <h1 className="font-display text-2xl sm:text-3xl font-bold text-gold-gradient leading-tight">
          {current ? <CategoryName name={current.name} /> : 'Batalla de toques'}
        </h1>

        {status === 'ready' && (
          <p className="text-sm sm:text-[15px] text-sand leading-relaxed">
            {myContender
              ? `Estás en el equipo de ${myContender.name} porque votaste por esa persona. Esperando que el admin lance la batalla.`
              : mayJoin
                ? '¡Hubo empate! Como no votaste por ninguno de los empatados, elige el equipo que quieres apoyar.'
                : '¡Hubo empate! Esta vez te toca mirar la batalla.'}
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
              {myContender
                ? `¡Prepárate para pulsar por ${myContender.name}!`
                : mayJoin
                  ? '¡Prepárate! Elige un equipo abajo'
                  : '¡Empieza la batalla!'}
            </p>
          </div>
        )}

        {status === 'active' && !myContender && mayJoin && (
          <div className="space-y-2 pt-1">
            <p className="text-sm text-sand leading-relaxed">
              ¡La batalla está en marcha! Elige un equipo abajo para ayudarle pulsando rápido su botón.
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
              : '¡Batalla terminada! Los resultados están sellados hasta que el anfitrión los revele.'}
          </p>
        )}

        {status === 'roulette' && (
          <div className="inline-flex items-center gap-2 text-sm font-bold text-gold-bright pt-1">
            <SparklesIcon className="h-4 w-4 animate-spin" />
            <span>Sorteando el ganador en vivo…</span>
          </div>
        )}
      </GalaCard>

      {joinError && <InlineAlert tone="error">{joinError}</InlineAlert>}

      {renderContenderCards(
        status === 'finished' ? 'sealed' : status === 'active' ? 'live_mystery' : 'plain',
      )}

      {(myContender ? status === 'ready' : canJoinTeam) && (
        <GalaCard className="text-center text-sm text-sand space-y-1.5 leading-relaxed">
          {myContender ? (
            <p>
              Para el desempate tienes que pulsar rápido el botón de{' '}
              <strong className="text-gold-bright">{myContender.name}</strong> para que gane tu
              equipo. Usa un solo dedo cuando empiece la cuenta.
            </p>
          ) : (
            <p>
              Cuando hay empate, cada quien pertenece al equipo de quien votó. Como no votaste por
              ninguno de los empatados, puedes <strong className="text-gold-bright">elegir cualquier equipo</strong>{' '}
              (no importa si quedan desbalanceados) y ayudarle tocando rápido su botón.
            </p>
          )}
        </GalaCard>
      )}
      {panel}
    </div>
  );
}
