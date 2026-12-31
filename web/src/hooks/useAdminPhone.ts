import { useEffect, useSyncExternalStore } from 'react';

const NARROW = '(max-width: 1023px)';

function subscribe(onChange: () => void): () => void {
  const query = window.matchMedia(NARROW);
  query.addEventListener('change', onChange);
  return () => query.removeEventListener('change', onChange);
}

/** Celular o tableta: el panel usa pestañas abajo en vez de tres columnas. */
export function useNarrowScreen(): boolean {
  return useSyncExternalStore(subscribe, () => window.matchMedia(NARROW).matches);
}

/**
 * Evita que la pantalla se apague: si se bloquea el celular del panel, se corta
 * la conexión y dejan de sonar los cánticos. Solo funciona con HTTPS.
 */
export function useKeepScreenOn(active: boolean): void {
  useEffect(() => {
    if (!active || !('wakeLock' in navigator)) return;
    let lock: WakeLockSentinel | null = null;
    let stopped = false;
    const request = async () => {
      if (document.visibilityState !== 'visible' || (lock && !lock.released)) return;
      try {
        lock = await navigator.wakeLock.request('screen');
        if (stopped) await lock.release();
      } catch {
        // Ahorro de batería u otra restricción: se reintenta con el próximo toque.
      }
    };
    void request();
    document.addEventListener('visibilitychange', request);
    document.addEventListener('click', request);
    return () => {
      stopped = true;
      document.removeEventListener('visibilitychange', request);
      document.removeEventListener('click', request);
      void lock?.release().catch(() => {});
    };
  }, [active]);
}
