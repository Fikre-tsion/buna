import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { organizations, users } from '@/db/schema';
import { ensureSeededDb } from '@/lib/queries/catalog';
import { verifyPassword } from '@/lib/auth/password';
import { buildSessionCookieHeader, signSessionToken } from '@/lib/auth/session';
import { AppError } from '@/lib/domain/errors';
import { assertCsrfOrigin } from '@/lib/security/csrf';
import { getRequestId, jsonError, jsonOk, parseStrictJsonBody } from '@/lib/security/http';
import { enforceRateLimit, extractClientIp, RATE_LIMITS } from '@/lib/security/ratelimit';

// Precomputed dummy scrypt hash used to equalize timing when email does not exist (F-12)
const DUMMY_SCRYPT_HASH =
  'scrypt$16384$8$1$00112233445566778899aabbccddeeff$00000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000';

const LoginSchema = z
  .object({
    email: z.string().email().max(254),
    password: z.string().min(1).max(128),
  })
  .strict();

export async function POST(req: Request) {
  const requestId = getRequestId(req);
  try {
    assertCsrfOrigin(req);
    await enforceRateLimit('auth', extractClientIp(req), RATE_LIMITS.auth.limit, RATE_LIMITS.auth.windowSec);

    const body = LoginSchema.parse(await parseStrictJsonBody(req));
    const email = body.email.trim().toLowerCase();
    const db = await ensureSeededDb();

    const rows = await db
      .select({
        user: users,
        orgName: organizations.legalName,
        orgSlug: organizations.slug,
        pricingTier: organizations.pricingTier,
      })
      .from(users)
      .innerJoin(organizations, eq(users.orgId, organizations.id))
      .where(eq(users.email, email))
      .limit(1);

    const record = rows[0];
    if (!record || record.user.disabledAt !== null) {
      await verifyPassword(body.password, DUMMY_SCRYPT_HASH).catch(() => false);
      throw new AppError('INVALID_CREDENTIALS', 401, 'Invalid email or password');
    }

    const ok = await verifyPassword(body.password, record.user.passwordHash);
    if (!ok) {
      throw new AppError('INVALID_CREDENTIALS', 401, 'Invalid email or password');
    }

    const token = signSessionToken({
      sub: record.user.id,
      orgId: record.user.orgId,
      role: record.user.role,
      tv: record.user.tokenVersion,
    });

    return jsonOk(
      {
        user: {
          id: record.user.id,
          orgId: record.user.orgId,
          orgName: record.orgName,
          orgSlug: record.orgSlug,
          email: record.user.email,
          fullName: record.user.fullName,
          role: record.user.role,
          pricingTier: record.pricingTier,
        },
      },
      {
        requestId,
        headers: { 'Set-Cookie': buildSessionCookieHeader(token) },
      },
    );
  } catch (err) {
    return jsonError(err, requestId, '/api/auth/login');
  }
}
