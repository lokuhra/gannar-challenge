import { NextResponse, type NextRequest } from 'next/server';
import { NONCE_HEADER, OPERATOR_SESSION_COOKIE } from './lib/constants';
import { SECURITY_HEADERS, buildCsp } from './lib/csp';
import { getHostConfig, decideHost } from './lib/host-routing';
import { decideRoute } from './lib/route-guard';

/** The other host's route (D914): a bare 404, no redirect and no page, so nothing says the route exists. */
function notFound(): NextResponse {
  const response = new NextResponse('Not Found', {
    status: 404,
    headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' },
  });
  for (const [name, value] of Object.entries(SECURITY_HEADERS)) response.headers.set(name, value);
  return response;
}

/**
 * Next 16 `proxy` (formerly middleware): the host split (PLAY_HOST / BACKOFFICE_HOST), CSP nonce, security
 * headers and the /backoffice guard.
 */
export function proxy(request: NextRequest): NextResponse {
  const hostConfig = getHostConfig();
  if (hostConfig !== null) {
    const hostDecision = decideHost(
      { host: request.headers.get('host'), pathname: request.nextUrl.pathname },
      hostConfig,
    );
    if (hostDecision.action === 'notFound') return notFound();
    if (hostDecision.action === 'redirect') {
      return NextResponse.redirect(new URL(hostDecision.to, request.url));
    }
  }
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
