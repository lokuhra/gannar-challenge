import { REASON_CODES } from 'contracts';
import { describe, expect, it } from 'vitest';
import { getMessages } from '../src';

function strings(value: unknown): string[] {
  if (typeof value === 'string') return [value];
  if (value !== null && typeof value === 'object') return Object.values(value).flatMap(strings);
  return [];
}

/** One register per language (T71): the product speaks to the player with "tú", never mixed with Argentine "vos". */
describe('Spanish uses one register', () => {
  // Letter lookarounds, not `\b`: to `\b` an accented vowel is not a letter, so "Probá " slipped through (T171).
  const VOSEO =
    /(?<!\p{L})(Vos|Elegí|Podés|Tenés|Querés|Mirá|Probá|Ingresá|Esperá|Volvé|Seleccioná|Hacé|Pedí|Usá|Armá|Cargá|Recargá|Revisá|Intentá|Iniciá|Cerrá|Confirmá|Agregá|Escribí|Aceptá|Quitá|Verificá|Ponés|Sabés)(?!\p{L})/iu;
  it('has no voseo forms', () => {
    const found = strings(getMessages('es')).filter((text) => VOSEO.test(text));
    expect(found).toEqual([]);
  });
});

describe('Portuguese uses one word for a rejected bet (T171)', () => {
  it('says "recusada", never "rejeitada"', () => {
    const found = strings(getMessages('pt')).filter((text) => /rejeitad/i.test(text));
    expect(found).toEqual([]);
  });
});

describe('a check name reads with "Passed" and with "Failed" (T171)', () => {
  it.each(['en', 'es', 'pt'] as const)(
    '%s: every reason code has a neutral check name, not the failure sentence',
    (locale) => {
      const messages = getMessages(locale);
      const names: Record<string, string | undefined> = messages.limitCheck;
      const wrong = REASON_CODES.filter(
        (code) => names[code] === undefined || names[code] === messages.reason[code],
      );
      expect(wrong).toEqual([]);
    },
  );
});

describe('the slip does not promise what it cannot place', () => {
  it.each(['en', 'es', 'pt'] as const)(
    '%s: the empty slip does not say "3 selections"',
    (locale) => {
      expect(getMessages(locale).slip.empty).not.toMatch(/\b3\b/);
    },
  );
});
