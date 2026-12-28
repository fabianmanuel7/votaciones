import { motion } from 'motion/react';
import { WINNER_METHOD_LABELS } from '../../../../shared/constants';
import type { GalleryItem } from '../../../../shared/types';
import { CartelHeader, PhotoFill } from '../ui/GalaUI';

const TONES = ['bg-gold text-black', 'bg-cyan text-black', 'bg-pink text-white'];

export function GalleryScreen({ gallery }: { gallery: GalleryItem[] }) {
  return (
    <div className="mx-auto w-full max-w-2xl flex-1 pb-4 safe-bottom">
      <CartelHeader
        title="Galería de ganadores"
        tone="pink"
        left="¡Gracias por participar en la Premiación en la Finca!"
      />

      {gallery.length === 0 ? (
        <p className="py-10 text-center text-base text-sand">Aún no se han registrado ganadores.</p>
      ) : (
        <div className="grid grid-cols-1 gap-1 pt-1 sm:grid-cols-2">
          {gallery.map((item, idx) => (
            <motion.div
              key={item.categoryId}
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.3, delay: Math.min(idx * 0.04, 0.4) }}
              className={TONES[idx % TONES.length]}
            >
              <h2 className="font-display px-3 py-2 text-2xl leading-[1.1]">{item.categoryName}</h2>
              <div className="flex flex-col gap-1">
                {item.winners.map((winner) => (
                  <div key={winner.id} className="flex min-h-[120px] bg-white text-black">
                    <span className="relative w-[32%] max-w-[128px] shrink-0">
                      <PhotoFill src={winner.photo || winner.thumb} name={winner.name} />
                    </span>
                    <span className="font-display min-w-0 flex-1 self-center py-2 pl-4 text-[clamp(24px,8.5vw,34px)] leading-[1.05] break-words">
                      {winner.name}
                    </span>
                  </div>
                ))}
              </div>
              <p className="px-3 py-1.5 text-xs font-extrabold">
                {WINNER_METHOD_LABELS[item.method]}
              </p>
            </motion.div>
          ))}
        </div>
      )}
    </div>
  );
}
