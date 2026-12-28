import crypto from 'node:crypto';
import { and, desc, eq } from 'drizzle-orm';
import { z } from 'zod';
import {
  auditLogs,
  bankWireProofs,
  ledgerEntries,
  orders,
  organizations,
  paymentIntents,
} from '@/db/schema';
import { ensureSeededDb } from '@/lib/queries/catalog';
import { requireAuth, requireRole } from '@/lib/auth/guards';
import { AppError } from '@/lib/domain/errors';
import {
  buildPlatformArJournal,
  buildSettlementJournal,
  buildWireNbeMemoJournal,
} from '@/lib/domain/ledger';
import { assertCsrfOrigin } from '@/lib/security/csrf';
import { getRequestId, jsonError, jsonOk, parseStrictJsonBody, toJsonSafe } from '@/lib/security/http';
import { enforceRateLimit, RATE_LIMITS } from '@/lib/security/ratelimit';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const WireVerifySchema = z
  .object({
    decision: z.enum(['APPROVE', 'REJECT']),
    rejectionReason: z.string().min(4).max(300).optional(),
    nbeConversionRateMicros: z.string().regex(/^[1-9]\d*$/).optional(),
    fxd042026HedgeRef: z.string().min(3).max(80).optional(),
    bankCreditValueDate: z.string().datetime().optional(),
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
    // SEC-10: Only OPS_ADMIN can approve bank wires into verified_paid
    requireRole(auth, ['OPS_ADMIN']);
    await enforceRateLimit('mutation', auth.user.orgId, RATE_LIMITS.mutation.limit, RATE_LIMITS.mutation.windowSec);
    const { id } = await context.params;
    if (!UUID_REGEX.test(id)) throw new AppError('NOT_FOUND', 404, 'Order not found');

    const body = WireVerifySchema.parse(await parseStrictJsonBody(req));

    const result = await db.transaction(async (tx) => {
      const [order] = await tx.select().from(orders).where(eq(orders.id, id)).limit(1);
      if (!order) throw new AppError('NOT_FOUND', 404, 'Order not found');
      if (order.status !== 'awaiting_bank_confirm') {
        throw new AppError(
          'ILLEGAL_STATE_TRANSITION',
          409,
          `Order is ${order.status}, expected awaiting_bank_confirm`,
        );
      }

      const [proof] = await tx
        .select()
        .from(bankWireProofs)
        .where(eq(bankWireProofs.orderId, order.id))
        .orderBy(desc(bankWireProofs.createdAt))
        .limit(1);
      if (!proof) throw new AppError('NOT_FOUND', 404, 'No wire proof submitted for this order');

      if (body.decision === 'REJECT') {
        const [updatedProof] = await tx
          .update(bankWireProofs)
          .set({
            verificationStatus: 'REJECTED',
            verifiedByOpsUserId: auth.user.id,
            verifiedAt: new Date(),
            rejectionReason: body.rejectionReason ?? 'Bank credit not confirmed',
          })
          .where(eq(bankWireProofs.id, proof.id))
          .returning();
        await tx.insert(auditLogs).values({
          actorUserId: auth.user.id,
          actorOrgId: auth.user.orgId,
          action: 'WIRE_PROOF_REJECTED',
          entityType: 'order',
          entityId: order.id,
          requestId,
          afterJson: { decision: 'REJECT', proofId: proof.id },
        });
        return { orderStatus: order.status, wireProof: updatedProof };
      }

      // F-06: Optimistic concurrency guard prevents concurrent double-verification/AR double-posting.
      const locked = await tx
        .update(orders)
        .set({ status: 'verified_paid', version: order.version + 1, updatedAt: new Date() })
        .where(
          and(
            eq(orders.id, order.id),
            eq(orders.version, order.version),
            eq(orders.status, 'awaiting_bank_confirm'),
          ),
        )
        .returning();
      if (locked.length === 0) {
        throw new AppError(
          'ILLEGAL_STATE_TRANSITION',
          409,
          'Order state changed concurrently; reload and retry',
        );
      }

      const [platformOrg] = await tx
        .select({ id: organizations.id })
        .from(organizations)
        .where(eq(organizations.orgType, 'PLATFORM_OPS'))
        .limit(1);
      if (!platformOrg) throw new AppError('INTERNAL_ERROR', 500, 'Platform org missing');

      let retainedUsdMinor: bigint | null = null;
      let convertedUsdMinor: bigint | null = null;
      let rateMicros: bigint | null = null;
      let etbCreditedMinor: bigint | null = null;

      if (order.lane === 'B2_GREEN_LOT' && order.currency === 'USD') {
        rateMicros = body.nbeConversionRateMicros
          ? BigInt(body.nbeConversionRateMicros)
          : order.fxRateMicrosSnapshot ?? 164_690_000n;

        const memoJournal = buildWireNbeMemoJournal({
          sellerOrgId: order.sellerOrgId,
          wireAmountUsdMinor: order.totalMinor,
          orderNumber: order.orderNumber,
        });
        retainedUsdMinor = memoJournal.retainedUsdMinor;
        convertedUsdMinor = memoJournal.convertedUsdMinor;
        etbCreditedMinor =
          (memoJournal.convertedUsdMinor * rateMicros + 500_000n) / 1_000_000n;

        const memoJournalId = crypto.randomUUID();
        await tx.insert(ledgerEntries).values(
          memoJournal.lines.map((l) => ({
            ...l,
            journalId: memoJournalId,
            orderId: order.id,
            paymentIntentId: proof.paymentIntentId,
          })),
        );

        const arLines = buildPlatformArJournal({
          currency: 'USD',
          platformOrgId: platformOrg.id,
          platformFeeMinor: order.platformFeeMinor,
          orderNumber: order.orderNumber,
        });
        if (arLines.length > 0) {
          const arJournalId = crypto.randomUUID();
          await tx.insert(ledgerEntries).values(
            arLines.map((l) => ({
              ...l,
              journalId: arJournalId,
              orderId: order.id,
              paymentIntentId: proof.paymentIntentId,
            })),
          );
        }
      } else {
        // F-06: Lane A local ETB bank transfer posts ETB settlement journal (zero USD NBE 50/50 memo).
        const settlementLines = buildSettlementJournal({
          currency: 'ETB',
          sellerOrgId: order.sellerOrgId,
          platformOrgId: platformOrg.id,
          totalChargedMinor: order.totalMinor,
          platformFeeMinor: order.platformFeeMinor,
          pspFeeMinor: 0n,
          merchantNetMinor: order.subtotalMinor - order.platformFeeMinor,
          orderNumber: order.orderNumber,
        });
        const settleJournalId = crypto.randomUUID();
        await tx.insert(ledgerEntries).values(
          settlementLines.map((l) => ({
            ...l,
            journalId: settleJournalId,
            orderId: order.id,
            paymentIntentId: proof.paymentIntentId,
          })),
        );
      }

      const [updatedProof] = await tx
        .update(bankWireProofs)
        .set({
          verificationStatus: 'VERIFIED',
          verifiedByOpsUserId: auth.user.id,
          verifiedAt: new Date(),
          nbeFxRetainedUsdMinor: retainedUsdMinor,
          nbeEtbConvertedUsdMinor: convertedUsdMinor,
          nbeConversionRateMicros: rateMicros,
          nbeEtbCreditedMinor: etbCreditedMinor,
          fxd042026HedgeRef: order.lane === 'B2_GREEN_LOT' ? body.fxd042026HedgeRef ?? null : null,
          bankCreditValueDate: body.bankCreditValueDate
            ? new Date(body.bankCreditValueDate)
            : new Date(),
        })
        .where(eq(bankWireProofs.id, proof.id))
        .returning();

      await tx
        .update(paymentIntents)
        .set({ status: 'succeeded', rawProviderStatus: 'VERIFIED_PAID', updatedAt: new Date() })
        .where(eq(paymentIntents.id, proof.paymentIntentId));

      await tx.insert(auditLogs).values({
        actorUserId: auth.user.id,
        actorOrgId: auth.user.orgId,
        action: 'WIRE_VERIFIED_PAID',
        entityType: 'order',
        entityId: order.id,
        requestId,
        beforeJson: { status: order.status },
        afterJson: {
          status: 'verified_paid',
          lane: order.lane,
          currency: order.currency,
          retainedUsdMinor: retainedUsdMinor?.toString() ?? null,
          convertedUsdMinor: convertedUsdMinor?.toString() ?? null,
          hedgeRef: order.lane === 'B2_GREEN_LOT' ? body.fxd042026HedgeRef ?? null : null,
        },
      });

      return { orderStatus: 'verified_paid', wireProof: updatedProof };
    });

    return jsonOk(toJsonSafe(result), { requestId });
  } catch (err) {
    return jsonError(err, requestId, '/api/orders/[id]/wire-verify');
  }
}
