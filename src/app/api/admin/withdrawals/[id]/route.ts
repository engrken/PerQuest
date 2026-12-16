import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAdmin } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { recordLedger, setLedgerStatus } from "@/lib/ledger";
import { handleAuthError, rejectCrossOrigin } from "@/lib/http";
import { LedgerStatus, LedgerType, Prisma } from "@/generated/prisma/client";

export const runtime = "nodejs";
const schema = z.object({ action: z.enum(["APPROVE", "REJECT", "MARK_PAID"]), note: z.string().trim().max(500).optional() });
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const blocked = rejectCrossOrigin(request); if (blocked) return blocked;
  try {
    const admin = await requireAdmin();
    const { id } = await context.params;
    const parsed = schema.safeParse(await request.json());
    if (!parsed.success) return NextResponse.json({ error: "Invalid review action." }, { status: 422 });
    const { action, note } = parsed.data;
    const updated = await prisma.$transaction(async tx => {
      const payout = await tx.withdrawalRequest.findUniqueOrThrow({ where: { id } });
      if (action === "APPROVE") {
        if (payout.status !== "PENDING") throw new Error("INVALID_STATE");
        return tx.withdrawalRequest.update({ where: { id }, data: { status: "APPROVED", reviewedById: admin.id, reviewNote: note } });
      }
      if (action === "MARK_PAID") {
        if (payout.status !== "APPROVED") throw new Error("INVALID_STATE");
        await setLedgerStatus(tx, payout.ledgerEntryId, LedgerStatus.COMPLETED, note ?? "Payout marked paid by administrator", admin.id);
        return tx.withdrawalRequest.update({ where: { id }, data: { status: "PAID", paidAt: new Date(), reviewedById: admin.id, reviewNote: note } });
      }
      if (!["PENDING", "APPROVED"].includes(payout.status)) throw new Error("INVALID_STATE");
      await setLedgerStatus(tx, payout.ledgerEntryId, LedgerStatus.REJECTED, note ?? "Withdrawal rejected", admin.id);
      await recordLedger(tx, { userId: payout.userId, type: LedgerType.WITHDRAWAL_REVERSAL, amountCents: payout.amountCents, idempotencyKey: `withdrawal-reversal:${id}`, status: LedgerStatus.COMPLETED, metadata: { withdrawalId: id, reason: note ?? "Rejected" }, actorId: admin.id });
      return tx.withdrawalRequest.update({ where: { id }, data: { status: "REJECTED", reviewedById: admin.id, reviewNote: note } });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    return NextResponse.json({ ok: true, withdrawal: { id: updated.id, status: updated.status } });
  } catch (error) {
    if (error instanceof Error && error.message === "INVALID_STATE") return NextResponse.json({ error: "This request has already been reviewed or cannot move to that state." }, { status: 409 });
    return handleAuthError(error);
  }
}
