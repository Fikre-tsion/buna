import { eq } from 'drizzle-orm';
import type { PricingTier, SessionUser, UserRole } from '@/lib/contracts';
import { getDb } from '@/db/client';
import { organizations, users } from '@/db/schema';
import { AppError } from '@/lib/domain/errors';
import { extractSessionCookie, verifySessionToken } from './session';

export interface AuthenticatedContext {
  user: SessionUser;
  tokenVersion: number;
}

/**
 * SEC-06 / SEC-07: Verifies signed cookie AND checks DB `token_version` & `disabled_at`.
 */
export async function requireAuth(req: Request): Promise<AuthenticatedContext> {
  const rawToken = extractSessionCookie(req);
  const claims = verifySessionToken(rawToken);
  if (!claims) {
    throw new AppError('UNAUTHORIZED', 401, 'Authentication required');
  }

  const db = await getDb();
  const rows = await db
    .select({
      id: users.id,
      orgId: users.orgId,
      email: users.email,
      fullName: users.fullName,
      role: users.role,
      tokenVersion: users.tokenVersion,
      disabledAt: users.disabledAt,
      orgName: organizations.legalName,
      orgSlug: organizations.slug,
      pricingTier: organizations.pricingTier,
    })
    .from(users)
    .innerJoin(organizations, eq(users.orgId, organizations.id))
    .where(eq(users.id, claims.sub))
    .limit(1);

  const row = rows[0];
  if (!row || row.disabledAt !== null || row.tokenVersion !== claims.tv || row.orgId !== claims.orgId) {
    throw new AppError('UNAUTHORIZED', 401, 'Session is revoked or invalid');
  }

  return {
    tokenVersion: row.tokenVersion,
    user: {
      id: row.id,
      orgId: row.orgId,
      orgName: row.orgName,
      orgSlug: row.orgSlug,
      email: row.email,
      fullName: row.fullName,
      role: row.role as UserRole,
      pricingTier: row.pricingTier as PricingTier,
    },
  };
}

export async function getOptionalAuth(req: Request): Promise<AuthenticatedContext | null> {
  try {
    return await requireAuth(req);
  } catch {
    return null;
  }
}

export function requireRole(auth: AuthenticatedContext, allowed: UserRole[]): void {
  if (!allowed.includes(auth.user.role)) {
    throw new AppError('FORBIDDEN', 403, 'Insufficient role for this action');
  }
}

export function requireOrgScope(
  auth: AuthenticatedContext,
  targetOrgId: string,
  options?: { allowNotFoundMask?: boolean },
): void {
  if (auth.user.role === 'OPS_ADMIN') return;
  if (auth.user.orgId !== targetOrgId) {
    if (options?.allowNotFoundMask) {
      throw new AppError('NOT_FOUND', 404, 'Resource not found');
    }
    throw new AppError('FORBIDDEN', 403, 'Access denied for foreign organization resource');
  }
}

export function requireAnyOrgScope(
  auth: AuthenticatedContext,
  allowedOrgIds: string[],
  options?: { allowNotFoundMask?: boolean },
): void {
  if (auth.user.role === 'OPS_ADMIN') return;
  if (!allowedOrgIds.includes(auth.user.orgId)) {
    if (options?.allowNotFoundMask) {
      throw new AppError('NOT_FOUND', 404, 'Resource not found');
    }
    throw new AppError('FORBIDDEN', 403, 'Access denied for foreign organization resource');
  }
}
