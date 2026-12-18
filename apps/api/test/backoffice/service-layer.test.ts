import { describe, expect, it } from 'vitest';
import { ApiException } from '../../src/http/api-exception';
import { AuthService } from '../../src/backoffice/auth/auth.service';
import type { LoginRateLimiter } from '../../src/backoffice/auth/login-rate-limiter';
import type { SessionRepository } from '../../src/backoffice/auth/session.repository';
import { DemoService } from '../../src/demo/demo.service';
import type { DemoRepository } from '../../src/demo/demo.repository';

// T41d: the controllers hold no branches; the HTTP mapping of every outcome lives in the services.
const blockedLimiter = {
  check: () => Promise.resolve({ isAllowed: false, retryAfterSeconds: 42 }),
} as unknown as LoginRateLimiter;

describe('AuthService.signIn', () => {
  it('a rate limited login throws 429 RATE_LIMITED carrying Retry-After', async () => {
    const service = new AuthService({} as SessionRepository, blockedLimiter);
    const error = await service
      .signIn({ client: '1.2.3.4', username: 'operator', password: 'x' })
      .catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(ApiException);
    const exception = error as ApiException;
    expect(exception.getStatus()).toBe(429);
    expect(exception.code).toBe('RATE_LIMITED');
    expect(exception.headers).toEqual({ 'retry-after': '42' });
  });
});

describe('DemoService', () => {
  const repository = {
    findWallet: () => Promise.resolve(null),
    listBets: () => Promise.resolve(null),
  } as unknown as DemoRepository;
  const service = new DemoService(repository);

  it('an unknown demo player is 404 NOT_FOUND for the wallet and for the bets', async () => {
    for (const read of [() => service.wallet('P1'), () => service.bets('P1', 5)]) {
      const error = await read().catch((caught: unknown) => caught);
      expect(error).toBeInstanceOf(ApiException);
      expect((error as ApiException).getStatus()).toBe(404);
    }
  });
});
