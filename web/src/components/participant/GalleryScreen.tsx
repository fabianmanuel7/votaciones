import { motion } from 'motion/react';
import { WINNER_METHOD_LABELS } from '../../../../shared/constants';
import type { GalleryItem } from '../../../../shared/types';
import { Avatar, GalaCard } from '../ui/GalaUI';
import { CrownIcon, SparklesIcon, TrophyIcon } from '../ui/Icons';

export function GalleryScreen({ gallery }: { gallery: GalleryItem[] }) {
  return (
    <div className="mx-auto w-full max-w-2xl space-y-5 pb-8">
      <GalaCard highlight className="text-center py-7 px-5 space-y-3">
        <div className="inline-flex items-center gap-1.5 rounded-full border border-gold-bright/45 bg-gold/14 px-3 py-1 text-xs font-bold uppercase tracking-[0.14em] text-gold-bright">
          <SparklesIcon className="h-3.5 w-3.5" />
          Noche inolvidable
        </div>
        <h1 className="font-display text-3xl sm:text-4xl font-bold text-gold-gradient leading-tight">
          Galería de ganadores
        </h1>
        <p className="text-sm sm:text-[15px] text-sand">
          ¡Gracias por participar en la Premiación en la Finca!
        </p>
      </GalaCard>

      {gallery.length === 0 ? (
        <GalaCard className="py-10 text-center space-y-2">
          <TrophyIcon className="mx-auto h-8 w-8 text-gold/70" />
          <p className="text-sm text-sand">Aún no se han registrado ganadores.</p>
        </GalaCard>
      ) : (
        <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
          {gallery.map((item, idx) => (
            <motion.div
              key={item.categoryId}
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.3, delay: Math.min(idx * 0.04, 0.4) }}
            >
              <GalaCard className="h-full space-y-3.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="space-y-1 min-w-0">
                    <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-gold-bright/90">
                      Premio {idx + 1}
                    </p>
                    <h2 className="font-display text-lg font-bold leading-snug text-ivory">
                      {item.categoryName}
                    </h2>
                  </div>
                  <CrownIcon className="h-5 w-5 shrink-0 text-gold-bright" />
                </div>

                <div className="flex flex-wrap items-center gap-3">
                  {item.winners.map((winner) => (
                    <div key={winner.id} className="flex items-center gap-3 min-w-0">
                      <Avatar
                        src={winner.photo || winner.thumb}
                        name={winner.name}
                        size="lg"
                        ring
                      />
                      <span className="font-display text-lg font-bold text-gold-gradient break-words">
                        {winner.name}
                      </span>
                    </div>
                  ))}
                </div>

                <div className="pt-1">
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-gold/25 bg-obsidian/70 px-2.5 py-1 text-[11px] font-semibold text-sand">
                    <TrophyIcon className="h-3 w-3 text-gold-bright" />
                    {WINNER_METHOD_LABELS[item.method]}
                  </span>
                </div>
              </GalaCard>
            </motion.div>
          ))}
        </div>
      )}
    </div>
  );
}
