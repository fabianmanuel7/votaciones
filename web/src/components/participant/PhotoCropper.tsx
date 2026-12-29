import { useEffect, useRef, useState, type PointerEvent } from 'react';
import type { CropRect } from '../../lib/image';
import { GoldButton, SecondaryButton } from '../ui/GalaUI';

const MAX_ZOOM = 4;

interface View {
  zoom: number;
  /** Centro del recorte, en píxeles de la foto original. */
  cx: number;
  cy: number;
}

/** Mantiene el recorte cuadrado dentro de la foto. */
function clampView(view: View, width: number, height: number): View {
  const zoom = Math.min(MAX_ZOOM, Math.max(1, view.zoom));
  const half = Math.min(width, height) / zoom / 2;
  return {
    zoom,
    cx: Math.min(width - half, Math.max(half, view.cx)),
    cy: Math.min(height - half, Math.max(half, view.cy)),
  };
}

export function PhotoCropper({
  src,
  busy,
  onCancel,
  onConfirm,
}: {
  src: string;
  busy: boolean;
  onCancel: () => void;
  onConfirm: (crop: CropRect) => void;
}) {
  const frameRef = useRef<HTMLDivElement | null>(null);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const [natural, setNatural] = useState<{ w: number; h: number } | null>(null);
  const [frame, setFrame] = useState(0);
  const [view, setView] = useState<View>({ zoom: 1, cx: 0, cy: 0 });

  useEffect(() => {
    const el = frameRef.current;
    if (!el) return;
    const measure = () => setFrame(el.clientWidth);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const size = natural ? Math.min(natural.w, natural.h) / view.zoom : 0;
  const scale = size > 0 ? frame / size : 0;

  const update = (next: (v: View) => View) => {
    if (!natural) return;
    setView((v) => clampView(next(v), natural.w, natural.h));
  };

  const handleDown = (e: PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
  };

  const handleMove = (e: PointerEvent<HTMLDivElement>) => {
    const previous = pointers.current.get(e.pointerId);
    if (!previous || !scale) return;
    const point = { x: e.clientX, y: e.clientY };
    const other = [...pointers.current.entries()].find(([id]) => id !== e.pointerId)?.[1];
    pointers.current.set(e.pointerId, point);

    if (other) {
      // Pellizcar para acercar
      const before = Math.hypot(previous.x - other.x, previous.y - other.y);
      const after = Math.hypot(point.x - other.x, point.y - other.y);
      if (before > 0) update((v) => ({ ...v, zoom: v.zoom * (after / before) }));
      return;
    }
    update((v) => ({
      ...v,
      cx: v.cx - (point.x - previous.x) / scale,
      cy: v.cy - (point.y - previous.y) / scale,
    }));
  };

  const handleUp = (e: PointerEvent<HTMLDivElement>) => {
    pointers.current.delete(e.pointerId);
  };

  return (
    <div className="space-y-4">
      <div
        ref={frameRef}
        onPointerDown={handleDown}
        onPointerMove={handleMove}
        onPointerUp={handleUp}
        onPointerCancel={handleUp}
        className="relative mx-auto aspect-square w-full max-w-[340px] cursor-move touch-none select-none overflow-hidden bg-velvet"
      >
        <img
          src={src}
          alt="Foto para recortar"
          draggable={false}
          onLoad={(e) => {
            const { naturalWidth: w, naturalHeight: h } = e.currentTarget;
            setNatural({ w, h });
            setView({ zoom: 1, cx: w / 2, cy: h / 2 });
          }}
          className="pointer-events-none absolute max-w-none"
          style={
            natural
              ? {
                  width: natural.w * scale,
                  height: natural.h * scale,
                  left: -(view.cx - size / 2) * scale,
                  top: -(view.cy - size / 2) * scale,
                }
              : { opacity: 0 }
          }
        />
        {/* Guía para la cara */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute left-[20%] top-[12%] h-[72%] w-[60%] rounded-[50%] border-[3px] border-dashed border-gold"
        />
      </div>

      <p className="text-center text-sm font-bold text-sand">
        Arrastra la foto y acércala hasta que tu cara quede en el óvalo.
      </p>

      <label className="flex items-center gap-3 text-sm font-bold text-ivory">
        Acercar
        <input
          type="range"
          min={1}
          max={MAX_ZOOM}
          step={0.01}
          value={view.zoom}
          onChange={(e) => update((v) => ({ ...v, zoom: Number(e.target.value) }))}
          className="h-10 min-w-0 flex-1 accent-[#ffe600]"
        />
      </label>

      <GoldButton
        size="lg"
        fullWidth
        disabled={!natural || busy}
        onClick={() => onConfirm({ x: view.cx - size / 2, y: view.cy - size / 2, size })}
      >
        {busy ? 'Recortando…' : 'Usar esta foto'}
      </GoldButton>
      <SecondaryButton fullWidth disabled={busy} onClick={onCancel}>
        Tomar otra
      </SecondaryButton>
    </div>
  );
}
