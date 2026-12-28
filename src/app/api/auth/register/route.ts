import crypto from 'node:crypto';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { organizations, users } from '@/db/schema';
import { ensureSeededDb } from '@/lib/queries/catalog';
import { hashPassword } from '@/lib/auth/password';
import { buildSessionCookieHeader, signSessionToken } from '@/lib/auth/session';
import { AppError } from '@/lib/domain/errors';
import { assertCsrfOrigin } from '@/lib/security/csrf';
import { getRequestId, jsonError, jsonOk, parseStrictJsonBody } from '@/lib/security/http';
import { enforceRateLimit, extractClientIp, RATE_LIMITS } from '@/lib/security/ratelimit';

const RegisterSchema = z
  .object({
    email: z.string().email().max(254),
    password: z.string().min(10).max(128),
    fullName: z.string().min(2).max(120),
    orgName: z.string().min(2).max(160),
    accountType: z.enum(['BUYER_CAFE', 'BUYER_INTL', 'ROASTER_EXPORTER']),
    countryCode: z.string().regex(/^[A-Z]{2}$/).default('ET'),
    phoneE164: z.string().regex(/^\+[1-9]\d{6,14}$/).optional(),
  })
  .strict();

function slugify(input: string): string {
  const base = input
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 48);
  return `${base || 'org'}-${crypto.randomBytes(3).toString('hex')}`;
}

export async function POST(req: Request) {
  const requestId = getRequestId(req);
  try {
    assertCsrfOrigin(req);
    await enforceRateLimit('auth', extractClientIp(req), RATE_LIMITS.auth.limit, RATE_LIMITS.auth.windowSec);

    const body = RegisterSchema.parse(await parseStrictJsonBody(req));
    const email = body.email.trim().toLowerCase();
    const db = await ensureSeededDb();

    const existing = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.email, email))
      .limit(1);
    if (existing.length > 0) {
      throw new AppError('CONFLICT', 409, 'An account with this email already exists');
    }

    const passwordHash = await hashPassword(body.password);
    const defaultCurrency = body.accountType === 'BUYER_INTL' ? 'USD' : 'ETB';
    const pricingTier =
      body.accountType === 'BUYER_INTL' ? 'GLOBAL_STD_4_5_PCT' : 'ADD_TX_3_5_PCT';

    const created = await db.transaction(async (tx) => {
      const [org] = await tx
        .insert(organizations)
        .values({
          slug: slugify(body.orgName),
          legalName: body.orgName.trim(),
          orgType: body.accountType,
          countryCode: body.countryCode,
          defaultCurrency,
          pricingTier,
          phoneE164: body.phoneE164 ?? null,
        })
        .returning();

      const [user] = await tx
        .insert(users)
        .values({
          orgId: org!.id,
          email,
          passwordHash,
          fullName: body.fullName.trim(),
          phoneE164: body.phoneE164 ?? null,
          role: body.accountType,
        })
        .returning({
          id: users.id,
          orgId: users.orgId,
          email: users.email,
          fullName: users.fullName,
          role: users.role,
          tokenVersion: users.tokenVersion,
        });

      return { org: org!, user: user! };
    });

    const token = signSessionToken({
      sub: created.user.id,
      orgId: created.user.orgId,
      role: created.user.role,
      tv: created.user.tokenVersion,
    });

    return jsonOk(
      {
        user: {
          id: created.user.id,
          orgId: created.user.orgId,
          orgName: created.org.legalName,
          orgSlug: created.org.slug,
          email: created.user.email,
          fullName: created.user.fullName,
          role: created.user.role,
          pricingTier: created.org.pricingTier,
        },
      },
      {
        status: 201,
        requestId,
        headers: { 'Set-Cookie': buildSessionCookieHeader(token) },
      },
    );
  } catch (err) {
    return jsonError(err, requestId, '/api/auth/register');
  }
}
