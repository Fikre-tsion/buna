import { eq, sql } from 'drizzle-orm';
import { users } from '@/db/schema';
import { ensureSeededDb } from '@/lib/queries/catalog';
import { requireAuth } from '@/lib/auth/guards';
import { buildClearSessionCookieHeader } from '@/lib/auth/session';
import { assertCsrfOrigin } from '@/lib/security/csrf';
import { getRequestId, jsonError, jsonOk } from '@/lib/security/http';

export async function POST(req: Request) {
  const requestId = getRequestId(req);
  try {
    assertCsrfOrigin(req);
    const db = await ensureSeededDb();
    try {
      const auth = await requireAuth(req);
      // SEC-06: Bump token_version to revoke active cookies server-side
      await db
        .update(users)
        .set({ tokenVersion: sql`${users.tokenVersion} + 1` })
        .where(eq(users.id, auth.user.id));
    } catch {
      // Already unauthenticated; clear cookie cleanly
    }

    return jsonOk(
      { ok: true },
      {
        requestId,
        headers: { 'Set-Cookie': buildClearSessionCookieHeader() },
      },
    );
  } catch (err) {
    return jsonError(err, requestId, '/api/auth/logout');
  }
}
