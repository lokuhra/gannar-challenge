import { describe, expect, it } from 'vitest';
import { decideRoute } from '../lib/route-guard';

describe('decideRoute', () => {
  it('lets the player front through without a session', () => {
    expect(decideRoute({ pathname: '/', hasSession: false })).toEqual({ action: 'next' });
  });

  it('redirects /backoffice pages to the login when there is no session', () => {
    expect(decideRoute({ pathname: '/backoffice', hasSession: false })).toEqual({
      action: 'redirect',
      to: '/backoffice/login',
    });
    expect(decideRoute({ pathname: '/backoffice/players/p1', hasSession: false })).toEqual({
      action: 'redirect',
      to: '/backoffice/login',
    });
  });

  it('does not treat lookalike paths as the back office', () => {
    expect(decideRoute({ pathname: '/backofficex', hasSession: false })).toEqual({
      action: 'next',
    });
  });

  it('serves the login page without a session and sends a signed-in operator to the overview', () => {
    expect(decideRoute({ pathname: '/backoffice/login', hasSession: false })).toEqual({
      action: 'next',
    });
    expect(decideRoute({ pathname: '/backoffice/login', hasSession: true })).toEqual({
      action: 'redirect',
      to: '/backoffice',
    });
  });

  it('lets a session through to the back office', () => {
    expect(decideRoute({ pathname: '/backoffice/rules', hasSession: true })).toEqual({
      action: 'next',
    });
  });
});
