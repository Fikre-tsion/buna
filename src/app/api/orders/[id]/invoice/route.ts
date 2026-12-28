import { desc, eq } from 'drizzle-orm';
import { bankWireProofs, orderItems, orders, organizations } from '@/db/schema';
import { ensureSeededDb } from '@/lib/queries/catalog';
import { requireAnyOrgScope, requireAuth } from '@/lib/auth/guards';
import { buildSafeCsv } from '@/lib/domain/csv';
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
    requireAnyOrgScope(auth, [order.buyerOrgId, order.sellerOrgId], { allowNotFoundMask: true });

    const [items, buyerOrgRows, sellerOrgRows, wireRows] = await Promise.all([
      db.select().from(orderItems).where(eq(orderItems.orderId, order.id)),
      db
        .select({ legalName: organizations.legalName, countryCode: organizations.countryCode })
        .from(organizations)
        .where(eq(organizations.id, order.buyerOrgId))
        .limit(1),
      db
        .select({ legalName: organizations.legalName, countryCode: organizations.countryCode })
        .from(organizations)
        .where(eq(organizations.id, order.sellerOrgId))
        .limit(1),
      db
        .select({
          wireReference: bankWireProofs.wireReference,
          settlementMethod: bankWireProofs.settlementMethod,
          verificationStatus: bankWireProofs.verificationStatus,
          nbeFxRetainedUsdMinor: bankWireProofs.nbeFxRetainedUsdMinor,
          nbeEtbConvertedUsdMinor: bankWireProofs.nbeEtbConvertedUsdMinor,
          nbeConversionRateMicros: bankWireProofs.nbeConversionRateMicros,
          nbeEtbCreditedMinor: bankWireProofs.nbeEtbCreditedMinor,
          fxd042026HedgeRef: bankWireProofs.fxd042026HedgeRef,
        })
        .from(bankWireProofs)
        .where(eq(bankWireProofs.orderId, order.id))
        .orderBy(desc(bankWireProofs.createdAt))
        .limit(1),
    ]);

    const url = new URL(req.url);
    if (url.searchParams.get('format') === 'csv') {
      const csv = buildSafeCsv(
        [
          'orderNumber',
          'lane',
          'status',
          'currency',
          'itemTitle',
          'quantity',
          'unitPriceMinor',
          'lineTotalMinor',
          'platformFeeMinor',
          'pspFeeMinor',
          'totalMinor',
        ],
        items.map((i) => [
          order.orderNumber,
          order.lane,
          order.status,
          order.currency,
          i.titleSnapshot,
          i.quantity,
          i.unitPriceMinor,
          i.lineTotalMinor,
          order.platformFeeMinor,
          order.pspFeeMinor,
          order.totalMinor,
        ]),
      );
      return new Response(csv, {
        status: 200,
        headers: {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': `attachment; filename="invoice-${order.orderNumber}.csv"`,
          'X-Content-Type-Options': 'nosniff',
          'x-request-id': requestId,
        },
      });
    }

    return jsonOk(
      {
        invoice: toJsonSafe({
          orderNumber: order.orderNumber,
          lane: order.lane,
          status: order.status,
          currency: order.currency,
          buyer: buyerOrgRows[0] ?? null,
          seller: sellerOrgRows[0] ?? null,
          subtotalMinor: order.subtotalMinor,
          platformFeeMinor: order.platformFeeMinor,
          pspFeeMinor: order.pspFeeMinor,
          feePayer: order.feePayer,
          totalMinor: order.totalMinor,
          pricingTierSnapshot: order.pricingTierSnapshot,
          fxRateMicrosSnapshot: order.fxRateMicrosSnapshot,
          items,
          nbeRetentionSummary: wireRows[0] ?? null,
          issuedAt: order.createdAt,
        }),
      },
      { requestId },
    );
  } catch (err) {
    return jsonError(err, requestId, '/api/orders/[id]/invoice');
  }
}
