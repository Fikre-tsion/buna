import crypto from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import type { OrderStatus } from '@/lib/contracts';
import type { AppDatabase, DbTransaction } from '@/db/client';
import {
  auditLogs,
  ledgerEntries,
  orders,
  organizations,
  outboxEvents,
  paymentIntents,
  webhookEvents,
} from '@/db/schema';
import type { PaymentRailAdapter } from '@/lib/payments/adapter';
import { AppError } from './errors';
import { buildSettlementJournal } from './ledger';

export const ALLOWED_ORDER_TRANSITIONS: Record<OrderStatus, ReadonlyArray<OrderStatus>> = {
  draft: ['pending_payment', 'awaiting_bank_confirm', 'cancelled'],
  pending_payment: ['verified_paid', 'quarantined_mismatch', 'cancelled'],
  awaiting_bank_confirm: ['verified_paid', 'quarantined_mismatch', 'cancelled'],
  quarantined_mismatch: ['verified_paid', 'cancelled'],
  verified_paid: ['fulfilling', 'refunded', 'disputed'],
  fulfilling: ['fulfilled', 'disputed', 'refunded'],
  disputed: ['verified_paid', 'refunded'],
  fulfilled: [],
  cancelled: [],
  refunded: [],
};

export function canTransitionOrder(from: OrderStatus, to: OrderStatus): boolean {
  return ALLOWED_ORDER_TRANSITIONS[from].includes(to);
}

export function assertMonotonicTransition(from: OrderStatus, to: OrderStatus): void {
  if (!canTransitionOrder(from, to)) {
    throw new AppError(
      'ILLEGAL_STATE_TRANSITION',
      409,
      `Illegal order transition: ${from} -> ${to}`,
    );
  }
}

export type WebhookProcessOutcome =
  | { kind: 'processed'; orderId: string; status: OrderStatus; duplicate: false }
  | { kind: 'duplicate'; providerEventId: string; duplicate: true }
  | { kind: 'quarantined'; orderId: string; reason: string }
  | { kind: 'illegal_regression'; orderId: string; from: OrderStatus; attempted: string };

async function getPlatformOrgId(tx: DbTransaction): Promise<string> {
  const rows = await tx
    .select({ id: organizations.id })
    .from(organizations)
    .where(eq(organizations.orgType, 'PLATFORM_OPS'))
    .limit(1);
  if (!rows[0]) {
    throw new AppError('INTERNAL_ERROR', 500, 'Platform ops organization missing');
  }
  return rows[0].id;
}

export async function processWebhookEvent(
  db: AppDatabase,
  adapter: PaymentRailAdapter,
  rawBody: Buffer,
  headers: Headers,
  options?: { requestId?: string; skipS2SForStripe?: boolean },
): Promise<WebhookProcessOutcome> {
  // 1. Cryptographic signature verification BEFORE any DB writes (SEC-02)
  const verifiedEvent = await adapter.verifyWebhook(rawBody, headers);
  const requestId = options?.requestId ?? crypto.randomUUID();

  // 2. For Chapa/Telebirr, run S2S verification BEFORE committing settlement (SEC-04)
  // Done outside DB TX so network latency never holds DB row locks.
  let s2sResult: Awaited<ReturnType<PaymentRailAdapter['verifyTransactionS2S']>> | null = null;
  if (
    (adapter.provider === 'chapa' || adapter.provider === 'telebirr') &&
    verifiedEvent.status === 'succeeded'
  ) {
    s2sResult = await adapter.verifyTransactionS2S(verifiedEvent.providerTxRef);
  }

  return db.transaction(async (tx) => {
    // 3. Idempotency claim: UNIQUE(provider, provider_event_id)
    const insertedEvent = await tx
      .insert(webhookEvents)
      .values({
        provider: verifiedEvent.provider,
        providerEventId: verifiedEvent.providerEventId,
        eventType: verifiedEvent.eventType,
        signatureValid: true,
        payloadSha256: verifiedEvent.payloadSha256,
        rawPayload: verifiedEvent.rawPayload,
        processingStatus: 'received',
      })
      .onConflictDoNothing({
        target: [webhookEvents.provider, webhookEvents.providerEventId],
      })
      .returning({ id: webhookEvents.id });

    if (insertedEvent.length === 0) {
      return {
        kind: 'duplicate',
        providerEventId: verifiedEvent.providerEventId,
        duplicate: true,
      };
    }
    const webhookEventId = insertedEvent[0]!.id;

    // 4. Locate matching payment intent & order
    const found = await tx
      .select({
        intent: paymentIntents,
        order: orders,
      })
      .from(paymentIntents)
      .innerJoin(orders, eq(paymentIntents.orderId, orders.id))
      .where(
        and(
          eq(paymentIntents.provider, verifiedEvent.provider),
          eq(paymentIntents.providerTxRef, verifiedEvent.providerTxRef),
        ),
      )
      .limit(1);

    const record = found[0];
    if (!record) {
      await tx
        .update(webhookEvents)
        .set({
          processingStatus: 'failed',
          errorCode: 'INTENT_NOT_FOUND',
          processedAt: new Date(),
        })
        .where(eq(webhookEvents.id, webhookEventId));
      throw new AppError('NOT_FOUND', 404, 'Matching payment intent not found');
    }

    const { intent, order } = record;
    const currentStatus = order.status as OrderStatus;

    // 5. Monotonic guard: never regress verified_paid / fulfilling / fulfilled on late failed webhook
    if (
      verifiedEvent.status === 'failed' &&
      ['verified_paid', 'fulfilling', 'fulfilled', 'disputed'].includes(currentStatus)
    ) {
      await tx
        .update(webhookEvents)
        .set({
          processingStatus: 'failed',
          errorCode: 'ILLEGAL_STATE_TRANSITION',
          processedAt: new Date(),
        })
        .where(eq(webhookEvents.id, webhookEventId));
      return {
        kind: 'illegal_regression',
        orderId: order.id,
        from: currentStatus,
        attempted: 'failed',
      };
    }

    // 6. Check S2S status & amount/currency equality (SEC-04, SEC-05)
    const amountMismatch =
      verifiedEvent.amountMinor !== intent.amountMinor ||
      verifiedEvent.currency !== intent.currency;
    const s2sMismatch =
      s2sResult !== null &&
      (!s2sResult.verified ||
        s2sResult.status !== 'succeeded' ||
        s2sResult.amountMinor !== intent.amountMinor ||
        s2sResult.currency !== intent.currency);

    if (verifiedEvent.status === 'succeeded' && (amountMismatch || s2sMismatch)) {
      const reason = amountMismatch ? 'WEBHOOK_AMOUNT_CURRENCY_MISMATCH' : 'S2S_VERIFY_MISMATCH';
      if (canTransitionOrder(currentStatus, 'quarantined_mismatch')) {
        await tx
          .update(orders)
          .set({
            status: 'quarantined_mismatch',
            version: order.version + 1,
            updatedAt: new Date(),
          })
          .where(eq(orders.id, order.id));
      }
      await tx
        .update(paymentIntents)
        .set({
          status: 'quarantined',
          rawProviderStatus: s2sResult?.rawProviderStatus ?? verifiedEvent.eventType,
          updatedAt: new Date(),
        })
        .where(eq(paymentIntents.id, intent.id));
      await tx
        .update(webhookEvents)
        .set({
          processingStatus: 'quarantined_mismatch',
          errorCode: reason,
          processedAt: new Date(),
        })
        .where(eq(webhookEvents.id, webhookEventId));
      await tx
        .insert(outboxEvents)
        .values({
          topic: 'webhook.alert',
          dedupeKey: `webhook-quarantine:${webhookEventId}`,
          payload: {
            reason,
            provider: verifiedEvent.provider,
            orderId: order.id,
            expectedMinor: intent.amountMinor.toString(),
            expectedCurrency: intent.currency,
            webhookMinor: verifiedEvent.amountMinor.toString(),
            webhookCurrency: verifiedEvent.currency,
            s2sMinor: s2sResult?.amountMinor.toString() ?? null,
          },
        })
        .onConflictDoNothing();
      await tx.insert(auditLogs).values({
        action: 'PAYMENT_QUARANTINED',
        entityType: 'order',
        entityId: order.id,
        requestId,
        afterJson: { reason, provider: verifiedEvent.provider },
      });
      return { kind: 'quarantined', orderId: order.id, reason };
    }

    // 7. Apply monotonic success transition + balanced double-entry ledger
    if (verifiedEvent.status === 'succeeded') {
      if (currentStatus === 'verified_paid' || currentStatus === 'fulfilling' || currentStatus === 'fulfilled') {
        await tx
          .update(webhookEvents)
          .set({ processingStatus: 'ignored_duplicate', processedAt: new Date() })
          .where(eq(webhookEvents.id, webhookEventId));
        return { kind: 'duplicate', providerEventId: verifiedEvent.providerEventId, duplicate: true };
      }

      if (!canTransitionOrder(currentStatus, 'verified_paid')) {
        await tx
          .update(webhookEvents)
          .set({
            processingStatus: 'failed',
            errorCode: 'ILLEGAL_STATE_TRANSITION',
            processedAt: new Date(),
          })
          .where(eq(webhookEvents.id, webhookEventId));
        return {
          kind: 'illegal_regression',
          orderId: order.id,
          from: currentStatus,
          attempted: 'verified_paid',
        };
      }

      const platformOrgId = await getPlatformOrgId(tx);
      const actualPspFee =
        s2sResult?.actualPspFeeMinor ??
        verifiedEvent.actualPspFeeMinor ??
        intent.estimatedPspFeeMinor;

      const merchantNetMinor =
        intent.feePayer === 'buyer'
          ? order.subtotalMinor - order.platformFeeMinor
          : order.subtotalMinor - order.platformFeeMinor - actualPspFee;

      const lines = buildSettlementJournal({
        currency: order.currency,
        sellerOrgId: order.sellerOrgId,
        platformOrgId,
        totalChargedMinor: intent.amountMinor,
        platformFeeMinor: order.platformFeeMinor,
        pspFeeMinor: actualPspFee,
        merchantNetMinor,
        orderNumber: order.orderNumber,
      });

      const lockedOrder = await tx
        .update(orders)
        .set({ status: 'verified_paid', version: order.version + 1, updatedAt: new Date() })
        .where(and(eq(orders.id, order.id), eq(orders.version, order.version)))
        .returning({ id: orders.id });
      if (lockedOrder.length === 0) {
        await tx
          .update(webhookEvents)
          .set({ processingStatus: 'ignored_duplicate', processedAt: new Date() })
          .where(eq(webhookEvents.id, webhookEventId));
        return { kind: 'duplicate', providerEventId: verifiedEvent.providerEventId, duplicate: true };
      }

      const journalId = crypto.randomUUID();
      await tx.insert(ledgerEntries).values(
        lines.map((l) => ({
          ...l,
          journalId,
          orderId: order.id,
          paymentIntentId: intent.id,
        })),
      );
      await tx
        .update(paymentIntents)
        .set({
          status: 'succeeded',
          actualPspFeeMinor: actualPspFee,
          rawProviderStatus: s2sResult?.rawProviderStatus ?? 'succeeded',
          updatedAt: new Date(),
        })
        .where(eq(paymentIntents.id, intent.id));
      await tx
        .update(webhookEvents)
        .set({ processingStatus: 'processed', processedAt: new Date() })
        .where(eq(webhookEvents.id, webhookEventId));
      await tx.insert(auditLogs).values({
        action: 'PAYMENT_VERIFIED_PAID',
        entityType: 'order',
        entityId: order.id,
        requestId,
        beforeJson: { status: currentStatus },
        afterJson: {
          status: 'verified_paid',
          provider: verifiedEvent.provider,
          journalId,
        },
      });

      if (order.lane === 'B1_SAMPLE_USD' || order.lane === 'B1_EUDR_USD') {
        await tx
          .insert(outboxEvents)
          .values({
            topic: 'posthog.capture',
            dedupeKey: `posthog:sample_paid:${order.id}`,
            payload: {
              event: 'sample_paid',
              distinctId: order.buyerOrgId,
              properties: { lane: order.lane, currency: order.currency },
            },
          })
          .onConflictDoNothing();
      }

      return {
        kind: 'processed',
        orderId: order.id,
        status: 'verified_paid',
        duplicate: false,
      };
    }

    // 8. Handle failed / refunded / disputed transitions
    if (verifiedEvent.status === 'failed') {
      await tx
        .update(paymentIntents)
        .set({ status: 'failed', rawProviderStatus: verifiedEvent.eventType, updatedAt: new Date() })
        .where(eq(paymentIntents.id, intent.id));
      await tx
        .update(webhookEvents)
        .set({ processingStatus: 'processed', processedAt: new Date() })
        .where(eq(webhookEvents.id, webhookEventId));
      return {
        kind: 'processed',
        orderId: order.id,
        status: currentStatus,
        duplicate: false,
      };
    }

    const nextOrderStatus: OrderStatus =
      verifiedEvent.status === 'refunded' ? 'refunded' : 'disputed';
    if (!canTransitionOrder(currentStatus, nextOrderStatus)) {
      await tx
        .update(webhookEvents)
        .set({
          processingStatus: 'failed',
          errorCode: 'ILLEGAL_STATE_TRANSITION',
          processedAt: new Date(),
        })
        .where(eq(webhookEvents.id, webhookEventId));
      return {
        kind: 'illegal_regression',
        orderId: order.id,
        from: currentStatus,
        attempted: nextOrderStatus,
      };
    }

    await tx
      .update(orders)
      .set({ status: nextOrderStatus, version: order.version + 1, updatedAt: new Date() })
      .where(eq(orders.id, order.id));
    await tx
      .update(paymentIntents)
      .set({ status: nextOrderStatus, rawProviderStatus: verifiedEvent.eventType, updatedAt: new Date() })
      .where(eq(paymentIntents.id, intent.id));
    await tx
      .update(webhookEvents)
      .set({ processingStatus: 'processed', processedAt: new Date() })
      .where(eq(webhookEvents.id, webhookEventId));

    return {
      kind: 'processed',
      orderId: order.id,
      status: nextOrderStatus,
      duplicate: false,
    };
  });
}
