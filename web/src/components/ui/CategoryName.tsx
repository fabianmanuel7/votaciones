import type { CSSProperties } from 'react';
import { parseCategoryName } from '../../../../shared/categoryName';

export type CategoryAppearance = 'dark' | 'white' | 'yellow' | 'cyan' | 'pink';

interface CategoryNameProps {
  name: string;
  /**
   * Superficie sobre la que se pinta el nombre. Ajusta el contraste del chip activo
   * para que «El» y «La» se turnen sin perder legibilidad en fondos claros o de color.
   */
  appearance?: CategoryAppearance;
  /** Desfase en segundos (normalmente negativo) para que varias listas no animen en sincronía. */
  delay?: number;
  /** Si es false, muestra la primera forma resaltada sin animación. */
  animated?: boolean;
  className?: string;
}

/**
 * Nombre de categoría con doble forma («El / La alma de la fiesta», «Mejor hermano / …»).
 * Ambos géneros quedan siempre visibles y el acento va turnando entre ellos.
 * El nombre original se conserva para lectores de pantalla y búsquedas.
 */
export function CategoryName({
  name,
  appearance = 'dark',
  delay = 0,
  animated = true,
  className = '',
}: CategoryNameProps) {
  const parsed = parseCategoryName(name);

  if (parsed.kind === 'single') {
    return <span className={className}>{parsed.raw}</span>;
  }

  const style = { '--cat-delay': `${delay}s` } as CSSProperties;
  const classes = [
    'cat-name',
    `cat-name--${appearance}`,
    animated ? '' : 'cat-name--static',
    className,
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <span className={classes} style={style}>
      <span className="sr-only">{parsed.raw}</span>
      <span className="cat-name__visual" aria-hidden="true">
        {parsed.kind === 'pronoun' ? (
          <>
            <span className="cat-name__pronouns">
              <span className="cat-chip cat-chip--a">{parsed.pronounA}</span>
              <span className="cat-slash">/</span>
              <span className="cat-chip cat-chip--b">{parsed.pronounB}</span>
            </span>{' '}
            <span className="cat-rest">{parsed.rest}</span>
          </>
        ) : (
          <>
            <span className="cat-variant cat-variant--a">{parsed.variantA}</span>
            <span className="cat-slash"> / </span>
            <span className="cat-variant cat-variant--b">{parsed.variantB}</span>
          </>
        )}
      </span>
    </span>
  );
}
