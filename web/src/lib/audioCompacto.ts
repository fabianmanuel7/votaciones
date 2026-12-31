/**
 * Recorta el audio en el celular antes de subirlo. El servidor solo guarda los
 * primeros segundos; mandar el video completo por una red con poca subida
 * tarda minutos o no llega.
 */

/** Por debajo de esto no vale la pena tocar el archivo (≈7 s de subida a 70 kbps). */
const SMALL_ENOUGH = 60_000;
/** Si no se puede recortar, un archivo más grande que esto ya no llega a tiempo. */
const MAX_UNTRIMMED = 900_000;
const SAMPLE_RATE = 44100;
const KBPS = 64;

export interface UploadAudio {
  blob: Blob;
  filename: string;
}

function decode(data: ArrayBuffer): Promise<AudioBuffer> {
  const Offline =
    window.OfflineAudioContext ??
    (window as unknown as { webkitOfflineAudioContext: typeof OfflineAudioContext })
      .webkitOfflineAudioContext;
  const context = new Offline(1, 1, SAMPLE_RATE);
  return new Promise((resolve, reject) => {
    // Safari antiguo usa los callbacks; los demás devuelven además una promesa.
    const pending = context.decodeAudioData(data, resolve, reject);
    pending?.catch(reject);
  });
}

async function toShortMp3(blob: Blob, maxSeconds: number): Promise<Blob> {
  const buffer = await decode(await blob.arrayBuffer());
  const length = Math.min(buffer.length, Math.ceil(maxSeconds * buffer.sampleRate));
  if (length === 0) throw new Error('Audio vacío');
  const pcm = new Int16Array(length);
  for (let channel = 0; channel < buffer.numberOfChannels; channel += 1) {
    const samples = buffer.getChannelData(channel);
    for (let i = 0; i < length; i += 1) {
      const value = Math.max(-1, Math.min(1, samples[i] / buffer.numberOfChannels));
      pcm[i] += Math.round(value * 0x7fff);
    }
  }
  const { Mp3Encoder } = await import('@breezystack/lamejs');
  const encoder = new Mp3Encoder(1, buffer.sampleRate, KBPS);
  const chunks: Uint8Array[] = [];
  for (let start = 0; start < pcm.length; start += 1152) {
    chunks.push(encoder.encodeBuffer(pcm.subarray(start, start + 1152)));
  }
  chunks.push(encoder.flush());
  return new Blob(chunks as BlobPart[], { type: 'audio/mpeg' });
}

/** Devuelve lo que se debe subir, o `null` si no hay forma de que llegue. */
export async function compactAudio(
  audio: UploadAudio,
  maxSeconds: number,
): Promise<UploadAudio | null> {
  if (audio.blob.size <= SMALL_ENOUGH) return audio;
  try {
    const short = await toShortMp3(audio.blob, maxSeconds);
    if (short.size < audio.blob.size) {
      return { blob: short, filename: audio.filename.replace(/\.[^.]*$/, '') + '.mp3' };
    }
  } catch {
    // Este celular no sabe leer ese formato.
  }
  return audio.blob.size <= MAX_UNTRIMMED ? audio : null;
}
