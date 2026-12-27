import { useEffect, useState } from 'react';

/**
 * Devuelve el timestamp estimado del servidor (ms) actualizado con la cadencia dada
 * únicamente mientras `active` sea true.
 */
export function useServerClock(clockOffsetMs: number, active: boolean, intervalMs = 80): number {
  const [now, setNow] = useState<number>(() => Date.now() + clockOffsetMs);

  useEffect(() => {
    setNow(Date.now() + clockOffsetMs);
    if (!active) return;

    const timer = window.setInterval(() => {
      setNow(Date.now() + clockOffsetMs);
    }, intervalMs);

    return () => window.clearInterval(timer);
  }, [clockOffsetMs, active, intervalMs]);

  return now;
}
