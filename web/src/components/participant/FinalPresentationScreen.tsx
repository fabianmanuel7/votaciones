import { motion } from 'motion/react';
import type { ReactionEmoji } from '../../../../shared/constants';
import type { PublicCurrent } from '../../../../shared/types';
import { CategoryName } from '../ui/CategoryName';
import { CartelHeader, GalaCard, PhotoFill } from '../ui/GalaUI';
import { useReactionPanel } from '../ui/Reactions';

function PendingFinalistRow({ index, total }: { index: number; total: number }) {
  const solo = total === 1;
  const big = total <= 2;

  if (solo) {
    return (
      <div className="flex flex-col border-2 border-dashed border-gold/30 bg-velvet/40">
        <div className="flex aspect-square w-full items-center justify-center text-gold-bright">
          <span className="font-display text-6xl leading-none opacity-70">?</span>
        </div>
        <div className="font-display px-4 py-2 text-center text-lg leading-[1.05] text-sand/75">
          Finalista {index + 1}
        </div>
      </div>
    );
  }

  if (big) {
    return (
      <div className="flex min-h-[220px] flex-1 flex-col items-center justify-center gap-2 border-2 border-dashed border-gold/30 bg-velvet/40 text-gold-bright">
        <span className="font-display text-5xl leading-none opacity-70">?</span>
        <span className="font-display text-base uppercase tracking-wide text-sand/75">
          Finalista {index + 1}
        </span>
      </div>
    );
  }

  return (
    <div className="flex min-h-[92px] flex-1 items-center gap-4 border-2 border-dashed border-gold/25 bg-velvet/40 px-4 text-gold-bright">
      <span className="font-display flex h-12 w-12 shrink-0 items-center justify-center border border-gold/30 text-3xl leading-none opacity-80">
        ?
      </span>
      <span className="font-display text-xl uppercase tracking-wide text-sand/80">
        Finalista {index + 1}
      </span>
    </div>
  );
}

export function FinalPresentationScreen({
  current,
  meId,
  onReact,
}: {
  current?: PublicCurrent;
  meId?: string;
  onReact: (emoji: ReactionEmoji) => void;
}) {
  const { openPanel, panel } = useReactionPanel(onReact);

  if (!current) {
    return (
      <div className="mx-auto w-full max-w-md p-3.5 safe-top">
        <GalaCard highlight className="py-8 text-center">
          <p className="text-sand">Preparando la siguiente categoría…</p>
        </GalaCard>
      </div>
    );
  }

  const revealed = current.finalists;
  const total = Math.max(current.finalistsTotal ?? revealed.length, revealed.length);
  const allRevealed = revealed.length >= total;
  // Con uno o dos finalistas las filas serían tan altas que la foto quedaría en una tira.
  const big = total <= 2;
  const solo = total === 1;

  return (
    <div className="mx-auto flex w-full max-w-lg flex-1 flex-col">
      <CartelHeader
        title={<CategoryName name={current.name} />}
        description={{ name: current.name, description: current.description }}
        tone="yellow"
        left={
          total === 0
            ? 'Esta categoría no tuvo nominados'
            : solo
              ? '¡Tenemos un único finalista!'
              : allRevealed
                ? 'Estos son los finalistas'
                : revealed.length === 0
                  ? 'Van saliendo los finalistas…'
                  : `Revelando finalistas: ${revealed.length} de ${total}`
        }
      />

      <div className={`flex flex-1 flex-col gap-1 py-1 ${solo ? 'justify-center' : ''}`}>
        {Array.from({ length: total }, (_, index) => {
          const finalist = revealed[index];
          if (!finalist) return <PendingFinalistRow key={`pending-${index}`} index={index} total={total} />;
          const isMe = Boolean(meId && finalist.id === meId);
          const cardClass = `flex bg-white text-black ${
            isMe ? 'ring-4 ring-gold ring-inset text-left cursor-pointer active:scale-[0.99]' : ''
          } ${solo ? 'flex-col' : big ? 'min-h-[220px] flex-1 flex-col' : 'min-h-[92px] flex-1'}`;
          const inner = (
            <>
              <span
                data-participant-avatar={finalist.id}
                className={`relative ${solo ? 'aspect-square w-full' : big ? 'min-h-0 w-full flex-1' : 'w-[32%] max-w-[128px] shrink-0'}`}
              >
                <PhotoFill src={finalist.photo || finalist.thumb} name={finalist.name} />
                {isMe && (
                  <>
                    <span className="font-display absolute left-0 top-0 bg-gold px-2 text-base leading-6 text-black">
                      Tú
                    </span>
                    <span
                      aria-hidden="true"
                      className="absolute right-0 top-0 flex h-7 w-7 items-center justify-center bg-black text-base leading-none"
                    >
                      😄
                    </span>
                  </>
                )}
              </span>
              <span
                className={`font-display min-w-0 text-[clamp(24px,8.5vw,34px)] leading-[1.05] break-words ${big ? 'px-4 py-2 text-center' : 'flex-1 self-center py-2 pl-4'}`}
              >
                {finalist.name}
              </span>
            </>
          );
          return (
            <motion.div
              key={finalist.id}
              initial={{ opacity: 0, x: index % 2 ? 80 : -80 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{
                duration: 0.4,
                ease: [0.22, 1, 0.36, 1],
              }}
              className="flex flex-1 flex-col"
            >
              {isMe ? (
                <button
                  type="button"
                  onClick={openPanel}
                  aria-label="Mandar una reacción con tu foto"
                  aria-haspopup="dialog"
                  className={cardClass}
                >
                  {inner}
                </button>
              ) : (
                <div className={cardClass}>{inner}</div>
              )}
            </motion.div>
          );
        })}
      </div>

      <p className="px-3 pt-1 text-center text-sm font-bold text-sand safe-bottom">
        Atento a tu pantalla para votar
      </p>
      {panel}
    </div>
  );
}
