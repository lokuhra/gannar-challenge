import { NextResponse, type NextRequest } from 'next/server';
import { NONCE_HEADER, OPERATOR_SESSION_COOKIE } from './lib/constants';
import { SECURITY_HEADERS, buildCsp } from './lib/csp';
import { decideRoute } from './lib/route-guard';

/** Next 16 `proxy` (formerly middleware): CSP nonce, security headers and the /backoffice guard. */
export function proxy(request: NextRequest): NextResponse {
  const decision = decideRoute({
    pathname: request.nextUrl.pathname,
    hasSession: request.cookies.has(OPERATOR_SESSION_COOKIE),
  });
  if (decision.action === 'redirect') {
    return NextResponse.redirect(new URL(decision.to, request.url));
  }
  const nonce = btoa(crypto.randomUUID());
  const contentSecurityPolicy = buildCsp(nonce, process.env.NODE_ENV === 'development');
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set(NONCE_HEADER, nonce);
  requestHeaders.set('content-security-policy', contentSecurityPolicy);
  const response = NextResponse.next({ request: { headers: requestHeaders } });
  response.headers.set('content-security-policy', contentSecurityPolicy);
  for (const [name, value] of Object.entries(SECURITY_HEADERS)) response.headers.set(name, value);
  return response;
}

export const config = {
  matcher: [{ source: '/((?!_next/static|_next/image|favicon.ico).*)' }],
};
