import { z } from 'zod';
import { MONEY_PATTERN, ODDS_PATTERN } from './money';

/** Decimal string with exactly two decimals, up to 12 integer digits (no float anywhere). */
export const MoneySchema = z.string().regex(MONEY_PATTERN);
export type Money = z.infer<typeof MoneySchema>;

/** Decimal string, 1 to 4 integer digits and up to 2 decimals, at least 1. */
export const OddsSchema = z.string().regex(ODDS_PATTERN);
export type Odds = z.infer<typeof OddsSchema>;

export const CurrencySchema = z.string().regex(/^[A-Z]{3}$/);
export type Currency = z.infer<typeof CurrencySchema>;

const ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;
export const PlayerIdSchema = z.string().regex(ID_PATTERN);
export type PlayerId = z.infer<typeof PlayerIdSchema>;
export const ReserveIdSchema = z.string().regex(ID_PATTERN);
export type ReserveId = z.infer<typeof ReserveIdSchema>;
export const EventIdSchema = z.string().regex(ID_PATTERN);
export type EventId = z.infer<typeof EventIdSchema>;

/** `format: uuid` and `format: date-time` of the contract. */
export const UuidSchema = z.uuid();
export const DateTimeSchema = z.iso.datetime({ offset: true });
