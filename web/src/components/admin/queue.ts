import type { AdminCategory } from '../../../../shared/types';

/**
 * Categorías por jugar en el orden en que saldrán: primero las que van después
 * de la actual y luego las que quedaron atrás (así las recorre el servidor).
 */
export function upcomingCategories(
  categories: AdminCategory[],
  currentId: string | null,
): AdminCategory[] {
  const current = categories.find((c) => c.id === currentId);
  const open = categories
    .filter((c) => c.enabled && c.id !== currentId && c.status !== 'completed')
    .sort((a, b) => a.position - b.position);
  if (!current) return open;
  return [
    ...open.filter((c) => c.position > current.position),
    ...open.filter((c) => c.position < current.position),
  ];
}
