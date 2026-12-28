import { and, desc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { auditLogs, bankWireProofs, orders, paymentIntents } from '@/db/schema';
import { ensureSeededDb } from '@/lib/queries/catalog';
import { requireAnyOrgScope, requireAuth } from '@/lib/auth/guards';
import { AppError } from '@/lib/domain/errors';
import { enqueueOutboxEvent } from '@/lib/events/outbox';
import { assertCsrfOrigin } from '@/lib/security/csrf';
import { getRequestId, jsonError, jsonOk, parseStrictJsonBody, toJsonSafe } from '@/lib/security/http';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * SEC-10 & Board Decision: Metadata-only wire proof submission in MVP.
 * Zero binary/multipart arbitrary file uploads allowed.
 */
const WireProofMetadataSchema = z
  .object({
    settlementMethod: z.enum(['WIRE', 'CAD', 'LC']),
    buyerBankName: z.string().min(2).max(120),
    swiftMt103Ref: z.string().min(4).max(80),
    beneficiaryBankEt: z.string().min(2).max(160),
    bankCreditValueDate: z.string().datetime(),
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
    const { id } = await context.params;
    if (!UUID_REGEX.test(id)) throw new AppError('NOT_FOUND', 404, 'Order not found');

    const [order] = await db.select().from(orders).where(eq(orders.id, id)).limit(1);
    if (!order) throw new AppError('NOT_FOUND', 404, 'Order not found');
    requireAnyOrgScope(auth, [order.buyerOrgId, order.sellerOrgId], { allowNotFoundMask: true });

    if (order.status !== 'awaiting_bank_confirm') {
      throw new AppError(
        'ILLEGAL_STATE_TRANSITION',
        409,
        'Wire proof metadata can only be submitted for orders awaiting bank confirmation',
      );
    }

    const body = WireProofMetadataSchema.parse(await parseStrictJsonBody(req));

    const [intent] = await db
      .select()
      .from(paymentIntents)
      .where(and(eq(paymentIntents.orderId, order.id), eq(paymentIntents.provider, 'bank_wire')))
      .orderBy(desc(paymentIntents.createdAt))
      .limit(1);
    if (!intent) {
      throw new AppError('NOT_FOUND', 404, 'Bank wire payment intent not found for order');
    }

    const proof = await db.transaction(async (tx) => {
      const [created] = await tx
        .insert(bankWireProofs)
        .values({
          orderId: order.id,
          paymentIntentId: intent.id,
          wireReference: intent.providerTxRef,
          settlementMethod: body.settlementMethod,
          buyerBankName: body.buyerBankName.trim(),
          swiftMt103Ref: body.swiftMt103Ref.trim(),
          beneficiaryBankEt: body.beneficiaryBankEt.trim(),
          bankCreditValueDate: new Date(body.bankCreditValueDate),
          submittedByUserId: auth.user.id,
          verificationStatus: 'PENDING',
        })
        .returning();

      await tx.insert(auditLogs).values({
        actorUserId: auth.user.id,
        actorOrgId: auth.user.orgId,
        action: 'WIRE_PROOF_METADATA_SUBMITTED',
        entityType: 'order',
        entityId: order.id,
        requestId,
        afterJson: {
          wireReference: intent.providerTxRef,
          settlementMethod: body.settlementMethod,
          verificationStatus: 'PENDING',
        },
      });

      await enqueueOutboxEvent(tx, {
        topic: 'posthog.capture',
        dedupeKey: `posthog:wire_proof_uploaded:${created!.id}`,
        payload: {
          event: 'wire_proof_uploaded',
          distinctId: auth.user.orgId,
          properties: { lane: order.lane, currency: order.currency },
        },
      });

      return created!;
    });

    // Order strictly stays `awaiting_bank_confirm` until OPS_ADMIN verifies bank credit
    return jsonOk(
      { wireProof: toJsonSafe(proof), orderStatus: order.status },
      { status: 201, requestId },
    );
  } catch (err) {
    return jsonError(err, requestId, '/api/orders/[id]/wire-proof');
  }
}
