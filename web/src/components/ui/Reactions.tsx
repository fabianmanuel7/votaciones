import { useState } from 'react';
import { createPortal } from 'react-dom';
import { motion } from 'motion/react';
import {
  REACTION_EMOJIS,
  REACTION_LABELS,
  type ReactionEmoji,
} from '../../../../shared/constants';
import { PhotoFill } from './GalaUI';
import { CloseIcon } from './Icons';

interface ReactionPanelProps {
  onPick: (emoji: ReactionEmoji) => void;
  onClose: () => void;
}

function ReactionPanel({ onPick, onClose }: ReactionPanelProps) {
  return createPortal(
    <div
      className="fixed inset-0 z-[60] flex items-end justify-center bg-black/55 px-3 pb-[max(1rem,env(safe-area-inset-bottom))]"
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <motion.div
        role="dialog"
        aria-modal="true"
        aria-label="Mandar una reacción"
        initial={{ opacity: 0, y: 26, scale: 0.96 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ type: 'spring', stiffness: 320, damping: 24 }}
        className="w-full max-w-xs border-2 border-gold bg-obsidian p-3 shadow-[8px_8px_0_#00c2ff]"
      >
        <div className="flex items-center justify-between gap-2 pb-2">
          <p className="font-display text-xl leading-none text-gold-bright">
            Manda una reacción
          </p>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar reacciones"
            className="flex h-10 w-10 shrink-0 items-center justify-center border border-white/20 text-ivory hover:border-gold/60"
          >
            <CloseIcon className="h-5 w-5" />
          </button>
        </div>
        <div className="grid grid-cols-3 gap-2">
          {REACTION_EMOJIS.map((emoji) => (
            <button
              key={emoji}
              type="button"
              onClick={() => onPick(emoji)}
              aria-label={`Enviar ${REACTION_LABELS[emoji]}`}
              className="flex min-h-[68px] flex-col items-center justify-center gap-0.5 border-2 border-white/15 bg-velvet text-3xl transition-transform active:scale-90 hover:border-gold"
            >
              <span aria-hidden="true">{emoji}</span>
              <span className="font-display text-[10px] uppercase leading-none text-sand">
                {REACTION_LABELS[emoji]}
              </span>
            </button>
          ))}
        </div>
        <p className="pt-2 text-center text-[11px] leading-snug text-sand">
          Se verá un segundo en todas las pantallas y sonará.
        </p>
      </motion.div>
    </div>,
    document.body,
  );
}

/** Estado compartido del panel de reacciones de la propia foto. */
export function useReactionPanel(onReact: (emoji: ReactionEmoji) => void) {
  const [open, setOpen] = useState(false);
  return {
    open,
    openPanel: () => setOpen(true),
    closePanel: () => setOpen(false),
    panel: open ? (
      <ReactionPanel
        onClose={() => setOpen(false)}
        onPick={(emoji) => {
          setOpen(false);
          onReact(emoji);
        }}
      />
    ) : null,
  };
}

/** Botón con la propia foto para lanzar una reacción desde pantallas de espera. */
export function ReactionSelfButton({
  me,
  onReact,
  className = '',
}: {
  me: { id: string; name: string; photo: string; thumb: string };
  onReact: (emoji: ReactionEmoji) => void;
  className?: string;
}) {
  const { openPanel, panel } = useReactionPanel(onReact);
  return (
    <>
      <button
        type="button"
        onClick={openPanel}
        aria-label="Mandar una reacción con tu foto"
        aria-haspopup="dialog"
        className={`flex min-h-[56px] w-full items-center gap-3 border-2 border-gold/40 bg-obsidian/70 px-2.5 py-2 text-left hover:border-gold active:scale-[0.99] ${className}`}
      >
        <span className="relative block h-12 w-12 shrink-0 border-2 border-gold bg-gold p-[2px]">
          <PhotoFill src={me.thumb || me.photo} name={me.name} />
          <span className="font-display absolute left-0 top-0 bg-gold px-1 text-[10px] leading-4 text-black">
            Tú
          </span>
        </span>
        <span className="min-w-0 flex-1">
          <span className="font-display block text-base leading-tight text-ivory">
            Mandar una reacción
          </span>
          <span className="block text-xs leading-tight text-sand">
            Toca tu foto y elige un emoji
          </span>
        </span>
        <span className="text-2xl" aria-hidden="true">
          😄
        </span>
      </button>
      {panel}
    </>
  );
}
