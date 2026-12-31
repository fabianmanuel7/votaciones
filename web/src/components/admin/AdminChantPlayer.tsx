import { useEffect, useRef, useState } from 'react';
import { REVEAL_SUSPENSE_MS } from '../../../../shared/constants';
import type { PublicParticipant, Snapshot } from '../../../../shared/types';
import { assetUrl, keepInMemory } from '../../lib/precarga';
import { DRUMROLL_SOUND_URL, TADA_SOUND_URL } from '../../lib/reactionSound';
import { SecondaryButton } from '../ui/GalaUI';
import { StopIcon, VolumeIcon } from '../ui/Icons';

type Stage = 'idle' | 'intro' | 'drumroll' | 'tada' | 'chant';

/** WAV de una sola muestra muda. */
const SILENCE = 'data:audio/wav;base64,UklGRiYAAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YQIAAAAAAA==';

/**
 * Reproduce en el equipo del admin (conectado al parlante):
 * - En FINAL.PRESENTACION: la frase corta (~1,5 s) cuando se revela cada finalista.
 * - En FINAL.REVELADO: redoble de tambores -> tatán -> cántico de victoria del ganador.
 */
export function AdminChantPlayer({ snapshot }: { snapshot: Snapshot }) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const sfxRef = useRef<HTMLAudioElement | null>(null);

  const [stage, setStage] = useState<Stage>('idle');
  const [label, setLabel] = useState<string>('');
  const [playing, setPlaying] = useState(false);
  const [blocked, setBlocked] = useState(false);
  const [winnerIndex, setWinnerIndex] = useState(0);

  const winners =
    snapshot.phase === 'FINAL.REVELADO'
      ? (snapshot.revealed?.winners ?? []).filter((w) => w.victoryAudio)
      : [];
  const winnersRef = useRef<PublicParticipant[]>(winners);
  winnersRef.current = winners;

  const revealKey =
    snapshot.phase === 'FINAL.REVELADO' && snapshot.categoryId
      ? `${snapshot.categoryId}_${snapshot.round}`
      : '';

  const presentationKey =
    snapshot.phase === 'FINAL.PRESENTACION' && snapshot.categoryId
      ? snapshot.categoryId
      : '';
  const revealedFinalists =
    snapshot.phase === 'FINAL.PRESENTACION' ? (snapshot.current?.finalists ?? []) : [];
  const lastFinalistCountRef = useRef<{ categoryId: string; count: number } | null>(null);

  const lastIntroRef = useRef<PublicParticipant | null>(null);
  const winnerIndexRef = useRef(0);
  winnerIndexRef.current = winnerIndex;

  const stopAll = () => {
    const a = audioRef.current;
    const s = sfxRef.current;
    if (a) a.pause();
    if (s) s.pause();
    setPlaying(false);
  };

  const playUrl = (
    el: HTMLAudioElement | null,
    url: string,
    nextStage: Stage,
    nextLabel: string,
  ): Promise<boolean> => {
    if (!el) return Promise.resolve(false);
    setStage(nextStage);
    setLabel(nextLabel);
    el.src = assetUrl(url);
    el.currentTime = 0;
    return el.play().then(
      () => {
        setBlocked(false);
        setPlaying(true);
        return true;
      },
      () => {
        setBlocked(true);
        setPlaying(false);
        return false;
      },
    );
  };

  const playWinnerChant = (at: number) => {
    const list = winnersRef.current;
    const w = list[at];
    if (!w?.victoryAudio) {
      setStage('idle');
      setPlaying(false);
      return;
    }
    setWinnerIndex(at);
    void playUrl(audioRef.current, w.victoryAudio, 'chant', `Cántico: ${w.name}`);
  };

  const playRef = useRef({ playUrl, playWinnerChant, stopAll });
  playRef.current = { playUrl, playWinnerChant, stopAll };

  // Los celulares (sobre todo iPhone) solo dejan sonar un reproductor que ya se
  // haya usado tras un toque: el primer toque en el panel los deja habilitados.
  useEffect(() => {
    const unlock = () => {
      for (const el of [sfxRef.current, audioRef.current]) {
        if (!el || el.getAttribute('src')) continue;
        el.src = SILENCE;
        void el.play().catch(() => {});
      }
      document.removeEventListener('click', unlock, true);
    };
    document.addEventListener('click', unlock, true);
    return () => document.removeEventListener('click', unlock, true);
  }, []);

  // Precarga en memoria los efectos del admin y los audios grabados por participantes.
  const audioPreloadKey = snapshot.participants
    .map((p) => `${p.introAudio ?? ''},${p.victoryAudio ?? ''}`)
    .join('|');
  useEffect(() => {
    const urls = [DRUMROLL_SOUND_URL, TADA_SOUND_URL];
    for (const p of snapshot.participants) {
      if (p.introAudio) urls.push(p.introAudio);
      if (p.victoryAudio) urls.push(p.victoryAudio);
    }
    void keepInMemory(urls);
  }, [audioPreloadKey]);

  // Redoble de tambores -> tatán -> cántico de victoria en FINAL.REVELADO
  useEffect(() => {
    if (!revealKey) return;
    setBlocked(false);
    setWinnerIndex(0);
    winnerIndexRef.current = 0;
    let cancelled = false;
    let tadaFallbackTimer: number | undefined;

    // 1. Arranca el redoble apenas cambia a FINAL.REVELADO
    void playRef.current.playUrl(
      sfxRef.current,
      DRUMROLL_SOUND_URL,
      'drumroll',
      'Redoble de tambores…',
    );

    // 2. Al abrirse el ganador, detiene redoble y dispara el tatán
    const tadaTimer = window.setTimeout(() => {
      if (cancelled) return;
      sfxRef.current?.pause();
      void playRef.current
        .playUrl(sfxRef.current, TADA_SOUND_URL, 'tada', '¡Ganador revelado!')
        .then((started) => {
          if (cancelled) return;
          if (!started && winnersRef.current.length > 0) {
            tadaFallbackTimer = window.setTimeout(() => {
              if (!cancelled) playRef.current.playWinnerChant(0);
            }, 300);
          }
        });
    }, REVEAL_SUSPENSE_MS);

    return () => {
      cancelled = true;
      window.clearTimeout(tadaTimer);
      if (tadaFallbackTimer !== undefined) window.clearTimeout(tadaFallbackTimer);
      playRef.current.stopAll();
    };
  }, [revealKey]);

  // Frase corta de presentación cuando el admin revela cada finalista uno a uno
  useEffect(() => {
    if (!presentationKey) {
      lastFinalistCountRef.current = null;
      lastIntroRef.current = null;
      return;
    }
    const prev = lastFinalistCountRef.current;
    const count = revealedFinalists.length;
    lastFinalistCountRef.current = { categoryId: presentationKey, count };

    // Solo suena cuando avanza dentro de la misma categoría (no al recargar).
    if (!prev || prev.categoryId !== presentationKey || count <= prev.count) return;
    const newest = revealedFinalists[count - 1];
    if (!newest?.introAudio) return;

    lastIntroRef.current = newest;
    sfxRef.current?.pause();
    void playRef.current.playUrl(
      audioRef.current,
      newest.introAudio,
      'intro',
      `Finalista: ${newest.name}`,
    );
  }, [presentationKey, revealedFinalists]);

  const handleSfxEnded = () => {
    if (stage === 'tada') {
      setPlaying(false);
      if (winnersRef.current.length > 0) {
        playWinnerChant(0);
      } else {
        setStage('idle');
      }
    } else {
      setPlaying(false);
    }
  };

  const handleReplay = () => {
    if (stage === 'intro' && lastIntroRef.current?.introAudio) {
      void playUrl(
        audioRef.current,
        lastIntroRef.current.introAudio,
        'intro',
        `Finalista: ${lastIntroRef.current.name}`,
      );
      return;
    }
    if (winnersRef.current.length > 0) {
      playWinnerChant(0);
      return;
    }
    if (revealKey) {
      void playUrl(sfxRef.current, TADA_SOUND_URL, 'tada', '¡Ganador revelado!');
    }
  };

  const hasBar =
    (stage === 'intro' && Boolean(lastIntroRef.current)) ||
    (revealKey !== '' && (winners.length > 0 || blocked || stage === 'drumroll' || stage === 'tada'));

  return (
    <>
      <audio
        ref={sfxRef}
        preload="auto"
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={handleSfxEnded}
      />
      <audio
        ref={audioRef}
        preload="auto"
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => {
          setPlaying(false);
          if (stage === 'chant' && winnerIndexRef.current + 1 < winnersRef.current.length) {
            playWinnerChant(winnerIndexRef.current + 1);
          } else if (stage === 'intro') {
            // Conserva el botón para repetir la frase si hace falta.
          } else {
            setStage('idle');
          }
        }}
      />
      {hasBar && (
        <div className="no-print flex items-center justify-between gap-3 bg-gold px-4 py-2 text-black">
          <span className="font-display min-w-0 truncate text-xl">
            {label || (winners[0] ? `Cántico: ${winners[0].name}` : 'Sonido de gala')}
          </span>
          {blocked && <span className="text-xs font-extrabold">Toca para que suene</span>}
          <SecondaryButton
            size="sm"
            className="shrink-0"
            onClick={() => (playing ? stopAll() : handleReplay())}
          >
            {playing ? <StopIcon className="h-4 w-4" /> : <VolumeIcon className="h-4 w-4" />}
            {playing ? 'Detener' : 'Reproducir'}
          </SecondaryButton>
        </div>
      )}
    </>
  );
}
