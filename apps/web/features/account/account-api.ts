import { DemoBetSchema, ErrorSchema, type DemoBet } from 'contracts';
import { ApiFailure } from '../betting/betting-api';

/** Latest bets of the session's demo player; the BFF reads the player from the cookie (D913). */
export async function getBets(limit: number): Promise<DemoBet[]> {
  const response = await fetch(`/api/demo/bets?limit=${String(limit)}`, { cache: 'no-store' });
  if (!response.ok) {
    const parsed = ErrorSchema.safeParse(await response.json().catch(() => null));
    throw new ApiFailure(response.status, parsed.success ? parsed.data.code : 'INTERNAL');
  }
  return DemoBetSchema.array().parse(await response.json());
}

/** Clears the demo player cookie server-side; the next visit gets a new demo player. */
export async function signOutPlayer(): Promise<void> {
  const response = await fetch('/api/demo/signout', { method: 'POST' });
  if (!response.ok) throw new ApiFailure(response.status, 'INTERNAL');
}
