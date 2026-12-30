import { motion } from 'motion/react';
import type { PublicCurrent } from '../../../../shared/types';
import { CategoryName } from '../ui/CategoryName';
import { CartelHeader, GalaCard, PhotoFill } from '../ui/GalaUI';

export function FinalPresentationScreen({ current }: { current?: PublicCurrent }) {
  if (!current) {
    return (
      <div className="mx-auto w-full max-w-md p-3.5 safe-top">
        <GalaCard highlight className="py-8 text-center">
          <p className="text-sand">Preparando la siguiente categoría…</p>
        </GalaCard>
      </div>
    );
  }

  const count = current.finalists.length;
  // Con uno o dos finalistas las filas serían tan altas que la foto quedaría en una tira.
  const big = count <= 2;
  const solo = count === 1;

  return (
    <div className="mx-auto flex w-full max-w-lg flex-1 flex-col">
      <CartelHeader
        title={<CategoryName name={current.name} />}
        description={{ name: current.name, description: current.description }}
        tone="yellow"
        left={
          count === 1
            ? '¡Tenemos un único finalista!'
            : count === 0
              ? 'Esta categoría no tuvo nominados'
              : 'Estos son los finalistas'
        }
      />

      <div className={`flex flex-1 flex-col gap-1 py-1 ${solo ? 'justify-center' : ''}`}>
        {current.finalists.map((finalist, index) => (
          <motion.div
            key={finalist.id}
            initial={{ opacity: 0, x: index % 2 ? 80 : -80 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{
              duration: 0.4,
              delay: Math.min(index * 0.22, 1.4),
              ease: [0.22, 1, 0.36, 1],
            }}
            className={`flex bg-white text-black ${solo ? 'flex-col' : big ? 'min-h-[220px] flex-1 flex-col' : 'min-h-[92px] flex-1'}`}
          >
            <span
              className={`relative ${solo ? 'aspect-square w-full' : big ? 'min-h-0 w-full flex-1' : 'w-[32%] max-w-[128px] shrink-0'}`}
            >
              <PhotoFill src={finalist.photo || finalist.thumb} name={finalist.name} />
            </span>
            <span
              className={`font-display min-w-0 text-[clamp(24px,8.5vw,34px)] leading-[1.05] break-words ${big ? 'px-4 py-2 text-center' : 'flex-1 self-center py-2 pl-4'}`}
            >
              {finalist.name}
            </span>
          </motion.div>
        ))}
      </div>

      <p className="px-3 pt-1 text-center text-sm font-bold text-sand safe-bottom">
        Atento a tu pantalla para votar
      </p>
    </div>
  );
}
