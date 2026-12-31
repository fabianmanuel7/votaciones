import { useState, type DragEvent } from 'react';
import { VOTER_GROUP_SHORT_LABELS, type Phase } from '../../../../shared/constants';
import type { AdminCategory } from '../../../../shared/types';
import { CategoryName } from '../ui/CategoryName';
import { upcomingCategories } from './queue';

interface AdminQueueProps {
  phase: Phase;
  categories: AdminCategory[];
  currentId: string | null;
  busy: boolean;
  onPresent: (category: AdminCategory) => void;
  onPlace: (categoryId: string, beforeCategoryId: string | null) => void;
  onEditFinalists: (category: AdminCategory) => void;
}

const actionClass =
  'min-h-[34px] max-lg:min-h-[44px] px-2.5 text-xs font-extrabold disabled:opacity-40 disabled:cursor-not-allowed';

/** Columna «Lo que sigue»: el orden de las categorías, con arrastre. */
export function AdminQueue({
  phase,
  categories,
  currentId,
  busy,
  onPresent,
  onPlace,
  onEditFinalists,
}: AdminQueueProps) {
  const [query, setQuery] = useState('');
  const [dragId, setDragId] = useState<string | null>(null);
  const [overId, setOverId] = useState<string | null>(null);

  const current = categories.find((c) => c.id === currentId) ?? null;
  const upcoming = upcomingCategories(categories, currentId);
  const needle = query.trim().toLowerCase();
  const visible = upcoming.filter((c) => !needle || c.name.toLowerCase().includes(needle));

  const canReorder = phase !== 'ENCUESTA';
  const canPresent =
    phase === 'FINAL.PRESENTACION' || phase === 'FINAL.REVELADO' || phase === 'FIN';

  const drop = (event: DragEvent, beforeId: string | null) => {
    event.preventDefault();
    if (dragId && dragId !== beforeId) onPlace(dragId, beforeId);
    setDragId(null);
    setOverId(null);
  };

  return (
    <div className="space-y-2">
      <p className="font-display text-xl">
        Lo que sigue <span className="font-sans text-sm normal-case text-sand">({upcoming.length})</span>
      </p>
      <input
        type="search"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        aria-label="Buscar categoría"
        placeholder="Buscar categoría…"
        className="min-h-[42px] w-full border border-white/20 bg-velvet px-3 text-sm text-ivory placeholder:text-sand/60"
      />

      {current && (
        <div className="bg-gold px-3 py-2 text-black">
          <p className="text-[15px] font-extrabold leading-snug">
            <CategoryName name={current.name} appearance="yellow" animated={false} />
          </p>
          <p className="text-xs font-bold">Ahora</p>
        </div>
      )}

      <ol className="space-y-1">
        {visible.map((cat, index) => {
          // Antes de cerrar la encuesta todavía no hay finalistas: no es que se salte.
          const empty = cat.status === 'no_finalists' && phase !== 'LOBBY' && phase !== 'ENCUESTA';
          return (
            <li
              key={cat.id}
              draggable={canReorder && !busy}
              onDragStart={(e) => {
                e.dataTransfer.effectAllowed = 'move';
                e.dataTransfer.setData('text/plain', cat.id);
                setDragId(cat.id);
              }}
              onDragOver={(e) => {
                if (!dragId) return;
                e.preventDefault();
                setOverId(cat.id);
              }}
              onDrop={(e) => drop(e, cat.id)}
              onDragEnd={() => {
                setDragId(null);
                setOverId(null);
              }}
              data-testid="cola-categoria"
              className={`group flex gap-2 border-t-2 bg-[#141414] px-2.5 py-2 ${
                overId === cat.id && dragId !== cat.id ? 'border-cyan' : 'border-transparent'
              } ${dragId === cat.id ? 'opacity-40' : ''} ${canReorder ? 'cursor-grab' : ''}`}
            >
              {canReorder && (
                <span aria-hidden="true" className="select-none text-sand/50 max-lg:hidden">
                  ⋮⋮
                </span>
              )}
              <div className="min-w-0 flex-1">
                <p className={`text-[13.5px] font-semibold leading-snug ${empty ? 'text-sand/60' : ''}`}>
                  <CategoryName name={cat.name} animated={false} />
                </p>
                {cat.voters !== 'todos' && (
                  <p className="text-[11px] font-bold text-gold">Votan: {VOTER_GROUP_SHORT_LABELS[cat.voters]}</p>
                )}
                {empty && <p className="text-[11px] text-sand/70">Sin finalistas, se salta</p>}
                {phase === 'REVISION' && !empty && (
                  <p className="text-[11px] text-sand">{cat.finalists.map((f) => f.name).join(', ')}</p>
                )}

                <div className="flex flex-wrap gap-1.5 pt-1.5 empty:hidden lg:hidden lg:group-focus-within:flex lg:group-hover:flex">
                  {canPresent && !empty && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => onPresent(cat)}
                      className={`${actionClass} bg-cyan text-black`}
                    >
                      Presentar ahora
                    </button>
                  )}
                  {canReorder && (needle !== '' || index > 0) && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => onPlace(cat.id, upcoming[0]?.id ?? null)}
                      className={`${actionClass} bg-[#2d2d2d]`}
                    >
                      Poner de siguiente
                    </button>
                  )}
                </div>
                {phase === 'REVISION' && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => onEditFinalists(cat)}
                    className={`${actionClass} mt-1.5 bg-[#2d2d2d]`}
                  >
                    Editar ({cat.finalists.length})
                  </button>
                )}
              </div>
            </li>
          );
        })}
      </ol>

      {upcoming.length === 0 && <p className="text-sm text-sand">No quedan categorías por jugar.</p>}

      {canReorder && upcoming.length > 1 && (
        <p
          onDragOver={(e) => dragId && e.preventDefault()}
          onDrop={(e) => drop(e, current?.id ?? null)}
          className="border-2 border-dashed border-white/15 px-3 py-2 text-xs text-sand max-lg:hidden"
        >
          Arrastra para cambiar el orden. Suelta aquí para dejarla de última.
        </p>
      )}
    </div>
  );
}
