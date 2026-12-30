import { useEffect, useRef, useState } from 'react';
import type { PublicParticipant } from '../../../shared/types';

/** Archivos guardados en memoria: suenan sin volver a tocar la red. */
const inMemory = new Map<string, string>();
const fetching = new Set<string>();

export function assetUrl(url: string): string {
  return inMemory.get(url) ?? url;
}

export async function keepInMemory(urls: string[]): Promise<void> {
  for (const url of urls) {
    if (inMemory.has(url) || fetching.has(url)) continue;
    fetching.add(url);
    try {
      const res = await fetch(url);
      if (res.ok) inMemory.set(url, URL.createObjectURL(await res.blob()));
    } catch {
      // Sin señal: se vuelve a intentar con el siguiente estado o suena desde la red.
    } finally {
      fetching.delete(url);
    }
  }
}

/** Imágenes que el navegador ya tiene guardadas en esta sesión. */
const loadedImages = new Set<string>();
const imageTries = new Map<string, Promise<boolean>>();

function loadImage(url: string): Promise<boolean> {
  if (loadedImages.has(url)) return Promise.resolve(true);
  let attempt = imageTries.get(url);
  if (!attempt) {
    attempt = new Promise<boolean>((resolve) => {
      const img = new Image();
      img.onload = () => {
        loadedImages.add(url);
        resolve(true);
      };
      img.onerror = () => resolve(false);
      img.src = url;
    }).finally(() => imageTries.delete(url));
    imageTries.set(url, attempt);
  }
  return attempt;
}

async function loadAll(
  urls: string[],
  parallel: number,
  cancelled: () => boolean,
  onDone: () => void,
): Promise<void> {
  const queue = [...urls];
  await Promise.all(
    Array.from({ length: parallel }, async () => {
      for (let url = queue.shift(); url && !cancelled(); url = queue.shift()) {
        if (!(await loadImage(url)) && !cancelled()) {
          await new Promise((r) => window.setTimeout(r, 1500));
          await loadImage(url);
        }
        onDone();
      }
    }),
  );
}

export interface PhotoProgress {
  done: number;
  total: number;
  /** Las miniaturas de la lista actual ya están (o no había ninguna). */
  ready: boolean;
}

/**
 * Baja las miniaturas apenas se conocen y, con `full`, después las fotos grandes,
 * para que finalistas y ganadores aparezcan al instante. Se descargan las de
 * todos, así que no delata quién quedó de finalista.
 */
export function usePhotoPreload(
  people: PublicParticipant[] | undefined,
  full: boolean,
): PhotoProgress {
  const [progress, setProgress] = useState({ done: 0, total: 0, key: '' });
  const thumbs = (people ?? []).map((p) => p.thumb).filter(Boolean);
  const photos = full ? (people ?? []).map((p) => p.photo).filter(Boolean) : [];
  const key = `${thumbs.join('|')}#${photos.join('|')}`;
  const listsRef = useRef({ thumbs, photos });
  listsRef.current = { thumbs, photos };

  useEffect(() => {
    let cancelled = false;
    const { thumbs, photos } = listsRef.current;
    let done = thumbs.filter((u) => loadedImages.has(u)).length;
    setProgress({ done, total: thumbs.length, key });
    void (async () => {
      await loadAll(
        thumbs.filter((u) => !loadedImages.has(u)),
        4,
        () => cancelled,
        () => {
          done += 1;
          setProgress({ done, total: thumbs.length, key });
        },
      );
      // Las grandes van de a dos para no atrasar lo que está pasando en vivo.
      await loadAll(photos.filter((u) => !loadedImages.has(u)), 2, () => cancelled, () => {});
    })();
    return () => {
      cancelled = true;
    };
  }, [key]);

  return {
    done: progress.done,
    total: progress.total,
    ready: progress.key === key && progress.done >= progress.total,
  };
}
