/**
 * Public demo accounts (spec 004: the login page shows them so a reviewer is never stuck).
 * The API seeds the same pair in T12 (D903). They only exist in the demo environment.
 */
export const DEMO_CREDENTIALS = {
  operator: { username: 'operator', password: 'operator-demo' },
  viewer: { username: 'viewer', password: 'viewer-demo' },
} as const;

export type DemoRole = keyof typeof DEMO_CREDENTIALS;
