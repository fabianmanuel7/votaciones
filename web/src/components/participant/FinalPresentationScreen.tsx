import { motion } from 'motion/react';
import type { PublicCurrent } from '../../../../shared/types';
import { Avatar, GalaCard } from '../ui/GalaUI';
import { SparklesIcon, TrophyIcon } from '../ui/Icons';

export function FinalPresentationScreen({ current }: { current?: PublicCurrent }) {
  if (!current) {
    return (
      <div className="mx-auto w-full max-w-md">
        <GalaCard highlight className="py-8 text-center">
          <p className="text-sand">Preparando la siguiente categoría…</p>
        </GalaCard>
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-lg space-y-5">
      <motion.div
        initial={{ opacity: 0, y: 14, scale: 0.98 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
      >
        <GalaCard highlight className="text-center py-7 px-5 space-y-3">
          <div className="inline-flex items-center gap-1.5 rounded-full border border-gold/40 bg-gold/12 px-3 py-1 text-xs font-bold uppercase tracking-[0.14em] text-gold-bright">
            <TrophyIcon className="h-3.5 w-3.5" />
            Categoría
          </div>
          <h1 className="font-display text-3xl sm:text-[34px] font-bold leading-tight text-gold-gradient">
            {current.name}
          </h1>
          <p className="text-sm sm:text-[15px] text-sand">
            {current.finalists.length === 1
              ? '¡Tenemos un único finalista en esta categoría!'
              : current.finalists.length === 0
                ? 'Esta categoría no tuvo nominados.'
                : 'Estos son los finalistas. Prepárate para votar en un momento.'}
          </p>
        </GalaCard>
      </motion.div>

      {current.finalists.length > 0 && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {current.finalists.map((finalist, index) => (
            <motion.div
              key={finalist.id}
              initial={{ opacity: 0, y: 22, scale: 0.9 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              transition={{
                duration: 0.4,
                delay: Math.min(index * 0.22, 1.4),
                ease: [0.22, 1, 0.36, 1],
              }}
              className="surface-card flex flex-col items-center gap-2.5 rounded-3xl p-4 text-center"
            >
              <Avatar
                src={finalist.photo || finalist.thumb}
                name={finalist.name}
                size="lg"
                ring={current.finalists.length === 1}
              />
              <span className="w-full break-words font-display text-sm sm:text-[15px] font-bold leading-snug text-ivory">
                {finalist.name}
              </span>
            </motion.div>
          ))}
        </div>
      )}

      <div className="flex items-center justify-center gap-2 pt-1 text-sm text-sand/85">
        <SparklesIcon className="h-4 w-4 text-gold-bright" />
        <span>Atento a tu pantalla para votar</span>
      </div>
    </div>
  );
}
