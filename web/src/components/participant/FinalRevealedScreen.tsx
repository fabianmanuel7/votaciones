import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import confetti from 'canvas-confetti';
import { motion } from 'motion/react';
import { WINNER_METHOD_LABELS, type ReactionEmoji } from '../../../../shared/constants';
import type { PublicCurrent, PublicParticipant, PublicRevealed } from '../../../../shared/types';
import { useReducedMotion } from '../../hooks/useReducedMotion';
import { REVEAL_SUSPENSE_MS } from '../admin/AdminChantPlayer';
import { CategoryName } from '../ui/CategoryName';
import { Avatar, CartelHeader, GalaCard, PhotoFill } from '../ui/GalaUI';
import { useReactionPanel } from '../ui/Reactions';
import { LiveEllipsis, Twinkles } from '../ui/Vanity';
import { CrownIcon, StopIcon, TrophyIcon, VolumeIcon } from '../ui/Icons';

// El sonido automático sale del panel de administración (el portátil con parlante):
// los celulares lo bloquean y, si no, sonarían todos a la vez.
function VictoryChantPlayer({ winner }: { winner: PublicParticipant }) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [blocked, setBlocked] = useState(false);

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
          playing ? 'border-black bg-black text-gold' : 'border-black bg-white text-black'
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
        <span className="text-xs font-bold text-black">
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
  onReact,
}: {
  current?: PublicCurrent;
  revealed?: PublicRevealed;
  revealKey: string;
  meId?: string;
  onReact: (emoji: ReactionEmoji) => void;
}) {
  const { openPanel, panel } = useReactionPanel(onReact);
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
    }, REVEAL_SUSPENSE_MS);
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
      ? ['#35e08a', '#ffe600', '#ffffff']
      : ['#ffe600', '#00c2ff', '#ff2e88', '#ffffff'];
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
      <div className="mx-auto w-full max-w-md p-3.5 safe-top">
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
        className="burst burst--fast flex flex-1 flex-col items-center justify-center px-4"
      >
        <Twinkles />
        <div className="relative w-full max-w-md bg-black px-5 py-10 text-center space-y-5 shadow-[12px_12px_0_#ffe600]">
          <motion.div
            animate={{ scale: [0.95, 1.12, 0.95] }}
            transition={{ duration: 0.9, repeat: Infinity, ease: 'easeInOut' }}
            className="mx-auto flex h-20 w-20 items-center justify-center text-gold"
          >
            {tb ? (
              <span className="font-display text-7xl">?</span>
            ) : (
              <TrophyIcon className="h-16 w-16" />
            )}
          </motion.div>
          <p className="text-base font-bold text-sand">
            {current ? <CategoryName name={current.name} /> : 'Resultado final'}
          </p>
          <h1
            aria-label={tb ? 'Abriendo resultados…' : 'Y el ganador es…'}
            className="font-display text-5xl leading-[1.05]"
          >
            <LiveEllipsis text={tb ? 'Abriendo resultados…' : 'Y el ganador es…'} />
          </h1>
        </div>
      </motion.div>
    );
  }

  const bannerLabel = isMultiple
    ? 'Ganadores compartidos'
    : iWonTiebreak
      ? '¡Tu equipo ganó!'
      : rivalWonTiebreak
        ? 'Ganó el equipo rival'
        : 'Ganador oficial';

  const bannerTone = iWonTiebreak ? 'green' : rivalWonTiebreak ? 'pink' : 'cyan';

  return (
    <div className="mx-auto w-full max-w-lg flex-1 pb-4 safe-bottom">
      <CartelHeader
        title={
          current ? <CategoryName name={current.name} /> : 'Categoría premiada'
        }
        description={
          current ? { name: current.name, description: current.description } : undefined
        }
        tone={bannerTone}
        left={bannerLabel}
        right={<span className="text-xs">{WINNER_METHOD_LABELS[revealed.method]}</span>}
      />

      <motion.div
        initial={{ opacity: 0, scale: 0.9 }}
        animate={{ opacity: 1, scale: 1 }}
        transition={{ type: 'spring', stiffness: 260, damping: 20 }}
      >
        <div className="burst flex items-center justify-center gap-5 px-4 pb-7 pt-12">
          <Twinkles />
          {revealed.winners.map((winner, idx) => (
            // La foto cae como un sello, luego llega la corona y queda meciéndose.
            <motion.div
              key={winner.id}
              initial={{ scale: 1.7, opacity: 0, rotate: idx % 2 ? -12 : 12 }}
              animate={{ scale: 1, opacity: 1, rotate: 0 }}
              transition={{ type: 'spring', stiffness: 220, damping: 14, delay: idx * 0.15 }}
              className={isMultiple ? 'w-[42%]' : 'w-[70%] max-w-[300px]'}
            >
              <div className="sway relative" style={{ '--delay': `${idx * -1.1}s` } as CSSProperties}>
                <motion.span
                  aria-hidden="true"
                  initial={{ y: -70, opacity: 0, rotate: -30 }}
                  animate={{ y: 0, opacity: 1, rotate: -10 }}
                  transition={{ type: 'spring', stiffness: 260, damping: 11, delay: 0.45 + idx * 0.15 }}
                  className="absolute -top-9 left-1/2 z-10 -ml-7 text-gold drop-shadow-[3px_3px_0_#000]"
                >
                  <CrownIcon className="h-14 w-14 fill-current" />
                </motion.span>
                <div
                  className={`bg-white p-[9px] shadow-[12px_12px_0_#000] ${idx % 2 ? 'rotate-2' : '-rotate-2'}`}
                >
                  {meId && winner.id === meId ? (
                    <button
                      type="button"
                      onClick={openPanel}
                      aria-label="Mandar una reacción con tu foto"
                      aria-haspopup="dialog"
                      data-participant-avatar={winner.id}
                      className="relative block aspect-square w-full active:scale-[0.98]"
                    >
                      <PhotoFill src={winner.photo || winner.thumb} name={winner.name} />
                    </button>
                  ) : (
                    <span
                      data-participant-avatar={winner.id}
                      className="relative block aspect-square"
                    >
                      <PhotoFill src={winner.photo || winner.thumb} name={winner.name} />
                    </span>
                  )}
                </div>
              </div>
            </motion.div>
          ))}
        </div>

        <div className="space-y-3 bg-gold px-3 py-3 text-center text-black">
          {revealed.winners.map((winner) => (
            <div key={winner.id} className="space-y-1">
              <motion.p
                initial={{ scale: 0.3, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                transition={{ type: 'spring', stiffness: 320, damping: 12, delay: 0.3 }}
                className={`font-display leading-[1.05] break-words ${
                  isMultiple ? 'text-4xl' : 'text-[clamp(44px,16vw,72px)]'
                }`}
              >
                {winner.name}
              </motion.p>
              <VictoryChantPlayer winner={winner} />
            </div>
          ))}
        </div>
      </motion.div>

      {/* Conteo de votos */}
      {sortedCounts.length > 0 && (
        <div className="space-y-2 bg-white px-3 py-3 text-black">
          <h2 className="font-display text-2xl">Conteo de votos</h2>
          <ul className="space-y-2">
            {sortedCounts.map((item, idx) => {
              const isWinner = winnerIds.has(item.participant.id);
              const isSelfRow = Boolean(meId && item.participant.id === meId);
              const ratio = item.votes / maxVotes;
              const rowInner = (
                <>
                  <span
                    data-participant-avatar={item.participant.id}
                    className="relative h-8 w-8 shrink-0 overflow-hidden rounded-full border-2 border-black"
                  >
                    <PhotoFill
                      src={item.participant.thumb || item.participant.photo}
                      name={item.participant.name}
                      className="inset-0 h-full w-full !text-xs"
                    />
                  </span>
                  <span className="relative h-[30px] min-w-0 flex-1 overflow-hidden rounded-lg bg-[#efefef]">
                    <motion.span
                      initial={{ scaleX: 0 }}
                      animate={{ scaleX: ratio }}
                      transition={{
                        duration: 0.55,
                        delay: Math.min(idx * 0.08, 0.45),
                        ease: [0.22, 1, 0.36, 1],
                      }}
                      className={`absolute inset-0 origin-left ${isWinner ? 'bg-gold' : 'bg-[#8fe0ff]'}`}
                    />
                    <span className="relative block truncate px-2.5 text-[13px] font-extrabold leading-[30px]">
                      {item.participant.name}
                      {isSelfRow ? ' (Tú)' : ''}
                    </span>
                  </span>
                  <span className="font-display w-8 shrink-0 text-right text-2xl tabular-nums">
                    {item.votes}
                    <span className="sr-only"> {item.votes === 1 ? 'voto' : 'votos'}</span>
                  </span>
                </>
              );
              return (
                <li key={item.participant.id}>
                  {isSelfRow ? (
                    <button
                      type="button"
                      onClick={openPanel}
                      aria-label="Mandar una reacción con tu foto"
                      aria-haspopup="dialog"
                      className="flex h-[38px] w-full items-center gap-2 text-left active:scale-[0.99]"
                    >
                      {rowInner}
                    </button>
                  ) : (
                    <div className="flex h-[38px] items-center gap-2">{rowInner}</div>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {/* Animated tiebreak showdown with per-player tap breakdown */}
      {tb && tbContenders.length > 0 && (
        <div className="grid grid-cols-1 gap-3 px-3 pt-4 sm:grid-cols-2">
          {tbContenders.map((contender, idx) => {
            const scoreRow = tb.scores.find((s) => s.finalistId === contender.id);
            const teamData = tb.teams?.find((t) => t.finalistId === contender.id);
            const isWinningTeam = winnerIds.has(contender.id);
            const isMyTeam = myTeamId === contender.id;

            const cardClass = isWinningTeam
              ? isMyTeam
                ? 'border-emerald-soft/70 bg-emerald-soft/18'
                : 'border-gold-bright/70 bg-gold/20'
              : isMyTeam
                ? 'border-ruby-soft/45 bg-wine/35 opacity-85'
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
                    participantId={contender.id}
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
                                ? 'bg-emerald-soft/75'
                                : 'bg-gold-deep'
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
                                participantId={entry.participant.id}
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
      {panel}
    </div>
  );
}
