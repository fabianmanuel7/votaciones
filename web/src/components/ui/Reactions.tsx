import { useState } from 'react';
import { createPortal } from 'react-dom';
import { motion } from 'motion/react';
import {
  REACTION_EMOJIS,
  REACTION_LABELS,
  type ReactionEmoji,
} from '../../../../shared/constants';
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
