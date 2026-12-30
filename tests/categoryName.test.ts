import { describe, expect, it } from 'vitest';
import { parseCategoryName } from '../shared/categoryName';

describe('parseCategoryName', () => {
  it('reconoce nombres de una sola forma', () => {
    expect(parseCategoryName('Mejor hermano')).toEqual({ kind: 'single', raw: 'Mejor hermano' });
    expect(parseCategoryName('  Doña   bastantica ')).toEqual({
      kind: 'single',
      raw: 'Doña bastantica',
    });
  });

  it('separa el artículo cuando va a cada lado de la barra', () => {
    expect(parseCategoryName('El / La alma de la fiesta')).toEqual({
      kind: 'pronoun',
      raw: 'El / La alma de la fiesta',
      pronounA: 'El',
      pronounB: 'La',
      rest: 'alma de la fiesta',
    });
    expect(parseCategoryName('La / El de la casa')).toEqual({
      kind: 'pronoun',
      raw: 'La / El de la casa',
      pronounA: 'La',
      pronounB: 'El',
      rest: 'de la casa',
    });
  });

  it('separa variantes completas cuando cada lado lleva su propia forma', () => {
    expect(parseCategoryName('Mejor hermano / Mejor hermana')).toEqual({
      kind: 'dual',
      raw: 'Mejor hermano / Mejor hermana',
      variantA: 'Mejor hermano',
      variantB: 'Mejor hermana',
    });
    expect(parseCategoryName('La drama queen / El drama king')).toEqual({
      kind: 'dual',
      raw: 'La drama queen / El drama king',
      variantA: 'La drama queen',
      variantB: 'El drama king',
    });
    expect(parseCategoryName('El/La Toretto')).toEqual({
      kind: 'pronoun',
      raw: 'El/La Toretto',
      pronounA: 'El',
      pronounB: 'La',
      rest: 'Toretto',
    });
  });
});
