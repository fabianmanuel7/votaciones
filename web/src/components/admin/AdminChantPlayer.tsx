import { useEffect, useRef, useState } from 'react';
import type { Snapshot } from '../../../../shared/types';
import { SecondaryButton } from '../ui/GalaUI';
import { StopIcon, VolumeIcon } from '../ui/Icons';

/** Lo que tardan los celulares en pasar del suspenso al ganador. */
const REVEAL_DELAY_MS = 1100;

/**
 * Hace sonar el cántico del ganador en el equipo desde el que se revela,
 * pensado para el portátil conectado a un parlante.
 */
export function AdminChantPlayer({ snapshot }: { snapshot: Snapshot }) {
  const winners =
    snapshot.phase === 'FINAL.REVELADO'
      ? (snapshot.revealed?.winners ?? []).filter((w) => w.victoryAudio)
      : [];
  const key = winners.length > 0 ? `${snapshot.categoryId}_${snapshot.round}` : '';

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [blocked, setBlocked] = useState(false);

  const play = (at: number) => {
    const audio = audioRef.current;
    const winner = winners[at];
    if (!audio || !winner?.victoryAudio) return;
    setIndex(at);
    audio.src = winner.victoryAudio;
    audio.play().then(
      () => setBlocked(false),
      () => setBlocked(true),
    );
  };

  const playRef = useRef(play);
  playRef.current = play;

  useEffect(() => {
    if (!key) return;
    setBlocked(false);
    const audio = audioRef.current;
    const timer = window.setTimeout(() => playRef.current(0), REVEAL_DELAY_MS);
    return () => {
      window.clearTimeout(timer);
      audio?.pause();
    };
  }, [key]);

  const current = winners[index] ?? winners[0];

  return (
    <>
      <audio
        ref={audioRef}
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => {
          setPlaying(false);
          // Con ganadores compartidos suenan uno detrás de otro.
          if (index + 1 < winners.length) play(index + 1);
        }}
      />
      {current && (
        <div className="no-print flex items-center justify-between gap-3 bg-gold px-4 py-2 text-black">
          <span className="font-display min-w-0 truncate text-xl">
            {playing ? 'Sonando' : 'Cántico'}: {current.name}
          </span>
          {blocked && <span className="text-xs font-extrabold">Toca para que suene</span>}
          <SecondaryButton
            size="sm"
            className="shrink-0"
            onClick={() => (playing ? audioRef.current?.pause() : play(0))}
          >
            {playing ? <StopIcon className="h-4 w-4" /> : <VolumeIcon className="h-4 w-4" />}
            {playing ? 'Detener' : 'Reproducir'}
          </SecondaryButton>
        </div>
      )}
    </>
  );
}
