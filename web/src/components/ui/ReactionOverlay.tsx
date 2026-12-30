import { useEffect, useRef } from 'react';
import type { ReactionEvent } from '../../../../shared/types';
import { unlockReactionAudio } from '../../lib/reactionSound';

interface Point {
  x: number;
  y: number;
}

function escapeAttr(value: string): string {
  if (typeof CSS !== 'undefined' && typeof CSS.escape === 'function') {
    return CSS.escape(value);
  }
  return value.replace(/["\\]/g, '\\$&');
}

function findAvatarOrigin(participantId: string): Point | null {
  if (typeof document === 'undefined') return null;
  const nodes = document.querySelectorAll<HTMLElement>(
    `[data-participant-avatar="${escapeAttr(participantId)}"]`,
  );
  let fallbackRect: DOMRect | null = null;
  for (const el of nodes) {
    const rect = el.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) continue;
    const inView =
      rect.bottom > 0 &&
      rect.top < window.innerHeight &&
      rect.right > 0 &&
      rect.left < window.innerWidth;
    if (inView) {
      return {
        x: Math.round(Math.min(window.innerWidth - 40, Math.max(40, rect.left + rect.width / 2))),
        y: Math.round(Math.min(window.innerHeight - 40, Math.max(40, rect.top + rect.height / 2))),
      };
    }
    if (!fallbackRect) fallbackRect = rect;
  }
  if (fallbackRect) {
    return {
      x: Math.round(Math.min(window.innerWidth - 44, Math.max(44, fallbackRect.left + fallbackRect.width / 2))),
      y: fallbackRect.top < 0 ? 72 : window.innerHeight - 72,
    };
  }
  return null;
}

function fallbackPosition(id: string): Point {
  let hash = 0;
  for (let i = 0; i < id.length; i += 1) {
    hash = (hash * 31 + id.charCodeAt(i)) | 0;
  }
  const n = Math.abs(hash);
  const w = typeof window === 'undefined' ? 390 : window.innerWidth;
  const h = typeof window === 'undefined' ? 760 : window.innerHeight;
  return {
    x: Math.round(w * (0.22 + ((n % 56) / 100))),
    y: Math.round(h * (0.58 + (((n >> 5) % 24) / 100))),
  };
}

/** Reacciones que brotan desde la foto de quien las mandó (o desde abajo si no está visible). */
export function ReactionOverlay({ reactions }: { reactions: ReactionEvent[] }) {
  const originsRef = useRef<Map<string, Point>>(new Map());

  useEffect(() => {
    const unlock = () => unlockReactionAudio();
    window.addEventListener('pointerdown', unlock, { once: true, passive: true });
    window.addEventListener('keydown', unlock, { once: true });
    return () => {
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
    };
  }, []);

  useEffect(() => {
    const activeIds = new Set(reactions.map((r) => r.id));
    for (const id of originsRef.current.keys()) {
      if (!activeIds.has(id)) originsRef.current.delete(id);
    }
  }, [reactions]);

  if (reactions.length === 0) return null;

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-[70] overflow-hidden"
    >
      {reactions.map((reaction) => {
        let origin = originsRef.current.get(reaction.id);
        if (!origin) {
          origin = findAvatarOrigin(reaction.participantId) ?? fallbackPosition(reaction.id);
          originsRef.current.set(reaction.id, origin);
        }
        return (
          <div
            key={reaction.id}
            className="reaction-pop absolute flex flex-col items-center gap-1"
            style={{ left: `${origin.x}px`, top: `${origin.y}px` }}
          >
            <span className="text-[54px] leading-none drop-shadow-[0_4px_0_rgba(0,0,0,0.9)]">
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
