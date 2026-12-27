import { useEffect, useMemo, useRef, useState } from 'react';
import confetti from 'canvas-confetti';
import { motion } from 'motion/react';
import { WINNER_METHOD_LABELS } from '../../../../shared/constants';
import type { PublicCurrent, PublicParticipant, PublicRevealed } from '../../../../shared/types';
import { useReducedMotion } from '../../hooks/useReducedMotion';
import { Avatar, GalaCard } from '../ui/GalaUI';
import { BoltIcon, CrownIcon, SparklesIcon, StopIcon, TrophyIcon, VolumeIcon } from '../ui/Icons';

function VictoryChantPlayer({
  winner,
  autoPlay,
}: {
  winner: PublicParticipant;
  autoPlay: boolean;
}) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [blocked, setBlocked] = useState(false);
  const triedAutoPlayRef = useRef(false);

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio || !winner.victoryAudio || !autoPlay || triedAutoPlayRef.current) return;
    triedAutoPlayRef.current = true;

    const promise = audio.play();
    if (promise && typeof promise.then === 'function') {
      promise
        .then(() => {
          setPlaying(true);
          setBlocked(false);
        })
        .catch(() => {
          setBlocked(true);
          setPlaying(false);
        });
    }
  }, [winner.victoryAudio, autoPlay]);

  useEffect(() => {
    return () => {
      const audio = audioRef.current;
      if (audio) {
        audio.pause();
      }
    };
  }, []);

  if (!winner.victoryAudio) return null;

  const togglePlay = () => {
    const audio = audioRef.current;
    if (!audio) return;
    if (playing) {
      audio.pause();
      setPlaying(false);
      return;
    }
    audio.currentTime = 0;
    const promise = audio.play();
    if (promise && typeof promise.then === 'function') {
      promise
        .then(() => {
          setPlaying(true);
          setBlocked(false);
        })
        .catch(() => {
          setBlocked(true);
          setPlaying(false);
        });
    }
  };

  return (
    <div className="flex flex-col items-center gap-1.5">
      <audio
        ref={audioRef}
        src={winner.victoryAudio}
        preload="auto"
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => setPlaying(false)}
      />
      <button
        type="button"
        onClick={togglePlay}
        className={`inline-flex min-h-[48px] items-center justify-center gap-2.5 rounded-full border px-5 py-2.5 text-sm font-bold transition-transform active:scale-[0.97] ${
          playing
            ? 'border-gold-bright bg-gold/25 text-gold-bright shadow-[0_0_24px_rgba(232,195,106,0.38)]'
            : 'btn-gold'
        }`}
      >
        {playing ? (
          <>
            <span className="inline-flex items-end gap-[3px] h-4" aria-hidden="true">
              <span className="chant-wave-bar" style={{ animationDelay: '0ms' }} />
              <span className="chant-wave-bar" style={{ animationDelay: '180ms' }} />
              <span className="chant-wave-bar" style={{ animationDelay: '340ms' }} />
            </span>
            <StopIcon className="h-4 w-4" />
            <span>Pausar cántico</span>
          </>
        ) : (
          <>
            <VolumeIcon className="h-5 w-5" />
            <span>Escuchar cántico de victoria</span>
          </>
        )}
      </button>
      {blocked && !playing && (
        <span className="text-[11px] text-sand/85">
          Toca el botón para reproducir el audio
        </span>
      )}
    </div>
  );
}

export function FinalRevealedScreen({
  current,
  revealed,
  revealKey,
  meId,
}: {
  current?: PublicCurrent;
  revealed?: PublicRevealed;
  revealKey: string;
  meId?: string;
}) {
  const reducedMotion = useReducedMotion();
  const [showWinner, setShowWinner] = useState<boolean>(reducedMotion);
  const firedForKeyRef = useRef<string>('');

  useEffect(() => {
    if (reducedMotion) {
      setShowWinner(true);
      return;
    }
    setShowWinner(false);
    const timer = window.setTimeout(() => {
      setShowWinner(true);
    }, 1050);
    return () => window.clearTimeout(timer);
  }, [revealKey, reducedMotion]);

  const winnerIds = useMemo(
    () => new Set((revealed?.winners ?? []).map((w) => w.id)),
    [revealed],
  );

  const tb = revealed?.tiebreak;
  const myTeamId = tb?.myTeamId ?? null;
  const isMultiple = (revealed?.winners.length ?? 0) > 1;
  const iWonTiebreak = Boolean(tb && myTeamId && winnerIds.has(myTeamId) && !isMultiple);
  const rivalWonTiebreak = Boolean(tb && myTeamId && !winnerIds.has(myTeamId) && !isMultiple);

  useEffect(() => {
    if (!showWinner || reducedMotion || !revealed || revealed.winners.length === 0) return;
    if (firedForKeyRef.current === revealKey) return;
    firedForKeyRef.current = revealKey;

    const palette = iWonTiebreak
      ? ['#7ae4b3', '#6ad3a0', '#f6dc9a', '#e8c36a', '#fff4d6']
      : ['#f6dc9a', '#e8c36a', '#fff4d6', '#b88b32', '#c83e63'];
    let burstTimer: number | undefined;

    try {
      void confetti({
        particleCount: rivalWonTiebreak ? 45 : 95,
        spread: 74,
        origin: { y: 0.54 },
        colors: palette,
        disableForReducedMotion: true,
      });

      if (!rivalWonTiebreak) {
        burstTimer = window.setTimeout(() => {
          void confetti({
            particleCount: 55,
            angle: 60,
            spread: 58,
            origin: { x: 0.08, y: 0.62 },
            colors: palette,
            disableForReducedMotion: true,
          });
          void confetti({
            particleCount: 55,
            angle: 120,
            spread: 58,
            origin: { x: 0.92, y: 0.62 },
            colors: palette,
            disableForReducedMotion: true,
          });
        }, 320);
      }
    } catch {
      // Ignore confetti canvas errors
    }

    return () => {
      if (burstTimer !== undefined) window.clearTimeout(burstTimer);
      try {
        confetti.reset();
      } catch {
        // Ignore
      }
    };
  }, [showWinner, reducedMotion, revealed, revealKey, iWonTiebreak, rivalWonTiebreak]);

  const sortedCounts = useMemo(() => {
    if (!revealed?.counts) return [];
    return [...revealed.counts].sort((a, b) => b.votes - a.votes);
  }, [revealed]);

  const maxVotes = useMemo(
    () => Math.max(1, ...sortedCounts.map((c) => c.votes)),
    [sortedCounts],
  );

  const tbContenders = useMemo(() => {
    if (!tb?.contenders || tb.contenders.length === 0) return [];
    return tb.contenders;
  }, [tb]);

  const maxTbScore = useMemo(() => {
    const scores = tb?.scores ?? [];
    return Math.max(1, ...scores.map((s) => s.score));
  }, [tb]);

  if (!revealed) {
    return (
      <div className="mx-auto w-full max-w-md">
        <GalaCard highlight className="py-10 text-center">
          <p className="text-sand">Preparando la revelación…</p>
        </GalaCard>
      </div>
    );
  }

  if (!showWinner) {
    return (
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        className="mx-auto w-full max-w-md py-10"
      >
        <GalaCard highlight className="py-14 px-6 text-center space-y-5">
          <motion.div
            animate={{ scale: [0.95, 1.08, 0.95], opacity: [0.75, 1, 0.75] }}
            transition={{ duration: 0.9, repeat: Infinity, ease: 'easeInOut' }}
            className="mx-auto flex h-20 w-20 items-center justify-center rounded-full border border-gold-bright/60 bg-gold/20 text-gold-bright shadow-[0_0_50px_rgba(232,195,106,0.45)]"
          >
            {tb ? (
              <span className="font-display text-5xl font-black text-gold-gradient">?</span>
            ) : (
              <TrophyIcon className="h-10 w-10" />
            )}
          </motion.div>
          <p className="text-xs font-bold uppercase tracking-[0.18em] text-gold-bright">
            {current?.name ?? 'Resultado final'}
          </p>
          <h1 className="font-display text-3xl font-bold text-gold-gradient">
            {tb ? 'Abriendo resultados…' : 'Y el ganador es…'}
          </h1>
        </GalaCard>
      </motion.div>
    );
  }

  const firstWinnerWithAudio = revealed.winners.find((w) => Boolean(w.victoryAudio))?.id;

  const bannerBadgeClass = iWonTiebreak
    ? 'border-emerald-soft/60 bg-emerald-soft/20 text-emerald-soft'
    : rivalWonTiebreak
      ? 'border-ruby-soft/60 bg-wine/70 text-ruby-soft'
      : 'border-gold-bright/50 bg-gold/18 text-gold-bright';

  const bannerLabel = isMultiple
    ? 'Ganadores compartidos'
    : iWonTiebreak
      ? '¡Tu equipo ganó!'
      : rivalWonTiebreak
        ? 'Ganó el equipo rival'
        : 'Ganador oficial';

  const heroBorderClass = iWonTiebreak
    ? 'border-emerald-soft/60 bg-gradient-to-br from-emerald-soft/15 via-velvet/92 to-obsidian/95 shadow-[0_20px_60px_-20px_rgba(106,211,160,0.42)]'
    : rivalWonTiebreak
      ? 'border-ruby-soft/50 bg-gradient-to-br from-wine/50 via-velvet/92 to-obsidian/95 shadow-[0_20px_60px_-20px_rgba(240,123,141,0.35)]'
      : 'surface-gold-highlight';

  return (
    <div className="mx-auto w-full max-w-lg space-y-5 pb-6">
      <motion.div
        initial={{ opacity: 0, scale: 0.9, y: 18 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        transition={{ type: 'spring', stiffness: 260, damping: 20 }}
      >
        <div
          className={`relative overflow-hidden rounded-3xl border py-7 px-5 text-center space-y-5 ${heroBorderClass}`}
        >
          <div className="space-y-1.5">
            <div
              className={`inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1 text-xs font-black uppercase tracking-[0.14em] ${bannerBadgeClass}`}
            >
              {iWonTiebreak ? (
                <CrownIcon className="h-3.5 w-3.5" />
              ) : rivalWonTiebreak ? (
                <BoltIcon className="h-3.5 w-3.5" />
              ) : (
                <CrownIcon className="h-3.5 w-3.5" />
              )}
              {bannerLabel}
            </div>
            <h1 className="font-display text-xl sm:text-2xl font-bold text-ivory/95">
              {current?.name ?? 'Categoría premiada'}
            </h1>
          </div>

          <div
            className={`flex flex-wrap items-center justify-center gap-5 ${
              isMultiple ? 'pt-1' : ''
            }`}
          >
            {revealed.winners.map((winner) => (
              <div key={winner.id} className="flex flex-col items-center gap-3">
                <div className="relative">
                  <Avatar
                    src={winner.photo || winner.thumb}
                    name={winner.name}
                    size="xl"
                    ring
                  />
                  <span className="absolute -top-2 -right-2 flex h-9 w-9 items-center justify-center rounded-full border border-gold-bright bg-obsidian text-gold-bright shadow-lg">
                    <SparklesIcon className="h-5 w-5" />
                  </span>
                </div>
                <p className="font-display text-2xl sm:text-3xl font-black text-gold-gradient leading-tight">
                  {winner.name}
                </p>
                <VictoryChantPlayer
                  winner={winner}
                  autoPlay={winner.id === firstWinnerWithAudio}
                />
              </div>
            ))}
          </div>

          <div className="inline-flex items-center gap-2 rounded-full border border-gold/30 bg-obsidian/70 px-3.5 py-1.5 text-xs font-semibold text-sand">
            <TrophyIcon className="h-3.5 w-3.5 text-gold-bright" />
            <span>{WINNER_METHOD_LABELS[revealed.method]}</span>
          </div>
        </div>
      </motion.div>

      {/* Animated tiebreak showdown with per-player tap breakdown */}
      {tb && tbContenders.length > 0 && (
        <div
          className={`grid gap-3 ${
            tbContenders.length === 2 ? 'grid-cols-1 sm:grid-cols-2' : 'grid-cols-1 sm:grid-cols-2'
          }`}
        >
          {tbContenders.map((contender, idx) => {
            const scoreRow = tb.scores.find((s) => s.finalistId === contender.id);
            const teamData = tb.teams?.find((t) => t.finalistId === contender.id);
            const isWinningTeam = winnerIds.has(contender.id);
            const isMyTeam = myTeamId === contender.id;

            const cardClass = isWinningTeam
              ? isMyTeam
                ? 'border-emerald-soft/70 bg-gradient-to-b from-emerald-soft/18 via-velvet/92 to-obsidian/95 shadow-[0_14px_38px_-14px_rgba(106,211,160,0.45)]'
                : 'border-gold-bright/70 bg-gradient-to-b from-gold/20 via-velvet/92 to-obsidian/95 shadow-[0_14px_38px_-14px_rgba(232,195,106,0.45)]'
              : isMyTeam
                ? 'border-ruby-soft/45 bg-gradient-to-b from-wine/35 via-obsidian/90 to-obsidian/95 opacity-85'
                : 'surface-card border-white/12 opacity-75';

            return (
              <motion.div
                key={contender.id}
                initial={reducedMotion ? false : { opacity: 0, y: 20, scale: 0.92 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                transition={{
                  type: 'spring',
                  stiffness: 240,
                  damping: 20,
                  delay: Math.min(idx * 0.18, 0.5),
                }}
                className="flex flex-col gap-2.5"
              >
                <div
                  className={`flex flex-col items-center gap-2 rounded-3xl border p-4 text-center ${cardClass}`}
                >
                  <div className="flex flex-wrap items-center justify-center gap-1.5 min-h-[22px]">
                    {isWinningTeam && (
                      <span
                        className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[10px] font-black uppercase tracking-[0.08em] ${
                          isMyTeam
                            ? 'bg-emerald-soft text-obsidian'
                            : 'bg-gold-bright text-obsidian'
                        }`}
                      >
                        <CrownIcon className="h-3 w-3" />
                        {isMyTeam ? 'Tu equipo · Ganó' : 'Ganador'}
                      </span>
                    )}
                    {!isWinningTeam && isMyTeam && (
                      <span className="rounded-full border border-ruby-soft/50 bg-wine/70 px-2.5 py-0.5 text-[10px] font-black uppercase tracking-[0.08em] text-ivory">
                        Tu equipo
                      </span>
                    )}
                    {!isWinningTeam && !isMyTeam && (
                      <span className="rounded-full border border-white/15 bg-white/5 px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-[0.08em] text-sand/80">
                        Rival
                      </span>
                    )}
                  </div>

                  <Avatar
                    src={contender.photo || contender.thumb}
                    name={contender.name}
                    size="lg"
                    ring={isWinningTeam}
                  />

                  <p className="font-display text-base font-bold text-ivory leading-snug">
                    {contender.name}
                  </p>

                  {scoreRow && (
                    <div className="w-full space-y-1.5 pt-1">
                      <div className="flex items-baseline justify-center gap-1">
                        <span
                          className={`font-display text-2xl font-black tabular-nums ${
                            isWinningTeam
                              ? isMyTeam
                                ? 'text-emerald-soft'
                                : 'text-gold-bright'
                              : 'text-ivory/80'
                          }`}
                        >
                          {scoreRow.score.toFixed(1)}
                        </span>
                        <span className="text-xs font-semibold text-sand">pts</span>
                      </div>

                      <div className="h-2.5 w-full overflow-hidden rounded-full bg-white/10">
                        <motion.div
                          initial={{ scaleX: 0 }}
                          animate={{ scaleX: Math.max(0.03, scoreRow.score / maxTbScore) }}
                          transition={{
                            duration: 0.7,
                            delay: 0.25 + idx * 0.14,
                            ease: [0.22, 1, 0.36, 1],
                          }}
                          className={`h-full origin-left rounded-full ${
                            isWinningTeam
                              ? isMyTeam
                                ? 'bg-gradient-to-r from-emerald-soft/75 to-emerald-soft'
                                : 'bg-gradient-to-r from-gold-deep via-gold to-gold-bright'
                              : 'bg-white/30'
                          }`}
                        />
                      </div>

                      <p className="text-[11px] text-sand/85 tabular-nums">
                        {scoreRow.taps} toques · base {scoreRow.base}
                      </p>
                    </div>
                  )}
                </div>

                {/* Simple pretty list of players and their tap contributions */}
                {teamData && teamData.players.length > 0 && (
                  <div className="rounded-2xl border border-gold/18 bg-obsidian/70 p-3 space-y-2">
                    <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-sand/80 px-1">
                      Toques por jugador
                    </p>
                    <ul className="space-y-1.5">
                      {teamData.players.map((entry) => {
                        const isMe = Boolean(meId && entry.participant.id === meId);
                        return (
                          <li
                            key={entry.participant.id}
                            className={`flex items-center justify-between gap-2 rounded-xl px-2 py-1.5 text-xs ${
                              isMe ? 'bg-gold/14 border border-gold/35' : 'bg-white/[0.03]'
                            }`}
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <Avatar
                                src={entry.participant.thumb || entry.participant.photo}
                                name={entry.participant.name}
                                size="xs"
                              />
                              <span
                                className={`truncate font-semibold ${
                                  isMe ? 'text-gold-bright' : 'text-ivory'
                                }`}
                              >
                                {entry.participant.name}
                                {isMe ? ' (Tú)' : ''}
                              </span>
                            </div>
                            <span className="shrink-0 rounded-full bg-velvet/90 px-2 py-0.5 text-[11px] font-bold text-gold-bright tabular-nums">
                              {entry.taps}
                            </span>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                )}
              </motion.div>
            );
          })}
        </div>
      )}

      {/* Conteo de votos */}
      {sortedCounts.length > 0 && (
        <GalaCard className="space-y-3.5">
          <h2 className="font-display text-base font-bold text-gold-bright">
            Conteo de votos
          </h2>
          <div className="space-y-3">
            {sortedCounts.map((item, idx) => {
              const isWinner = winnerIds.has(item.participant.id);
              const ratio = Math.max(0.03, item.votes / maxVotes);
              return (
                <div key={item.participant.id} className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2.5">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <Avatar
                        src={item.participant.thumb || item.participant.photo}
                        name={item.participant.name}
                        size="xs"
                        ring={isWinner}
                      />
                      <span
                        className={`truncate text-sm font-semibold ${
                          isWinner ? 'text-gold-bright' : 'text-ivory'
                        }`}
                      >
                        {item.participant.name}
                      </span>
                    </div>
                    <span className="shrink-0 text-sm font-bold text-gold-bright tabular-nums">
                      {item.votes} {item.votes === 1 ? 'voto' : 'votos'}
                    </span>
                  </div>
                  <div className="h-2.5 w-full overflow-hidden rounded-full bg-white/10">
                    <motion.div
                      initial={{ scaleX: 0 }}
                      animate={{ scaleX: item.votes === 0 ? 0 : ratio }}
                      transition={{
                        duration: 0.55,
                        delay: Math.min(idx * 0.08, 0.45),
                        ease: [0.22, 1, 0.36, 1],
                      }}
                      className={`h-full origin-left rounded-full ${
                        isWinner
                          ? 'bg-gradient-to-r from-gold-deep via-gold to-gold-bright'
                          : 'bg-white/30'
                      }`}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </GalaCard>
      )}
    </div>
  );
}
