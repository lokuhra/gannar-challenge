import {
  createParamDecorator,
  HttpStatus,
  Inject,
  Injectable,
  SetMetadata,
  type CanActivate,
  type ExecutionContext,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { OperatorRole } from 'contracts';
import type { FastifyRequest } from 'fastify';
import { ApiException } from '../../http/api-exception';
import { AuthService } from './auth.service';
import { sessionTokenOf } from './cookie';
import type { SessionOperator } from './session.repository';

const ALLOWED_ROLES = 'backoffice:allowed-roles';
/** Methods that change state; a browser-flagged cross-site one is refused (CSRF, defence in depth). */
const UNSAFE_METHODS: ReadonlySet<string> = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
/** `Sec-Fetch-Site` values of a request started by another site (a sibling subdomain included). */
const FOREIGN_SITES: ReadonlySet<string> = new Set(['cross-site', 'same-site']);

/** The session behind an authenticated back-office request. */
export interface AuthenticatedSession {
  readonly operator: SessionOperator;
  readonly token: string;
}

const sessions = new WeakMap<object, AuthenticatedSession>();

/** Roles allowed on a route. A route without it is refused to everybody (deny by default). */
export const AllowRoles = (...roles: OperatorRole[]): ClassDecorator & MethodDecorator =>
  SetMetadata(ALLOWED_ROLES, roles);

/** Read routes: both roles. */
export const AnyRole = (): ClassDecorator & MethodDecorator => AllowRoles('viewer', 'operator');

/** Injects the {@link AuthenticatedSession} the guard attached to the request. */
export const CurrentSession = createParamDecorator(
  (_data: unknown, context: ExecutionContext): AuthenticatedSession => {
    const session = sessions.get(context.switchToHttp().getRequest<object>());
    if (!session) throw new Error('CurrentSession used on a route without SessionGuard');
    return session;
  },
);

/**
 * Back-office authorization, decided on the server (conventions/05): a live `__Host-bo_session`
 * (else 401), no browser-flagged cross-site write (else 403), and a role the route allows
 * (else 403; a route that names no roles allows nobody).
 */
@Injectable()
export class SessionGuard implements CanActivate {
  constructor(
    @Inject(Reflector) private readonly reflector: Reflector,
    @Inject(AuthService) private readonly auth: AuthService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<FastifyRequest>();
    const token = sessionTokenOf(request.headers.cookie);
    const operator = await this.auth.authenticate(token);
    if (!operator || token === undefined) {
      throw new ApiException(HttpStatus.UNAUTHORIZED, 'UNAUTHORIZED', 'Missing or invalid session');
    }
    const site = request.headers['sec-fetch-site'];
    if (UNSAFE_METHODS.has(request.method) && typeof site === 'string' && FOREIGN_SITES.has(site)) {
      throw new ApiException(HttpStatus.FORBIDDEN, 'FORBIDDEN', 'Cross-site request refused');
    }
    const allowed = this.reflector.getAllAndOverride<OperatorRole[] | undefined>(ALLOWED_ROLES, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!allowed?.includes(operator.role)) {
      throw new ApiException(HttpStatus.FORBIDDEN, 'FORBIDDEN', 'Role not allowed');
    }
    sessions.set(request, { operator, token });
    return true;
  }
}
