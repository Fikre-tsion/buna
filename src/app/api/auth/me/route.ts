import { ensureSeededDb } from '@/lib/queries/catalog';
import { requireAuth } from '@/lib/auth/guards';
import { getRequestId, jsonError, jsonOk } from '@/lib/security/http';

export async function GET(req: Request) {
  const requestId = getRequestId(req);
  try {
    await ensureSeededDb();
    const auth = await requireAuth(req);
    return jsonOk({ user: auth.user }, { requestId });
  } catch (err) {
    return jsonError(err, requestId, '/api/auth/me');
  }
}
