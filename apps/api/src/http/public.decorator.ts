import { SetMetadata } from '@nestjs/common';

/** Metadata key of {@link Public}. */
export const IS_PUBLIC = 'http:is-public';

/**
 * Marks a route as public on purpose (no session, no provider key): login, liveness and readiness,
 * the metrics scrape, and the frozen contract pages. Every other route stays guarded; a route without a guard is a finding.
 */
export const Public = (): ClassDecorator & MethodDecorator => SetMetadata(IS_PUBLIC, true);
