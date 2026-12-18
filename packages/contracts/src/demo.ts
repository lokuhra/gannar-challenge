import { z } from 'zod';
import { DemoProfileSchema } from './enums';
import {
  CurrencySchema,
  DateTimeSchema,
  EventIdSchema,
  MoneySchema,
  OddsSchema,
  PlayerIdSchema,
} from './primitives';
import { BalanceSchema } from './wallet';

export const DemoMatchSchema = z.object({
  matchId: EventIdSchema,
  competition: z.string().optional(),
  homeTeam: z.string(),
  awayTeam: z.string(),
  startsAt: DateTimeSchema,
  isLive: z.boolean(),
  markets: z.array(
    z.object({
      /** Stable market key, translated by the UI. */
      market: z.string(),
      isLive: z.boolean(),
      selections: z.array(
        z.object({
          selectionId: z.string(),
          /** Stable key (home, draw, away, over, under...). */
          label: z.string(),
          odds: OddsSchema,
        }),
      ),
    }),
  ),
});
export type DemoMatch = z.infer<typeof DemoMatchSchema>;

export const DemoPlayerSchema = z.object({
  playerId: PlayerIdSchema,
  displayName: z.string(),
  profile: DemoProfileSchema,
  balance: BalanceSchema,
});
export type DemoPlayer = z.infer<typeof DemoPlayerSchema>;

export const CreateDemoPlayersRequestSchema = z.strictObject({
  players: z
    .array(
      z.strictObject({
        playerId: PlayerIdSchema,
        displayName: z.string().max(64),
        openingBalance: MoneySchema,
        currency: CurrencySchema,
        profile: DemoProfileSchema.optional(),
      }),
    )
    .min(1)
    .max(1000),
});
export type CreateDemoPlayersRequest = z.infer<typeof CreateDemoPlayersRequestSchema>;

export const DemoMatchResultsSchema = z.object({
  matchId: EventIdSchema,
  outcomes: z.array(
    z.object({ market: z.string(), selectionId: z.string().optional(), isWinning: z.boolean() }),
  ),
});
export type DemoMatchResults = z.infer<typeof DemoMatchResultsSchema>;
