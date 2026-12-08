import type { Request } from 'express';
import { MembershipRole } from '@prisma/client';
import type { AuthContext } from '../auth/auth-context';

export function clientIp(request: Request): string | undefined {
  return request.ip ?? request.socket?.remoteAddress ?? undefined;
}

/**
 * Express `trust proxy` value for a number of trusted proxy hops.
 * `false` trusts no proxy (X-Forwarded-For is ignored); a number trusts that many
 * hops counted from the socket, so a client-supplied header cannot spoof the IP.
 */
export function trustProxySetting(hops: number): number | false {
  return hops > 0 ? hops : false;
}

export function userAgent(request: Request): string | undefined {
  const value = request.headers['user-agent'];
  return typeof value === 'string' ? value.slice(0, 512) : undefined;
}

export function headerString(request: Request, name: string): string | undefined {
  const value = request.headers[name];
  if (Array.isArray(value)) return value[0];
  return typeof value === 'string' ? value : undefined;
}

export function authOf(request: Request): AuthContext {
  const auth = (request as Request & { auth?: AuthContext }).auth;
  if (!auth) throw new Error('Auth context missing: route must be protected by AuthGuard');
  return auth;
}

export function isOrgAdmin(role: MembershipRole | undefined): boolean {
  return role === MembershipRole.OWNER || role === MembershipRole.ADMIN;
}
