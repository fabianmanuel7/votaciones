import type { ReactionEmoji } from '../../../shared/constants';

let audioCtx: AudioContext | null = null;

function getContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (audioCtx) return audioCtx;
  const Ctor =
    window.AudioContext ??
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  try {
    audioCtx = new Ctor();
  } catch {
    return null;
  }
  return audioCtx;
}

/** Los navegadores piden un gesto del usuario para habilitar el sonido. */
export function unlockReactionAudio(): void {
  const ctx = getContext();
  if (!ctx) return;
  if (ctx.state === 'suspended') {
    void ctx.resume().catch(() => {});
  }
}

function tone(
  ctx: AudioContext,
  frequency: number,
  startAt: number,
  duration: number,
  type: OscillatorType,
  volume: number,
): void {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(frequency, startAt);
  gain.gain.setValueAtTime(0.0001, startAt);
  gain.gain.exponentialRampToValueAtTime(volume, startAt + 0.012);
  gain.gain.exponentialRampToValueAtTime(0.0001, startAt + duration);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(startAt);
  osc.stop(startAt + duration + 0.02);
}

function slide(
  ctx: AudioContext,
  from: number,
  to: number,
  startAt: number,
  duration: number,
  type: OscillatorType,
  volume: number,
): void {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(from, startAt);
  osc.frequency.exponentialRampToValueAtTime(to, startAt + duration);
  gain.gain.setValueAtTime(0.0001, startAt);
  gain.gain.exponentialRampToValueAtTime(volume, startAt + 0.015);
  gain.gain.exponentialRampToValueAtTime(0.0001, startAt + duration);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(startAt);
  osc.stop(startAt + duration + 0.02);
}

/** Sonido corto y distinto por emoji, sintetizado localmente (sin archivos). */
export function playReactionSound(emoji: ReactionEmoji): void {
  const ctx = getContext();
  if (!ctx) return;
  if (ctx.state === 'suspended') {
    void ctx.resume().catch(() => {});
  }
  const now = ctx.currentTime + 0.015;
  switch (emoji) {
    case '😂':
      tone(ctx, 700, now, 0.09, 'triangle', 0.07);
      tone(ctx, 900, now + 0.07, 0.09, 'triangle', 0.06);
      tone(ctx, 620, now + 0.14, 0.12, 'triangle', 0.055);
      break;
    case '❤️':
      tone(ctx, 523.25, now, 0.16, 'sine', 0.075);
      tone(ctx, 783.99, now + 0.12, 0.24, 'sine', 0.065);
      break;
    case '🔥':
      slide(ctx, 190, 470, now, 0.24, 'sawtooth', 0.045);
      slide(ctx, 380, 760, now + 0.08, 0.2, 'triangle', 0.04);
      break;
    case '👏':
      tone(ctx, 950, now, 0.05, 'square', 0.045);
      tone(ctx, 1150, now + 0.075, 0.05, 'square', 0.045);
      tone(ctx, 980, now + 0.15, 0.06, 'square', 0.04);
      break;
    case '😮':
      slide(ctx, 420, 760, now, 0.18, 'triangle', 0.065);
      tone(ctx, 940, now + 0.15, 0.11, 'sine', 0.05);
      break;
    case '🎉':
      tone(ctx, 523.25, now, 0.11, 'triangle', 0.055);
      tone(ctx, 659.25, now + 0.07, 0.11, 'triangle', 0.055);
      tone(ctx, 783.99, now + 0.14, 0.11, 'triangle', 0.055);
      tone(ctx, 1046.5, now + 0.21, 0.2, 'triangle', 0.06);
      break;
  }
}
