/**
 * Utilidades para los nombres de categoría con doble forma (p. ej. «El / La alma de la fiesta»).
 * Un nombre sin «/» se considera de una sola forma.
 */
export type ParsedCategoryName =
  | { kind: 'single'; raw: string }
  | {
      kind: 'pronoun';
      raw: string;
      pronounA: string;
      pronounB: string;
      rest: string;
    }
  | {
      kind: 'dual';
      raw: string;
      variantA: string;
      variantB: string;
    };

export function parseCategoryName(name: string): ParsedCategoryName {
  const raw = name.trim().replace(/\s+/g, ' ');
  const slash = raw.indexOf('/');
  if (slash === -1) return { kind: 'single', raw };

  const left = raw.slice(0, slash).trim();
  const right = raw.slice(slash + 1).trim();
  if (!left || !right) return { kind: 'single', raw };

  // «El / La alma de la fiesta» o «La / El ...»: el artículo va a cada lado de la barra.
  if (/^(El|La)$/i.test(left)) {
    const rightMatch = right.match(/^(El|La)\s+(.+)$/i);
    if (rightMatch) {
      return {
        kind: 'pronoun',
        raw,
        pronounA: left,
        pronounB: rightMatch[1],
        rest: rightMatch[2].trim(),
      };
    }
  }

  // «Mejor hermano / Mejor hermana», «El borracho / La borracha», etc.
  return { kind: 'dual', raw, variantA: left, variantB: right };
}
