// The provider API calls the scenarios make (contracts/openapi.yaml). Money is handled in integer cents.
import type { Answer, HttpClient } from './client.ts';

export interface Wallet {
  readonly total: number;
  readonly held: number;
  readonly available: number;
}

export type Operation = 'reserve' | 'debit' | 'settle' | 'cancel';
export type Body = Record<string, unknown>;

export const toCents = (value: unknown): number => Math.round(Number(value) * 100);

export const money = (cents: number): string => (cents / 100).toFixed(2);

/** Decimal odds of every bet the tool places. */
const ODDS = 2;

export function reserveBody(reserveId: string, playerId: string, stake: number): Body {
  return {
    reserveId,
    playerId,
    currency: 'USD',
    stake: money(stake),
    potentialPayout: money(stake * ODDS),
    // An id that is not a demo match, so the server prices are not involved.
    selections: [
      { eventId: `E-${reserveId}`, market: 'Match winner', odds: ODDS.toFixed(2), isLive: false },
    ],
  };
}

export const debitBody = (reserveId: string, playerId: string, stake: number): Body => ({
  reserveId,
  playerId,
  amount: money(stake),
});

/** A payout above zero is a won bet. */
export const settleBody = (reserveId: string, playerId: string, payout: number): Body => ({
  reserveId,
  playerId,
  result: payout > 0 ? 'WON' : 'LOST',
  payout: money(payout),
});

export const cancelBody = (reserveId: string, playerId: string, reason = 'review'): Body => ({
  reserveId,
  playerId,
  reason,
});

export class Provider {
  private readonly http: HttpClient;
  private readonly url: string;
  private readonly key: string;

  constructor(http: HttpClient, url: string, key: string) {
    this.http = http;
    this.url = url;
    this.key = key;
  }

  operate(operation: Operation, body: Body): Promise<Answer> {
    return this.post(`/v1/wallet/${operation}`, body);
  }

  createPlayers(playerIds: readonly string[], openingBalance: number): Promise<Answer> {
    const players = playerIds.map((playerId) => ({
      playerId,
      displayName: playerId.slice(0, 64),
      openingBalance: money(openingBalance),
      currency: 'USD',
    }));
    return this.post('/v1/demo/players', { players });
  }

  /** `null` when the wallet cannot be read (404, or any other refusal). */
  async wallet(playerId: string): Promise<Wallet | null> {
    const answer = await this.http.send({
      method: 'GET',
      url: `${this.url}/v1/demo/players/${playerId}/wallet`,
      headers: { 'x-provider-key': this.key },
    });
    if (answer.status !== 200) return null;
    const { total, held, available } = answer.body;
    return { total: toCents(total), held: toCents(held), available: toCents(available) };
  }

  /** A reserve with the given key and body, for the authentication and validation checks. */
  raw(key: string | undefined, rawBody: string): Promise<Answer> {
    return this.http.send({
      method: 'POST',
      url: `${this.url}/v1/wallet/reserve`,
      rawBody,
      headers: key === undefined ? {} : { 'x-provider-key': key },
    });
  }

  private post(path: string, body: Body): Promise<Answer> {
    return this.http.send({
      method: 'POST',
      url: `${this.url}${path}`,
      body,
      headers: { 'x-provider-key': this.key },
    });
  }
}
