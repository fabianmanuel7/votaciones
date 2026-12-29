import type { GalleryItem } from '../../../shared/types';

const WIDTH = 1080;
const HEADER = 230;
const ROW = 236;
const GAP = 8;
const TONES = [
  { bg: '#ffe600', fg: '#000000' },
  { bg: '#00c2ff', fg: '#000000' },
  { bg: '#ff2e88', fg: '#ffffff' },
];

function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

/** Escribe un texto reduciendo la letra hasta que quepa en el ancho. */
function fitText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  maxWidth: number,
  size: number,
) {
  let px = size;
  do {
    ctx.font = `${px}px Anton, Impact, sans-serif`;
    px -= 2;
  } while (ctx.measureText(text).width > maxWidth && px > 18);
  ctx.fillText(text, x, y, maxWidth);
}

/** Cartel con todos los ganadores, para guardar de recuerdo. */
export async function drawWinnersPoster(gallery: GalleryItem[]): Promise<string> {
  await document.fonts.load('40px Anton').catch(() => undefined);

  const canvas = document.createElement('canvas');
  canvas.width = WIDTH;
  canvas.height = HEADER + gallery.length * ROW;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('No se pudo crear la imagen.');

  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'center';
  fitText(ctx, 'PREMIACIÓN EN LA FINCA', WIDTH / 2, HEADER / 2, WIDTH - 60, 120);
  ctx.textAlign = 'left';

  for (const [index, item] of gallery.entries()) {
    const top = HEADER + index * ROW;
    const tone = TONES[index % TONES.length];
    const height = ROW - GAP;
    ctx.fillStyle = tone.bg;
    ctx.fillRect(0, top, WIDTH, height);

    // Con ganadores compartidos las fotos se reparten la misma franja.
    const photoWidth = height / Math.max(1, item.winners.length);
    const photos = await Promise.all(item.winners.map((w) => loadImage(w.photo || w.thumb)));
    photos.forEach((img, i) => {
      if (!img) return;
      const side = Math.min(img.naturalWidth, img.naturalHeight);
      const sourceW = side / photos.length;
      ctx.drawImage(
        img,
        (img.naturalWidth - sourceW) / 2,
        (img.naturalHeight - side) / 2,
        sourceW,
        side,
        i * photoWidth,
        top,
        photoWidth,
        height,
      );
    });

    const left = height + 32;
    const maxWidth = WIDTH - left - 24;
    ctx.fillStyle = tone.fg;
    fitText(ctx, item.categoryName.toUpperCase(), left, top + 62, maxWidth, 46);
    fitText(
      ctx,
      item.winners.map((w) => w.name.toUpperCase()).join(' y '),
      left,
      top + 152,
      maxWidth,
      88,
    );
  }

  return canvas.toDataURL('image/jpeg', 0.9);
}
