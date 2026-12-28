import { eq } from 'drizzle-orm';
import { bankWireProofs, orderItems, orders, paymentIntents } from '@/db/schema';
import { ensureSeededDb } from '@/lib/queries/catalog';
import { requireAnyOrgScope, requireAuth } from '@/lib/auth/guards';
import { AppError } from '@/lib/domain/errors';
import { getRequestId, jsonError, jsonOk, toJsonSafe } from '@/lib/security/http';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  const requestId = getRequestId(req);
  try {
    const db = await ensureSeededDb();
    const auth = await requireAuth(req);
    const { id } = await context.params;
    if (!UUID_REGEX.test(id)) throw new AppError('NOT_FOUND', 404, 'Order not found');

    const [order] = await db.select().from(orders).where(eq(orders.id, id)).limit(1);
    if (!order) throw new AppError('NOT_FOUND', 404, 'Order not found');

    // SEC-07: Foreign ID lookup returns 404 (no cross-tenant metadata leak)
    requireAnyOrgScope(auth, [order.buyerOrgId, order.sellerOrgId], {
      allowNotFoundMask: true,
    });

    const [items, intents, wireProofs] = await Promise.all([
      db.select().from(orderItems).where(eq(orderItems.orderId, order.id)),
      db.select().from(paymentIntents).where(eq(paymentIntents.orderId, order.id)),
      db.select().from(bankWireProofs).where(eq(bankWireProofs.orderId, order.id)),
    ]);

    return jsonOk(
      {
        order: toJsonSafe(order),
        items: toJsonSafe(items),
        paymentIntents: toJsonSafe(intents),
        wireProofs: toJsonSafe(wireProofs),
      },
      { requestId },
    );
  } catch (err) {
    return jsonError(err, requestId, '/api/orders/[id]');
  }
}
