import { describe, expect, it } from 'vitest';
import { getMessages } from '../src';

/**
 * EVENT_CLOSED is per account (T101): this account settled the match and saw its result. The match
 * itself can still be live, so the text must not say it finished.
 */
describe('EVENT_CLOSED gives the real reason', () => {
  it.each([
    ['en', /this account/i, /finished|is over|has ended/i],
    ['es', /esta cuenta/i, /termin|finaliz|acab/i],
    ['pt', /esta conta/i, /termin|encerr|acabou/i],
  ] as const)(
    '%s: names this account and does not claim the match ended',
    (locale, cause, wrong) => {
      const text = getMessages(locale).reason.EVENT_CLOSED;
      expect(text).toMatch(cause);
      expect(text).not.toMatch(wrong);
    },
  );
});
