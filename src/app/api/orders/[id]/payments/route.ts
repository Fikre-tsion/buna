import crypto from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import { orders, paymentIntents } from '@/db/schema';
import { ensureSeededDb } from '@/lib/queries/catalog';
import { requireAnyOrgScope, requireAuth } from '@/lib/auth/guards';
import { AppError } from '@/lib/domain/errors';
import { canTransitionOrder } from '@/lib/domain/webhook-processor';
import { generateWireReference } from '@/lib/payments/bank-wire';
import { getPaymentAdapter } from '@/lib/payments/registry';
import { assertStripeAllowedForLane } from '@/lib/payments/stripe';
import { assertCsrfOrigin } from '@/lib/security/csrf';
import { getRequestId, jsonError, jsonOk, parseStrictJsonBody, toJsonSafe } from '@/lib/security/http';
import { enforceRateLimit, RATE_LIMITS } from '@/lib/security/ratelimit';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const InitiatePaymentSchema = z
  .object({
    provider: z.enum(['chapa', 'telebirr', 'stripe', 'bank_wire']),
  })
  .strict();

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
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

    const { id } = await context.params;
    if (!UUID_REGEX.test(id)) throw new AppError('NOT_FOUND', 404, 'Order not found');

    const [order] = await db.select().from(orders).where(eq(orders.id, id)).limit(1);
    if (!order) throw new AppError('NOT_FOUND', 404, 'Order not found');
    requireAnyOrgScope(auth, [order.buyerOrgId], { allowNotFoundMask: true });

    const body = InitiatePaymentSchema.parse(await parseStrictJsonBody(req));

    // SEC-01: Hard server-side Stripe flag + B2 green-lot block
    if (body.provider === 'stripe') {
      assertStripeAllowedForLane(order.lane, order.currency);
    }
    if (order.lane === 'B2_GREEN_LOT' && body.provider !== 'bank_wire') {
      throw new AppError(
        'STRIPE_BLOCKED_FOR_GREEN_LOT',
        422,
        'Green coffee lots (Lane B2) require bank_wire settlement.',
      );
    }

    // Idempotent replay
    const existingIntent = await db
      .select()
      .from(paymentIntents)
      .where(
        and(
          eq(paymentIntents.orderId, order.id),
          eq(paymentIntents.idempotencyKey, idempotencyKey),
        ),
      )
      .limit(1);
    if (existingIntent[0]) {
      return jsonOk(
        { paymentIntent: toJsonSafe(existingIntent[0]), duplicate: true },
        { requestId },
      );
    }

    const nextStatus = body.provider === 'bank_wire' ? 'awaiting_bank_confirm' : 'pending_payment';
    if (order.status !== nextStatus && !canTransitionOrder(order.status, nextStatus)) {
      throw new AppError(
        'ILLEGAL_STATE_TRANSITION',
        409,
        `Cannot initiate payment while order is ${order.status}`,
      );
    }

    const providerTxRef =
      body.provider === 'bank_wire'
        ? generateWireReference()
        : `kf-${body.provider}-${crypto.randomBytes(6).toString('hex')}`;

    const appOrigin = (process.env.NEXT_PUBLIC_APP_URL ?? 'http://localhost:3000').replace(/\/$/, '');
    const adapter = getPaymentAdapter(body.provider);
    const nameParts = auth.user.fullName.trim().split(/\s+/);

    const initResult = await adapter.initiate({
      orderId: order.id,
      orderNumber: order.orderNumber,
      lane: order.lane,
      providerTxRef,
      amountMinor: order.totalMinor,
      currency: order.currency,
      idempotencyKey,
      customer: {
        email: auth.user.email,
        firstName: nameParts[0] ?? 'Buyer',
        lastName: nameParts.slice(1).join(' ') || 'Org',
      },
      returnUrl: `${appOrigin}/orders?order=${encodeURIComponent(order.orderNumber)}`,
      webhookUrl: `${appOrigin}/api/webhooks/${body.provider}`,
      title: `KaffaFlow ${order.orderNumber}`,
      description: `Order ${order.orderNumber} (${order.lane})`,
    });

    const createdIntent = await db.transaction(async (tx) => {
      const [pi] = await tx
        .insert(paymentIntents)
        .values({
          orderId: order.id,
          lane: order.lane,
          provider: body.provider,
          providerTxRef: initResult.providerTxRef,
          providerPaymentId: initResult.providerPaymentId,
          checkoutUrl: initResult.checkoutUrl,
          amountMinor: order.totalMinor,
          currency: order.currency,
          status: initResult.checkoutUrl ? 'redirect_ready' : 'pending',
          idempotencyKey,
          feePayer: order.feePayer,
          estimatedPspFeeMinor: order.pspFeeMinor,
          expiresAt: initResult.expiresAt,
        })
        .returning();

      if (order.status !== nextStatus) {
        await tx
          .update(orders)
          .set({ status: nextStatus, version: order.version + 1, updatedAt: new Date() })
          .where(eq(orders.id, order.id));
      }
      return pi!;
    });

    return jsonOk(
      {
        paymentIntent: toJsonSafe(createdIntent),
        orderStatus: nextStatus,
        checkoutUrl: initResult.checkoutUrl,
        wireInstructions: initResult.wireInstructions ?? null,
      },
      { status: 201, requestId },
    );
  } catch (err) {
    return jsonError(err, requestId, '/api/orders/[id]/payments');
  }
}
