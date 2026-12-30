import type { CSSProperties } from 'react';
import { motion } from 'motion/react';
import type { PublicParticipant } from '../../../../shared/types';
import { CartelHeader, PhotoFill } from '../ui/GalaUI';
import { WaitingGame } from './WaitingGame';

export function LobbyScreen({
  participants,
  meId,
}: {
  participants: PublicParticipant[];
  meId: string;
}) {
  const count = participants.length;

  return (
    <div className="mx-auto w-full max-w-lg flex-1 pb-4 safe-bottom">
      <CartelHeader
        title="La premiación está por comenzar"
        tone="cyan"
        left="La encuesta abre pronto"
        right={
          // La cifra salta cada vez que llega alguien.
          <motion.span
            key={count}
            initial={{ scale: 1.7 }}
            animate={{ scale: 1 }}
            transition={{ type: 'spring', stiffness: 320, damping: 12 }}
            className="font-display inline-block origin-right text-xl tabular-nums"
          >
            {count} {count === 1 ? 'listo' : 'listos'}
          </motion.span>
        }
      />

      <WaitingGame participants={participants} meId={meId} />

      {count === 0 ? (
        <p className="py-8 text-center text-base text-sand">Esperando a los primeros invitados…</p>
      ) : (
        <div className="grid grid-cols-4 gap-1 pt-1">
          {participants.map((person, index) => {
            const isMe = person.id === meId;
            return (
              <motion.div
                key={person.id}
                initial={{ opacity: 0, scale: 0.72 }}
                animate={{ opacity: 1, scale: 1 }}
                transition={{
                  type: 'spring',
                  stiffness: 340,
                  damping: 22,
                  delay: Math.min(index * 0.03, 0.35),
                }}
                className="flex min-w-0"
              >
                <div
                  // Retrasos salteados para que no salten en orden.
                  style={{ '--delay': `${((index * 5) % 13) * 0.55}s` } as CSSProperties}
                  className={`hop min-w-0 flex-1 ${isMe ? 'bg-gold p-[5px] pb-0' : 'bg-white'} text-black`}
                >
                <span className="relative block aspect-[3/4]">
                  <PhotoFill src={person.thumb || person.photo} name={person.name} />
                  {isMe && (
                    <span className="font-display absolute left-0 top-0 bg-gold px-2 text-base leading-6">
                      Tú
                    </span>
                  )}
                </span>
                <span className="font-display block h-6 truncate px-1 text-center text-sm leading-6">
                  {person.name}
                </span>
                </div>
              </motion.div>
            );
          })}
        </div>
      )}
    </div>
  );
}
