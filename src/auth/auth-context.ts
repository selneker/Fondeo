import type { ApiKeyScope, MembershipRole } from '@prisma/client';

export type AuthKind = 'session' | 'api_key';

export interface AuthContext {
  kind: AuthKind;
  orgId: string;
  /** Present for session auth. */
  userId?: string;
  sessionId?: string;
  /** Present for API key auth. */
  apiKeyId?: string;
  /** Organization role, only meaningful for session auth. */
  role?: MembershipRole;
  scopes: ApiKeyScope[];
  /** Platform-level super admin (session auth only). */
  isSuperAdmin?: boolean;
}
