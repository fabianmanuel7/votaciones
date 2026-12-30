import { useEffect } from 'react';
import type { ReactionEvent } from '../../../../shared/types';
import { unlockReactionAudio } from '../../lib/reactionSound';

function pickPosition(id: string): { left: number; top: number } {
  let hash = 0;
  for (let i = 0; i < id.length; i += 1) {
    hash = (hash * 31 + id.charCodeAt(i)) | 0;
  }
  const n = Math.abs(hash);
  return {
    left: 18 + (n % 64),
    top: 28 + ((n >> 5) % 34),
  };
}

/** Reacciones que caen en vivo sobre cualquier pantalla (participantes y admin). */
export function ReactionOverlay({ reactions }: { reactions: ReactionEvent[] }) {
  useEffect(() => {
    const unlock = () => unlockReactionAudio();
    window.addEventListener('pointerdown', unlock, { once: true, passive: true });
    window.addEventListener('keydown', unlock, { once: true });
    return () => {
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
    };
  }, []);

  if (reactions.length === 0) return null;

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-[70] overflow-hidden"
    >
      {reactions.map((reaction) => {
        const pos = pickPosition(reaction.id);
        return (
          <div
            key={reaction.id}
            className="reaction-pop absolute flex flex-col items-center gap-1"
            style={{ left: `${pos.left}%`, top: `${pos.top}%` }}
          >
            <span className="text-[60px] leading-none drop-shadow-[0_4px_0_rgba(0,0,0,0.9)]">
              {reaction.emoji}
            </span>
            <span className="font-display max-w-[140px] truncate border-2 border-black bg-gold px-2 py-0.5 text-[12px] leading-none text-black shadow-[2px_2px_0_#ff2e88]">
              {reaction.participantName}
            </span>
          </div>
        );
      })}
    </div>
  );
}
