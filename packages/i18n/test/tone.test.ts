import { describe, expect, it } from 'vitest';
import { getMessages } from '../src';

function strings(value: unknown): string[] {
  if (typeof value === 'string') return [value];
  if (value !== null && typeof value === 'object') return Object.values(value).flatMap(strings);
  return [];
}

/** One register per language (T71): the product speaks to the player with "tú", never mixed with Argentine "vos". */
describe('Spanish uses one register', () => {
  const VOSEO =
    /\b(Elegí|Podés|Tenés|Querés|Mirá|Probá|Ingresá|Esperá|Volvé|Seleccioná|Hacé|Pedí|Usá|Armá|Cargá|Revisá|Intentá|Iniciá|Cerrá|Confirmá|Agregá|Escribí|Ponés|Sabés)\b/;
  it('has no voseo forms', () => {
    const found = strings(getMessages('es')).filter((text) => VOSEO.test(text));
    expect(found).toEqual([]);
  });
});

describe('the slip does not promise what it cannot place', () => {
  it.each(['en', 'es', 'pt'] as const)(
    '%s: the empty slip does not say "3 selections"',
    (locale) => {
      expect(getMessages(locale).slip.empty).not.toMatch(/\b3\b/);
    },
  );
});
