// The three catalogues, apart from the helpers: only the server and the tests use them, and a client
// bundle that imports a helper drops this module (T179).
import en from '../messages/en.json' with { type: 'json' };
import es from '../messages/es.json' with { type: 'json' };
import pt from '../messages/pt.json' with { type: 'json' };
import type { Locale } from './index';

export type Messages = typeof en;

const MESSAGES: Record<Locale, Messages> = { en, es, pt };

export function getMessages(locale: Locale): Messages {
  return MESSAGES[locale];
}
