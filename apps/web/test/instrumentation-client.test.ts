import { config } from 'zod/v4/core';

describe('client instrumentation (T179)', () => {
  it('turns zod JIT off, so no eval probe runs under the CSP', async () => {
    await import('../instrumentation-client');
    expect(config().jitless).toBe(true);
  });
});
