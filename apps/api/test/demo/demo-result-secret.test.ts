import { describe, expect, it } from 'vitest';
import { loadAppConfig } from '../../src/config/app-config';
import { decideResults } from '../../src/demo/match-generator';

// T40a item 10: a demo match outcome must not be computable from the public match id. The score
// is drawn from an HMAC of the match id under DEMO_RESULT_SECRET; odds stay public and seeded.
const SECRET_A = 'demo-result-secret-A-0123456789abcdef';
const SECRET_B = 'demo-result-secret-B-0123456789abcdef';
const MATCH_IDS = Array.from({ length: 60 }, (_, index) => `M-secret-${String(index)}`);

const winners = (matchId: string, secret: string | null): string =>
  decideResults(matchId, secret)
    .outcomes.filter((outcome) => outcome.isWinning)
    .map((outcome) => outcome.selectionId)
    .join(',');

describe('demo match outcomes under DEMO_RESULT_SECRET', () => {
  it('are deterministic for one secret', () => {
    for (const id of MATCH_IDS) expect(winners(id, SECRET_A)).toBe(winners(id, SECRET_A));
  });

  it('differ from the outcomes anyone can compute from the match id alone', () => {
    const differing = MATCH_IDS.filter((id) => winners(id, SECRET_A) !== winners(id, null));
    expect(differing.length).toBeGreaterThan(MATCH_IDS.length / 4);
  });

  it('differ between two secrets', () => {
    const differing = MATCH_IDS.filter((id) => winners(id, SECRET_A) !== winners(id, SECRET_B));
    expect(differing.length).toBeGreaterThan(MATCH_IDS.length / 4);
  });

  it('keep the shape: one outcome per selection and the same winners across markets', () => {
    for (const id of MATCH_IDS) {
      const secret = decideResults(id, SECRET_A);
      const plain = decideResults(id, null);
      expect(secret.outcomes.map((o) => o.selectionId)).toEqual(
        plain.outcomes.map((o) => o.selectionId),
      );
      expect(
        secret.outcomes.filter((o) => o.market === 'match_winner' && o.isWinning),
      ).toHaveLength(1);
    }
  });
});

describe('DEMO_RESULT_SECRET configuration', () => {
  const base = { DATABASE_URL: 'postgres://x', PROVIDER_API_KEY: 'k'.repeat(24) };

  it('is required in production', () => {
    expect(() => loadAppConfig({ ...base, NODE_ENV: 'production' })).toThrow(/DEMO_RESULT_SECRET/);
  });

  it('must be long enough', () => {
    expect(() => loadAppConfig({ ...base, DEMO_RESULT_SECRET: 'short' })).toThrow(
      /DEMO_RESULT_SECRET/,
    );
  });

  it('is read when given and optional in development', () => {
    expect(loadAppConfig({ ...base }).demoResultSecret).toBeNull();
    expect(loadAppConfig({ ...base, DEMO_RESULT_SECRET: SECRET_A }).demoResultSecret).toBe(
      SECRET_A,
    );
  });
});
