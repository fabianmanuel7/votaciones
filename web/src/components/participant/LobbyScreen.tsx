import { motion } from 'motion/react';
import type { PublicParticipant } from '../../../../shared/types';
import { Avatar, GalaCard } from '../ui/GalaUI';
import { SparklesIcon, UsersIcon } from '../ui/Icons';

export function LobbyScreen({
  participants,
  meId,
}: {
  participants: PublicParticipant[];
  meId: string;
}) {
  return (
    <div className="mx-auto w-full max-w-lg space-y-5">
      <GalaCard highlight className="text-center py-6 space-y-3">
        <div className="inline-flex items-center gap-2 rounded-full border border-gold/40 bg-gold/12 px-3.5 py-1.5 text-xs font-bold uppercase tracking-[0.12em] text-gold-bright">
          <SparklesIcon className="h-3.5 w-3.5" />
          Sala de espera
        </div>

        <h1 className="font-display text-2xl sm:text-3xl font-bold text-gold-gradient leading-tight">
          La premiación está por comenzar
        </h1>

        <p className="text-sm sm:text-[15px] text-sand">
          Ponte cómodo. En cuanto lleguen todos, abriremos la encuesta.
        </p>

        <div className="pt-2 flex items-center justify-center gap-2 text-gold-bright">
          <UsersIcon className="h-5 w-5" />
          <span className="font-display text-3xl font-bold tabular-nums leading-none">
            {participants.length}
          </span>
          <span className="text-sm font-medium text-sand">
            {participants.length === 1 ? 'invitado listo' : 'invitados listos'}
          </span>
        </div>
      </GalaCard>

      <GalaCard className="space-y-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-display text-base font-bold text-gold-bright">
            Quienes ya llegaron
          </h2>
          <span className="text-xs font-semibold text-sand/80">En vivo</span>
        </div>

        {participants.length === 0 ? (
          <p className="py-6 text-center text-sm text-sand">
            Esperando a los primeros invitados…
          </p>
        ) : (
          <div className="grid grid-cols-3 gap-3 sm:grid-cols-4">
            {participants.map((person, index) => {
              const isMe = person.id === meId;
              return (
                <motion.div
                  key={person.id}
                  initial={{ opacity: 0, scale: 0.72, y: 10 }}
                  animate={{ opacity: 1, scale: 1, y: 0 }}
                  transition={{
                    type: 'spring',
                    stiffness: 340,
                    damping: 22,
                    delay: Math.min(index * 0.03, 0.35),
                  }}
                  className={`flex flex-col items-center gap-1.5 rounded-2xl p-2 text-center ${
                    isMe ? 'border border-gold/45 bg-gold/10' : ''
                  }`}
                >
                  <Avatar
                    src={person.thumb || person.photo}
                    name={person.name}
                    size="md"
                    ring={isMe}
                  />
                  <span className="w-full truncate text-xs font-semibold text-ivory">
                    {person.name}
                  </span>
                  {isMe && (
                    <span className="text-[10px] font-bold uppercase tracking-[0.1em] text-gold-bright">
                      Tú
                    </span>
                  )}
                </motion.div>
              );
            })}
          </div>
        )}
      </GalaCard>
    </div>
  );
}
