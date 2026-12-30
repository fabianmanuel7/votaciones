import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { PublicParticipant } from '../../../../shared/types';
import { PhotoFill } from '../ui/GalaUI';
import { CloseIcon } from '../ui/Icons';

/** Segundos que tarda la foto en mostrarse completa. */
const REVEAL_SECONDS = 7;
const START_ZOOM = 6;
const RECORD_KEY = 'vot_quien_es_record';

interface Round {
  answer: PublicParticipant;
  options: PublicParticipant[];
  /** Punto de la foto que se amplía, en porcentaje. */
  origin: string;
}

function shuffle<T>(items: T[]): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function newRound(people: PublicParticipant[], previousId?: string): Round {
  const pool = people.filter((p) => p.id !== previousId);
  const answer = pool[Math.floor(Math.random() * pool.length)];
  const others = shuffle(people.filter((p) => p.id !== answer.id)).slice(0, 3);
  return {
    answer,
    options: shuffle([answer, ...others]),
    origin: `${30 + Math.random() * 40}% ${25 + Math.random() * 40}%`,
  };
}

function readRecord(): number {
  try {
    return Number(localStorage.getItem(RECORD_KEY)) || 0;
  } catch {
    return 0;
  }
}

function GameBoard({ people, onClose }: { people: PublicParticipant[]; onClose: () => void }) {
  const [round, setRound] = useState(() => newRound(people));
  const [picked, setPicked] = useState<string | null>(null);
  const [zoomedOut, setZoomedOut] = useState(false);
  const [streak, setStreak] = useState(0);
  const [record, setRecord] = useState(readRecord);
  const nextTimer = useRef<number | undefined>(undefined);

  // Arranca el alejamiento un instante después de pintar la foto ampliada.
  useEffect(() => {
    setZoomedOut(false);
    const timer = window.setTimeout(() => setZoomedOut(true), 80);
    return () => window.clearTimeout(timer);
  }, [round]);

  useEffect(() => () => window.clearTimeout(nextTimer.current), []);

  const answered = picked !== null;

  const choose = (id: string) => {
    if (answered) return;
    setPicked(id);
    const next = id === round.answer.id ? streak + 1 : 0;
    setStreak(next);
    if (next > record) {
      setRecord(next);
      try {
        localStorage.setItem(RECORD_KEY, String(next));
      } catch {
        // Sin almacenamiento el récord dura lo que dure la pantalla.
      }
    }
    nextTimer.current = window.setTimeout(() => {
      setPicked(null);
      setRound((r) => newRound(people, r.answer.id));
    }, 1500);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="¿Quién es?"
      className="fixed inset-0 z-40 flex flex-col overflow-y-auto bg-black safe-top safe-bottom"
    >
      <div className="mx-auto flex w-full max-w-md flex-1 flex-col gap-1">
        <div className="flex items-center justify-between gap-2 px-3">
          <h2 className="font-display text-4xl">¿Quién es?</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar el juego"
            className="flex h-12 w-12 items-center justify-center bg-velvet"
          >
            <CloseIcon className="h-6 w-6" />
          </button>
        </div>
        <p className="flex justify-between bg-pink px-3 py-2 text-sm font-extrabold tabular-nums">
          <span>Seguidas: {streak}</span>
          <span>Tu récord: {record}</span>
        </p>

        <div className="relative min-h-[220px] w-full flex-1 overflow-hidden">
          <span
            key={round.answer.id + round.origin}
            className="absolute inset-0"
            style={{
              transformOrigin: round.origin,
              transform: `scale(${zoomedOut || answered ? 1 : START_ZOOM})`,
              transition: answered
                ? 'transform 0.25s ease-out'
                : zoomedOut
                  ? `transform ${REVEAL_SECONDS}s linear`
                  : 'none',
            }}
          >
            <PhotoFill src={round.answer.photo || round.answer.thumb} name={round.answer.name} />
          </span>
        </div>

        <div className="grid grid-cols-2 gap-1">
          {round.options.map((person) => {
            const tone = !answered
              ? 'bg-white text-black'
              : person.id === round.answer.id
                ? 'bg-emerald-soft text-black'
                : person.id === picked
                  ? 'bg-pink text-white'
                  : 'bg-velvet text-sand';
            return (
              <button
                key={person.id}
                type="button"
                onClick={() => choose(person.id)}
                className={`font-display min-h-[68px] min-w-0 px-2 text-2xl break-words ${tone}`}
              >
                {person.name}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}

/** Juego opcional para los ratos de espera: adivinar de quién es la foto. */
export function WaitingGame({
  participants,
  meId,
  className = '',
}: {
  participants: PublicParticipant[];
  meId: string;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const people = participants.filter((p) => p.id !== meId);
  if (people.length < 4) return null;

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={`shine font-display flex min-h-[56px] w-full items-center justify-center bg-cyan px-3 py-2 text-center text-xl text-black ${className}`}
      >
        Jugar «¿Quién es?» mientras esperas
      </button>
      {open &&
        createPortal(
          <GameBoard people={people} onClose={() => setOpen(false)} />,
          document.body,
        )}
    </>
  );
}
