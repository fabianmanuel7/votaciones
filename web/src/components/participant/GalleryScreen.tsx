import { useState } from 'react';
import { motion } from 'motion/react';
import { WINNER_METHOD_LABELS } from '../../../../shared/constants';
import type { GalleryItem } from '../../../../shared/types';
import { drawWinnersPoster } from '../../lib/poster';
import { CategoryName, type CategoryAppearance } from '../ui/CategoryName';
import { CartelHeader, CategoryDescriptionButton, PhotoFill } from '../ui/GalaUI';

const TONES: Array<{ card: string; appearance: CategoryAppearance }> = [
  { card: 'bg-gold text-black', appearance: 'yellow' },
  { card: 'bg-cyan text-black', appearance: 'cyan' },
  { card: 'bg-pink text-white', appearance: 'pink' },
];

export function GalleryScreen({ gallery }: { gallery: GalleryItem[] }) {
  const [poster, setPoster] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  const makePoster = async () => {
    setBusy(true);
    setFailed(false);
    try {
      setPoster(await drawWinnersPoster(gallery));
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto w-full max-w-2xl flex-1 pb-4 safe-bottom">
      <CartelHeader
        title="Galería de ganadores"
        tone="pink"
        left="¡Gracias por participar en la Premiación en la Finca!"
      />

      {gallery.length > 0 && (
        <div className="space-y-2 px-1 pt-1">
          {poster ? (
            <>
              <p className="text-center text-sm font-bold text-sand">
                Mantén presionada la imagen para guardarla.
              </p>
              <img src={poster} alt="Cartel de ganadores" className="w-full" />
              <a
                href={poster}
                download="premiacion-en-la-finca.jpg"
                className="font-display flex min-h-[52px] items-center justify-center bg-white text-xl text-black"
              >
                Descargar imagen
              </a>
            </>
          ) : (
            <button
              type="button"
              disabled={busy}
              onClick={() => void makePoster()}
              className="font-display min-h-[56px] w-full bg-white text-xl text-black"
            >
              {busy ? 'Creando imagen…' : 'Crear imagen de recuerdo'}
            </button>
          )}
          {failed && (
            <p className="text-center text-sm font-bold text-ruby-soft">
              No se pudo crear la imagen. Inténtalo de nuevo.
            </p>
          )}
        </div>
      )}

      {gallery.length === 0 ? (
        <p className="py-10 text-center text-base text-sand">Aún no se han registrado ganadores.</p>
      ) : (
        <div className="grid grid-cols-1 gap-1 pt-1 sm:grid-cols-2">
          {gallery.map((item, idx) => {
            const tone = TONES[idx % TONES.length];
            return (
            <motion.div
              key={item.categoryId}
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.3, delay: Math.min(idx * 0.04, 0.4) }}
              className={tone.card}
            >
              <div className="flex items-start justify-between gap-2 px-3 py-2">
                <h2 className="font-display min-w-0 flex-1 text-2xl leading-[1.1]">
                  <CategoryName
                    name={item.categoryName}
                    appearance={tone.appearance}
                    delay={-((idx % 6) * 0.42)}
                  />
                </h2>
                <CategoryDescriptionButton
                  name={item.categoryName}
                  description={item.categoryDescription}
                  compact
                  className="shrink-0"
                />
              </div>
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
            );
          })}
        </div>
      )}
    </div>
  );
}
