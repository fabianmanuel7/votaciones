export interface ProcessedPhoto {
  photoBlob: Blob;
  thumbBlob: Blob;
  previewUrl: string;
}

interface DecodedImage {
  source: CanvasImageSource;
  width: number;
  height: number;
  cleanup: () => void;
}

/** Foto sin recortar: grande para poder acercar sin perder detalle. */
const SOURCE_MAX_SIDE = 2160;
const PHOTO_MAX_SIDE = 1080;
const THUMB_MAX_SIDE = 256;
const JPEG_QUALITY = 0.85;

function decodeWithImageElement(file: Blob): Promise<DecodedImage> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      if (!img.naturalWidth || !img.naturalHeight) {
        URL.revokeObjectURL(url);
        reject(new Error('La imagen no tiene dimensiones válidas.'));
        return;
      }
      resolve({
        source: img,
        width: img.naturalWidth,
        height: img.naturalHeight,
        cleanup: () => URL.revokeObjectURL(url),
      });
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('No se pudo leer la imagen.'));
    };
    img.src = url;
  });
}

async function decodeImage(file: Blob): Promise<DecodedImage> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file, {
        imageOrientation: 'from-image',
      });
      if (bitmap.width > 0 && bitmap.height > 0) {
        return {
          source: bitmap,
          width: bitmap.width,
          height: bitmap.height,
          cleanup: () => bitmap.close(),
        };
      }
      bitmap.close();
    } catch {
      // Fall back to HTMLImageElement
    }
  }
  return decodeWithImageElement(file);
}

/** Recorte cuadrado en píxeles de la foto. */
export interface CropRect {
  x: number;
  y: number;
  size: number;
}

function renderResizedJpeg(
  decoded: DecodedImage,
  maxSide: number,
  quality: number,
  crop?: CropRect,
): Promise<Blob> {
  const sourceW = crop ? crop.size : decoded.width;
  const sourceH = crop ? crop.size : decoded.height;
  const longest = Math.max(sourceW, sourceH);
  const scale = longest > maxSide ? maxSide / longest : 1;
  const targetW = Math.max(1, Math.round(sourceW * scale));
  const targetH = Math.max(1, Math.round(sourceH * scale));

  const canvas = document.createElement('canvas');
  canvas.width = targetW;
  canvas.height = targetH;

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return Promise.reject(new Error('No se pudo preparar la imagen en este dispositivo.'));
  }

  ctx.fillStyle = '#0b0810';
  ctx.fillRect(0, 0, targetW, targetH);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(
    decoded.source,
    crop?.x ?? 0,
    crop?.y ?? 0,
    sourceW,
    sourceH,
    0,
    0,
    targetW,
    targetH,
  );

  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          reject(new Error('No se pudo comprimir la foto en formato JPEG.'));
          return;
        }
        resolve(blob);
      },
      'image/jpeg',
      quality,
    );
  });
}

/**
 * Decodifica una foto respetando la orientación EXIF y la deja lista para
 * recortar (lado máximo 2160 px).
 */
export async function preparePhotoSource(file: File): Promise<Blob> {
  const lowerName = file.name.toLowerCase();
  const isHeic =
    file.type === 'image/heic' ||
    file.type === 'image/heif' ||
    lowerName.endsWith('.heic') ||
    lowerName.endsWith('.heif');

  let decoded: DecodedImage;
  try {
    decoded = await decodeImage(file);
  } catch {
    if (isHeic) {
      throw new Error(
        'Este navegador no puede leer fotos HEIC directamente. Toma la foto desde la cámara aquí o elige una en JPG o PNG.',
      );
    }
    throw new Error(
      'No pudimos abrir esta imagen. Intenta tomar otra foto con la cámara o elegir un archivo JPG o PNG.',
    );
  }

  try {
    return await renderResizedJpeg(decoded, SOURCE_MAX_SIDE, 0.92);
  } finally {
    decoded.cleanup();
  }
}

/**
 * Recorta y genera los dos JPEG que se suben:
 * - photo: lado máximo 1080 px
 * - thumb: lado máximo 256 px
 */
export async function cropParticipantPhoto(source: Blob, crop: CropRect): Promise<ProcessedPhoto> {
  const decoded = await decodeImage(source);
  try {
    const [photoBlob, thumbBlob] = await Promise.all([
      renderResizedJpeg(decoded, PHOTO_MAX_SIDE, JPEG_QUALITY, crop),
      renderResizedJpeg(decoded, THUMB_MAX_SIDE, JPEG_QUALITY, crop),
    ]);
    const previewUrl = URL.createObjectURL(photoBlob);
    return { photoBlob, thumbBlob, previewUrl };
  } finally {
    decoded.cleanup();
  }
}
