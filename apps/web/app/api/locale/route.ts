import { LOCALE_COOKIE, isLocale } from 'i18n';
import { z } from 'zod';
import { LOCALE_COOKIE_MAX_AGE } from '../../../lib/constants';
import { crossSiteResponse, isCrossSiteRequest } from '../../../lib/same-origin';

const BodySchema = z.strictObject({ locale: z.string().refine(isLocale) });

/** Persists the locale choice in a cookie (spec 004: switcher persisted in a cookie). */
export async function POST(request: Request): Promise<Response> {
  if (isCrossSiteRequest(request)) return crossSiteResponse();
  const body: unknown = await request.json().catch(() => null);
  const parsed = BodySchema.safeParse(body);
  if (!parsed.success) return new Response(null, { status: 400 });
  const cookie = `${LOCALE_COOKIE}=${parsed.data.locale}; Path=/; Max-Age=${String(LOCALE_COOKIE_MAX_AGE)}; SameSite=Lax`;
  return new Response(null, { status: 204, headers: { 'Set-Cookie': cookie } });
}
