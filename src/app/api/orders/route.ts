import crypto from 'node:crypto';
import { and, desc, eq, inArray, or } from 'drizzle-orm';
import { z } from 'zod';
import { coffeeLots, fxQuotes, orderItems, orders, organizations } from '@/db/schema';
import { ensureSeededDb } from '@/lib/queries/catalog';
import { requireAuth } from '@/lib/auth/guards';
import { AppError } from '@/lib/domain/errors';
import { assertFreshFxQuote, computeOrderTotals } from '@/lib/domain/pricing';
import { enqueueOutboxEvent } from '@/lib/events/outbox';
import { assertStripeAllowedForLane } from '@/lib/payments/stripe';
import { assertCsrfOrigin } from '@/lib/security/csrf';
import { getRequestId, jsonError, jsonOk, parseStrictJsonBody, toJsonSafe } from '@/lib/security/http';
import { enforceRateLimit, RATE_LIMITS } from '@/lib/security/ratelimit';

const CreateOrderSchema = z
  .object({
    lane: z.enum(['A_LOCAL_ETB', 'B1_SAMPLE_USD', 'B1_EUDR_USD', 'B1_SAAS_USD', 'B2_GREEN_LOT']),
    provider: z.enum(['chapa', 'telebirr', 'stripe', 'bank_wire']),
    feePayer: z.enum(['buyer', 'merchant']).default('buyer'),
    fxQuoteId: z.string().uuid().optional(),
    items: z
      .array(
        z
          .object({
            lotId: z.string().uuid(),
            itemType: z.enum(['ROASTED_KG', 'GREEN_BAG', 'SAMPLE_BOX', 'EUDR_DOSSIER']),
            quantity: z.number().int().min(1).max(1000),
          })
          .strict(),
      )
      .min(1)
      .max(10),
    notes: z.string().max(400).optional(),
  })
  .strict();

export async function GET(req: Request) {
  const requestId = getRequestId(req);
  try {
    const db = await ensureSeededDb();
    const auth = await requireAuth(req);

    const rows =
      auth.user.role === 'OPS_ADMIN'
        ? await db.select().from(orders).orderBy(desc(orders.createdAt)).limit(100)
        : await db
            .select()
            .from(orders)
            .where(
              or(
                eq(orders.buyerOrgId, auth.user.orgId),
                eq(orders.sellerOrgId, auth.user.orgId),
              ),
            )
            .orderBy(desc(orders.createdAt))
            .limit(100);

    return jsonOk({ orders: toJsonSafe(rows) }, { requestId });
  } catch (err) {
    return jsonError(err, requestId, '/api/orders');
  }
}

export async function POST(req: Request) {
  const requestId = getRequestId(req);
  try {
    assertCsrfOrigin(req);
    const db = await ensureSeededDb();
    const auth = await requireAuth(req);
    await enforceRateLimit('checkout', auth.user.orgId, RATE_LIMITS.checkout.limit, RATE_LIMITS.checkout.windowSec);

    const idempotencyKey = req.headers.get('idempotency-key')?.trim();
    if (!idempotencyKey || idempotencyKey.length < 8 || idempotencyKey.length > 128) {
      throw new AppError(
        'IDEMPOTENCY_KEY_REQUIRED',
        400,
        'Idempotency-Key header (8-128 chars) is required',
      );
    }

    const body = CreateOrderSchema.parse(await parseStrictJsonBody(req));

    // Idempotent replay check before creating new row
    const existing = await db
      .select()
      .from(orders)
      .where(
        and(
          eq(orders.buyerOrgId, auth.user.orgId),
          eq(orders.idempotencyKey, idempotencyKey),
        ),
      )
      .limit(1);
    if (existing[0]) {
      return jsonOk({ order: toJsonSafe(existing[0]), duplicate: true }, { requestId });
    }

    const currency: 'ETB' | 'USD' = body.lane === 'A_LOCAL_ETB' ? 'ETB' : 'USD';

    // SEC-01 / F-07: Strict lane -> provider allowlist before touching order state
    if (body.provider === 'stripe') {
      assertStripeAllowedForLane(body.lane, currency);
    }
    if (body.lane === 'B2_GREEN_LOT' && body.provider !== 'bank_wire') {
      throw new AppError(
        'STRIPE_BLOCKED_FOR_GREEN_LOT',
        422,
        'Lane B2 green coffee lots require bank_wire (Wire/CAD/LC) settlement.',
      );
    }
    if (body.lane === 'A_LOCAL_ETB' && !['chapa', 'telebirr', 'bank_wire'].includes(body.provider)) {
      throw new AppError(
        'STRIPE_CURRENCY_LANE_MISMATCH',
        422,
        'Lane A ETB orders require chapa, telebirr, or bank_wire.',
      );
    }
    if (body.lane.startsWith('B1_') && body.provider !== 'stripe') {
      throw new AppError(
        'STRIPE_CURRENCY_LANE_MISMATCH',
        422,
        'Lane B1 USD sample/dossier orders require the stripe settlement lane.',
      );
    }

    const created = await db.transaction(async (tx) => {
      // Check latest FX quote freshness for cross-currency/reference snapshot
      let fxQuoteId: string | null = null;
      let fxRateMicrosSnapshot: bigint | null = null;

      const latestFxRows = await tx
        .select()
        .from(fxQuotes)
        .orderBy(desc(fxQuotes.fetchedAt))
        .limit(1);
      const latestFx = latestFxRows[0];

      if (body.fxQuoteId) {
        const [selectedFx] = await tx
          .select()
          .from(fxQuotes)
          .where(eq(fxQuotes.id, body.fxQuoteId))
          .limit(1);
        if (!selectedFx || !latestFx) {
          throw new AppError('STALE_FX', 409, 'Referenced FX quote unavailable');
        }
        assertFreshFxQuote(
          {
            id: selectedFx.id,
            buyRateMicros: selectedFx.buyRateMicros,
            sellRateMicros: selectedFx.sellRateMicros,
            anchorRateMicros: selectedFx.anchorRateMicros,
            fetchedAt: selectedFx.fetchedAt,
            expiresAt: selectedFx.expiresAt,
          },
          latestFx.sellRateMicros,
        );
        fxQuoteId = selectedFx.id;
        fxRateMicrosSnapshot = selectedFx.sellRateMicros;
      } else if (latestFx && body.lane === 'B2_GREEN_LOT') {
        assertFreshFxQuote(
          {
            id: latestFx.id,
            buyRateMicros: latestFx.buyRateMicros,
            sellRateMicros: latestFx.sellRateMicros,
            anchorRateMicros: latestFx.anchorRateMicros,
            fetchedAt: latestFx.fetchedAt,
            expiresAt: latestFx.expiresAt,
          },
          latestFx.sellRateMicros,
        );
        fxQuoteId = latestFx.id;
        fxRateMicrosSnapshot = latestFx.sellRateMicros;
      }

      // Authoritative DB pricing recompute (SEC-05: ignore client prices; batched inArray avoids N+1)
      const uniqueLotIds = Array.from(new Set(body.items.map((i) => i.lotId)));
      const fetchedLots = await tx
        .select()
        .from(coffeeLots)
        .where(and(inArray(coffeeLots.id, uniqueLotIds), eq(coffeeLots.status, 'PUBLISHED')));
      const lotsById = new Map(fetchedLots.map((l) => [l.id, l]));

      let sellerOrgId: string | null = null;
      let greenBagCount = 0;
      const resolvedItems: Array<{
        lotId: string;
        itemType: 'ROASTED_KG' | 'GREEN_BAG' | 'SAMPLE_BOX' | 'EUDR_DOSSIER';
        titleSnapshot: string;
        quantity: number;
        unitPriceMinor: bigint;
        lineTotalMinor: bigint;
      }> = [];

      for (const reqItem of body.items) {
        const lot = lotsById.get(reqItem.lotId);
        if (!lot) {
          throw new AppError('NOT_FOUND', 404, 'Referenced published coffee lot not found');
        }
        // F-07: Prevent self-orders between identical buyer and seller orgs
        if (lot.orgId === auth.user.orgId) {
          throw new AppError('VALIDATION_ERROR', 422, 'Buyer organization cannot order its own lot');
        }
        if (sellerOrgId === null) {
          sellerOrgId = lot.orgId;
        } else if (sellerOrgId !== lot.orgId) {
          throw new AppError(
            'VALIDATION_ERROR',
            422,
            'All line items in a single order must belong to the same exporter organization',
          );
        }

        let unitPriceMinor: bigint;
        if (reqItem.itemType === 'ROASTED_KG' && body.lane === 'A_LOCAL_ETB') {
          if (reqItem.quantity > lot.stockRoastedKg) {
            throw new AppError('VALIDATION_ERROR', 422, `Insufficient roasted stock for ${lot.title}`);
          }
          unitPriceMinor = lot.roastedEtbPerKgMinor;
        } else if (reqItem.itemType === 'GREEN_BAG' && body.lane === 'B2_GREEN_LOT') {
          if (reqItem.quantity > lot.stockBags) {
            throw new AppError('VALIDATION_ERROR', 422, `Insufficient green bags in stock for ${lot.title}`);
          }
          unitPriceMinor = lot.fobUsdPerKgMinor * BigInt(lot.bagWeightKg);
          greenBagCount += reqItem.quantity;
        } else if (reqItem.itemType === 'SAMPLE_BOX' && body.lane === 'B1_SAMPLE_USD') {
          unitPriceMinor = lot.sampleBoxUsdMinor;
        } else if (reqItem.itemType === 'EUDR_DOSSIER' && body.lane === 'B1_EUDR_USD') {
          unitPriceMinor = lot.eudrDossierUsdMinor;
        } else {
          throw new AppError(
            'VALIDATION_ERROR',
            422,
            `Item type ${reqItem.itemType} does not match lane ${body.lane}`,
          );
        }

        resolvedItems.push({
          lotId: lot.id,
          itemType: reqItem.itemType,
          titleSnapshot: lot.title,
          quantity: reqItem.quantity,
          unitPriceMinor,
          lineTotalMinor: unitPriceMinor * BigInt(reqItem.quantity),
        });
      }

      const [buyerOrg] = await tx
        .select({ pricingTier: organizations.pricingTier })
        .from(organizations)
        .where(eq(organizations.id, auth.user.orgId))
        .limit(1);

      const tier = buyerOrg?.pricingTier ?? auth.user.pricingTier;
      const chapaFeeBps = BigInt(process.env.CHAPA_FEE_BPS ?? '250');
      const telebirrFeeBps = BigInt(process.env.TELEBIRR_FEE_BPS ?? '65');

      const totals = computeOrderTotals({
        lane: body.lane,
        currency,
        provider: body.provider,
        pricingTier: tier,
        feePayer: body.feePayer,
        greenBagCount,
        chapaFeeBps,
        telebirrFeeBps,
        items: resolvedItems.map((i) => ({
          quantity: i.quantity,
          unitPriceMinor: i.unitPriceMinor,
        })),
      });

      const orderNumber = `KF-${new Date().getUTCFullYear()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;

      const [order] = await tx
        .insert(orders)
        .values({
          orderNumber,
          buyerOrgId: auth.user.orgId,
          sellerOrgId: sellerOrgId!,
          createdByUserId: auth.user.id,
          lane: body.lane,
          currency,
          status: 'draft',
          subtotalMinor: totals.subtotalMinor,
          platformFeeMinor: totals.platformFeeMinor,
          pspFeeMinor: totals.pspFeeMinor,
          feePayer: body.feePayer,
          totalMinor: totals.totalMinor,
          pricingTierSnapshot: tier,
          fxQuoteId,
          fxRateMicrosSnapshot,
          idempotencyKey,
          notes: body.notes ?? null,
        })
        .returning();

      await tx.insert(orderItems).values(
        resolvedItems.map((i) => ({
          orderId: order!.id,
          lotId: i.lotId,
          itemType: i.itemType,
          titleSnapshot: i.titleSnapshot,
          quantity: i.quantity,
          unitPriceMinor: i.unitPriceMinor,
          lineTotalMinor: i.lineTotalMinor,
          currency,
        })),
      );

      await enqueueOutboxEvent(tx, {
        topic: 'posthog.capture',
        dedupeKey: `posthog:checkout_started:${order!.id}`,
        payload: {
          event: 'checkout_started',
          distinctId: auth.user.orgId,
          properties: { lane: body.lane, currency, feePayer: body.feePayer },
        },
      });

      return { order: order!, items: resolvedItems, totals };
    });

    return jsonOk(
      {
        order: toJsonSafe(created.order),
        items: toJsonSafe(created.items),
        totals: toJsonSafe(created.totals),
      },
      { status: 201, requestId },
    );
  } catch (err) {
    return jsonError(err, requestId, '/api/orders');
  }
}
