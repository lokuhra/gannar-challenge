// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { parseSessionSecret } from '../../lib/env';
import { sign, verify } from '../../lib/player/signing';
import { issueTicket, readTicket, type Ticket } from '../../lib/player/ticket';

const SECRET = 's'.repeat(32);
const OTHER_SECRET = 'o'.repeat(32);

describe('signing (T40b, D913)', () => {
  it('returns the data of a value it signed', () => {
    expect(verify(SECRET, 'player', sign(SECRET, 'player', 'web-abc'))).toBe('web-abc');
  });

  it('refuses another key, another purpose, a changed value and malformed input', () => {
    const signed = sign(SECRET, 'player', 'web-abc');
    expect(verify(OTHER_SECRET, 'player', signed)).toBeNull();
    expect(verify(SECRET, 'ticket', signed)).toBeNull();
    expect(verify(SECRET, 'player', signed.replace('web-abc', 'web-abd'))).toBeNull();
    expect(verify(SECRET, 'player', `${signed}x`)).toBeNull();
    expect(verify(SECRET, 'player', 'no-signature')).toBeNull();
    expect(verify(SECRET, 'player', '.only-signature')).toBeNull();
  });
});

describe('bet ticket', () => {
  const ticket: Ticket = {
    reserveId: 'W-1',
    playerId: 'web-abc',
    matchId: 'E-1',
    stake: '10.00',
    potentialPayout: '23.00',
    picks: [{ market: 'match_winner', selectionId: 'home' }],
  };

  it('round-trips through its signature', () => {
    expect(readTicket(issueTicket(ticket, SECRET), SECRET)).toEqual(ticket);
  });

  it('refuses a ticket whose payout or player was edited, or signed by another key', () => {
    const [data = '', signature = ''] = issueTicket(ticket, SECRET).split('.');
    const edited = { ...ticket, potentialPayout: '999999.00' };
    const forged = `${Buffer.from(JSON.stringify(edited)).toString('base64url')}.${signature}`;
    expect(readTicket(forged, SECRET)).toBeNull();
    expect(readTicket(`${data}.${signature}`, OTHER_SECRET)).toBeNull();
    expect(readTicket(issueTicket(ticket, OTHER_SECRET), SECRET)).toBeNull();
  });

  it('refuses a validly signed value that is not a ticket', () => {
    expect(readTicket(sign(SECRET, 'ticket', 'bm90LWpzb24'), SECRET)).toBeNull();
    const extra = Buffer.from(JSON.stringify({ ...ticket, extra: 1 })).toString('base64url');
    expect(readTicket(sign(SECRET, 'ticket', extra), SECRET)).toBeNull();
  });
});

describe('session secret', () => {
  it('fails closed in production without a secret, and refuses a short one', () => {
    expect(() => parseSessionSecret({ NODE_ENV: 'production' })).toThrow();
    expect(() => parseSessionSecret({ DEMO_SESSION_SECRET: 'short' })).toThrow();
    expect(parseSessionSecret({ NODE_ENV: 'production', DEMO_SESSION_SECRET: SECRET })).toBe(
      SECRET,
    );
  });

  it('uses a fixed development key only outside production', () => {
    expect(parseSessionSecret({ NODE_ENV: 'test' }).length).toBeGreaterThanOrEqual(32);
  });
});
