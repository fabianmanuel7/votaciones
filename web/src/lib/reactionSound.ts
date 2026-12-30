import type { ReactionEmoji } from '../../../shared/constants';
import { assetUrl, keepInMemory } from './precarga';

export const REACTION_SOUND_FILES: Record<ReactionEmoji, string> = {
  '😂': '/sounds/laugh.mp3',
  '❤️': '/sounds/heart.mp3',
  '🔥': '/sounds/fire.mp3',
  '👏': '/sounds/applause.mp3',
  '😮': '/sounds/gasp.mp3',
  '🎉': '/sounds/party.mp3',
};

export const DRUMROLL_SOUND_URL = '/sounds/drumroll.mp3';
export const TADA_SOUND_URL = '/sounds/tada.mp3';

const audioCache = new Map<string, HTMLAudioElement>();
let unlocked = false;

function getTemplate(url: string): HTMLAudioElement | null {
  if (typeof window === 'undefined' || typeof Audio === 'undefined') return null;
  let el = audioCache.get(url);
  if (!el) {
    el = new Audio(assetUrl(url));
    el.preload = 'auto';
    audioCache.set(url, el);
  }
  return el;
}

/** Los navegadores piden un gesto del usuario para habilitar el sonido. */
export function unlockReactionAudio(): void {
  if (unlocked || typeof window === 'undefined') return;
  unlocked = true;
  // Precarga los efectos de reacción en memoria para sonar al instante y sin red.
  void keepInMemory(Object.values(REACTION_SOUND_FILES));
  for (const url of Object.values(REACTION_SOUND_FILES)) {
    const el = getTemplate(url);
    if (el) {
      el.load();
    }
  }
}

/** Reproduce un sonido corto gratuito desde /sounds/. */
export function playReactionSound(emoji: ReactionEmoji): void {
  const url = REACTION_SOUND_FILES[emoji];
  if (!url) return;
  const template = getTemplate(url);
  if (!template) return;
  try {
    const instance = template.cloneNode(true) as HTMLAudioElement;
    instance.volume = 0.85;
    void instance.play().catch(() => {
      // Autoplay bloqueado hasta el primer toque.
    });
  } catch {
    // Ignorar errores de audio en navegadores sin soporte.
  }
}
