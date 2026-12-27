import { useEffect, useMemo, useRef, useState } from 'react';
import confetti from 'canvas-confetti';
import { motion } from 'motion/react';
import {
  TIEBREAK_RESOLUTION_LABELS,
  WINNER_METHOD_LABELS,
} from '../../../../shared/constants';
import type { PublicCurrent, PublicRevealed } from '../../../../shared/types';
import { useReducedMotion } from '../../hooks/useReducedMotion';
import { Avatar, GalaCard } from '../ui/GalaUI';
import { CrownIcon, SparklesIcon, TrophyIcon } from '../ui/Icons';

export function FinalRevealedScreen({
  current,
  revealed,
  revealKey,
}: {
  current?: PublicCurrent;
  revealed?: PublicRevealed;
  revealKey: string;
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
    }, 1150);
    return () => window.clearTimeout(timer);
  }, [revealKey, reducedMotion]);

  useEffect(() => {
    if (!showWinner || reducedMotion || !revealed || revealed.winners.length === 0) return;
    if (firedForKeyRef.current === revealKey) return;
    firedForKeyRef.current = revealKey;

    const palette = ['#f6dc9a', '#e8c36a', '#fff4d6', '#b88b32', '#c83e63'];
    let burstTimer: number | undefined;

    try {
      void confetti({
        particleCount: 85,
        spread: 72,
        origin: { y: 0.56 },
        colors: palette,
        disableForReducedMotion: true,
      });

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
  }, [showWinner, reducedMotion, revealed, revealKey]);

  const sortedCounts = useMemo(() => {
    if (!revealed?.counts) return [];
    return [...revealed.counts].sort((a, b) => b.votes - a.votes);
  }, [revealed]);

  const maxVotes = useMemo(
    () => Math.max(1, ...sortedCounts.map((c) => c.votes)),
    [sortedCounts],
  );

  const winnerIds = useMemo(
    () => new Set((revealed?.winners ?? []).map((w) => w.id)),
    [revealed],
  );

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
            <TrophyIcon className="h-10 w-10" />
          </motion.div>
          <p className="text-xs font-bold uppercase tracking-[0.18em] text-gold-bright">
            {current?.name ?? 'Resultado final'}
          </p>
          <h1 className="font-display text-3xl font-bold text-gold-gradient">
            Y el ganador es…
          </h1>
        </GalaCard>
      </motion.div>
    );
  }

  const isMultiple = revealed.winners.length > 1;
  const participantMap = new Map(sortedCounts.map((c) => [c.participant.id, c.participant]));

  return (
    <div className="mx-auto w-full max-w-lg space-y-5 pb-6">
      <motion.div
        initial={{ opacity: 0, scale: 0.9, y: 18 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        transition={{ type: 'spring', stiffness: 260, damping: 20 }}
      >
        <GalaCard highlight className="relative overflow-hidden py-7 px-5 text-center space-y-5">
          <div className="space-y-1.5">
            <div className="inline-flex items-center gap-1.5 rounded-full border border-gold-bright/50 bg-gold/18 px-3 py-1 text-xs font-bold uppercase tracking-[0.14em] text-gold-bright">
              <CrownIcon className="h-3.5 w-3.5" />
              {isMultiple ? 'Ganadores compartidos' : 'Ganador oficial'}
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
              </div>
            ))}
          </div>

          <div className="inline-flex items-center gap-2 rounded-full border border-gold/30 bg-obsidian/70 px-3.5 py-1.5 text-xs font-semibold text-sand">
            <TrophyIcon className="h-3.5 w-3.5 text-gold-bright" />
            <span>{WINNER_METHOD_LABELS[revealed.method]}</span>
          </div>
        </GalaCard>
      </motion.div>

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

      {/* Resumen del desempate si existió */}
      {revealed.tiebreak && (
        <GalaCard className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-display text-base font-bold text-gold-bright">
              Resumen del desempate
            </h2>
            <span className="text-xs font-semibold text-sand">
              {revealed.tiebreak.attempts}{' '}
              {revealed.tiebreak.attempts === 1 ? 'ronda' : 'rondas'}
              {revealed.tiebreak.resolvedBy
                ? ` · ${TIEBREAK_RESOLUTION_LABELS[revealed.tiebreak.resolvedBy]}`
                : ''}
            </span>
          </div>

          <div className="space-y-2">
            {[...revealed.tiebreak.scores]
              .sort((a, b) => b.score - a.score)
              .map((row) => {
                const person = participantMap.get(row.finalistId);
                return (
                  <div
                    key={row.finalistId}
                    className="flex items-center justify-between gap-2 rounded-2xl border border-gold/20 bg-obsidian/60 px-3 py-2.5 text-sm"
                  >
                    <span className="truncate font-semibold text-ivory">
                      {person?.name ?? 'Finalista'}
                    </span>
                    <span className="shrink-0 text-xs text-sand tabular-nums">
                      {row.taps} toques / {row.base} ={' '}
                      <strong className="text-gold-bright">
                        {row.score.toFixed(1)} pts
                      </strong>
                    </span>
                  </div>
                );
              })}
          </div>
        </GalaCard>
      )}
    </div>
  );
}
