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

const PHOTO_MAX_SIDE = 1080;
const THUMB_MAX_SIDE = 256;
const JPEG_QUALITY = 0.85;

function decodeWithImageElement(file: File): Promise<DecodedImage> {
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

async function decodeImage(file: File): Promise<DecodedImage> {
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

function renderResizedJpeg(
  decoded: DecodedImage,
  maxSide: number,
  quality: number,
): Promise<Blob> {
  const longest = Math.max(decoded.width, decoded.height);
  const scale = longest > maxSide ? maxSide / longest : 1;
  const targetW = Math.max(1, Math.round(decoded.width * scale));
  const targetH = Math.max(1, Math.round(decoded.height * scale));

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
  ctx.drawImage(decoded.source, 0, 0, targetW, targetH);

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
 * Decodifica una foto respetando orientación EXIF y genera dos JPEGs:
 * - photo: lado máximo 1080 px, calidad 0.85
 * - thumb: lado máximo 256 px, calidad 0.85
 */
export async function processParticipantPhoto(file: File): Promise<ProcessedPhoto> {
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
    const [photoBlob, thumbBlob] = await Promise.all([
      renderResizedJpeg(decoded, PHOTO_MAX_SIDE, JPEG_QUALITY),
      renderResizedJpeg(decoded, THUMB_MAX_SIDE, JPEG_QUALITY),
    ]);
    const previewUrl = URL.createObjectURL(photoBlob);
    return { photoBlob, thumbBlob, previewUrl };
  } finally {
    decoded.cleanup();
  }
}
