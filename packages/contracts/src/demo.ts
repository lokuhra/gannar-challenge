import { z } from 'zod';
import {
  BetStateSchema,
  DemoProfileSchema,
  MatchEventTypeSchema,
  MatchPhaseSchema,
  SettleResultSchema,
  SuspensionReasonSchema,
  TeamSideSchema,
  TopupOutcomeSchema,
} from './enums';
import {
  CurrencySchema,
  DateTimeSchema,
  EventIdSchema,
  MoneySchema,
  OddsSchema,
  PlayerIdSchema,
  ReserveIdSchema,
} from './primitives';
import { BalanceSchema, SelectionSchema } from './wallet';

export const MatchEventSchema = z.strictObject({
  minute: z.int().min(1).max(90),
  team: TeamSideSchema,
  type: MatchEventTypeSchema,
});
export type MatchEvent = z.infer<typeof MatchEventSchema>;

export const DemoMatchSchema = z.object({
  matchId: EventIdSchema,
  competition: z.string().optional(),
  /** ISO 3166-1 alpha-2 country of the competition, for the flag (T47). */
  countryCode: z
    .string()
    .regex(/^[A-Z]{2}$/)
    .optional(),
  homeTeam: z.string(),
  awayTeam: z.string(),
  startsAt: DateTimeSchema,
  /** True in the first half, half-time and the second half; false before kickoff and from full time. */
  isLive: z.boolean(),
  /**
   * Where the match is (T67): PRE before kickoff, 1H, HT, 2H, FT from the final whistle. A match
   * in FT past its two-minute window is finished: it has no markets and is not in the list.
   */
  phase: MatchPhaseSchema,
  /** The moment the server computed this state at: the clock ticks on from here (`MATCH_CLOCK_SPEED`). */
  asOf: DateTimeSchema,
  /**
   * From kickoff to the end of full time: the clock, the score and the events so far, from the
   * timeline of the viewing player. Never a future goal (that stays behind the settlement, T47).
   */
  live: z
    .strictObject({
      minute: z.int().min(1).max(90),
      /** Match seconds, 0..5400; frozen at half-time and at full time. */
      elapsedSeconds: z.int().min(0).max(5400),
      /** False at half-time and at full time. */
      running: z.boolean(),
      homeScore: z.int().min(0),
      awayScore: z.int().min(0),
      /** Goals, corners and cards so far, oldest first. */
      events: z.array(MatchEventSchema),
      /** While present the markets are locked: a goal or a red card just happened. */
      suspension: z
        .strictObject({ reason: SuspensionReasonSchema, until: DateTimeSchema })
        .optional(),
    })
    .optional(),
  markets: z.array(
    z.object({
      /** Unique id of the market inside the match (`total_goals_2_5`); bets and results use it. */
      market: z.string(),
      /** Stable key of the market family, translated by the UI (`total_goals`). Defaults to `market`. */
      group: z.string().optional(),
      /** The line of a line market as text (`2.5`, `-1`, `15-30`), shown in the label (T47). */
      line: z.string().optional(),
      isLive: z.boolean(),
      /** True while the market is locked (a goal or a red card just happened); a bet on it is refused. */
      isSuspended: z.boolean(),
      selections: z.array(
        z.object({
          selectionId: z.string(),
          /** Stable key (home, draw, away, over, under...). */
          label: z.string(),
          odds: OddsSchema,
          /**
           * Present and true on a live selection priced under the live floor of the rule set
           * (`LIVE_FLOOR_SCALED`, D182): the outcome is almost decided and a bet on it is refused
           * with ODDS_OUT_OF_RANGE. Absent otherwise.
           */
          closed: z.literal(true).optional(),
        }),
      ),
    }),
  ),
});
export type DemoMatch = z.infer<typeof DemoMatchSchema>;

/** The seeded match catalogue (T47): several leagues, live and upcoming. */
export const DemoMatchListSchema = z.array(DemoMatchSchema);
export type DemoMatchList = z.infer<typeof DemoMatchListSchema>;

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

/**
 * Body of the results call (T47b): the bet whose outcome is asked. The instance of the match is the
 * one stored with the bet, never a moment chosen by the caller.
 */
export const DemoResultsRequestSchema = z.strictObject({
  playerId: PlayerIdSchema,
  reserveId: ReserveIdSchema,
});
export type DemoResultsRequest = z.infer<typeof DemoResultsRequestSchema>;

export const DemoMatchResultsSchema = z.object({
  matchId: EventIdSchema,
  outcomes: z.array(
    z.object({ market: z.string(), selectionId: z.string().optional(), isWinning: z.boolean() }),
  ),
});
export type DemoMatchResults = z.infer<typeof DemoMatchResultsSchema>;

/** One bet of a demo player, as the player front's account menu lists it (T41b). */
export const DemoBetSchema = z.object({
  reserveId: ReserveIdSchema,
  state: BetStateSchema,
  currency: CurrencySchema,
  stake: MoneySchema,
  potentialPayout: MoneySchema,
  payout: MoneySchema.nullable(),
  settleResult: SettleResultSchema.nullable(),
  selections: z.array(SelectionSchema),
  createdAt: DateTimeSchema,
});
export type DemoBet = z.infer<typeof DemoBetSchema>;

/** A login of one of the fixed demo accounts (T55, D924). `client` is the caller's address, for the limiter. */
export const PlayerLoginRequestSchema = z.strictObject({
  username: z.string().min(1).max(64),
  password: z.string().min(1).max(256),
  client: z.string().min(1).max(64),
});
export type PlayerLoginRequest = z.infer<typeof PlayerLoginRequestSchema>;

/** The account behind a valid login: the id the session token names and the version it must carry. */
export const PlayerSessionSchema = z.strictObject({
  playerId: PlayerIdSchema,
  displayName: z.string(),
  tokenVersion: z.int().min(0),
  balance: BalanceSchema,
});
export type PlayerSession = z.infer<typeof PlayerSessionSchema>;

/** The version a session token of this player must carry now (logout raises it). */
export const PlayerAuthStateSchema = z.strictObject({
  tokenVersion: z.int().min(0),
  /** True when the session token asked about (`jti`) was logged out on its own. */
  isRevoked: z.boolean(),
});
export type PlayerAuthState = z.infer<typeof PlayerAuthStateSchema>;

const TOKEN_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;
export const SessionTokenIdSchema = z.string().regex(TOKEN_ID_PATTERN);

/** Logout of one session: its token id stays refused until the token would have expired anyway. */
export const PlayerRevokeTokenRequestSchema = z.strictObject({ expiresAt: DateTimeSchema });
export type PlayerRevokeTokenRequest = z.infer<typeof PlayerRevokeTokenRequestSchema>;

/** Balance top-up of a demo account (T55a, D925): the key makes a retry harmless. */
export const PlayerTopupRequestSchema = z.strictObject({ key: z.string().min(1).max(64) });
export type PlayerTopupRequest = z.infer<typeof PlayerTopupRequestSchema>;

export const PlayerTopupResultSchema = z.object({
  outcome: TopupOutcomeSchema,
  amount: MoneySchema,
  balance: BalanceSchema,
  retryAfterSeconds: z.int().min(1).optional(),
});
export type PlayerTopupResult = z.infer<typeof PlayerTopupResultSchema>;
