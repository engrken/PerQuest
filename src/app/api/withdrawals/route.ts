import { NextResponse } from "next/server";
import { z } from "zod";
import { currentUser } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { encryptPayoutDetails } from "@/lib/security";
import { getConfig } from "@/lib/config";
import { LedgerStatus, LedgerType, Prisma } from "@/generated/prisma/client";
import { isStreakActive } from "@/lib/security";
import { rejectCrossOrigin } from "@/lib/http";
import { consumeRateLimit } from "@/lib/rate-limit";

export const runtime = "nodejs";
const schema = z.object({
  amountCents: z.number().int().positive().max(5_000_000),
  method: z.enum(["GCASH", "MAYA", "BANK"]),
  recipientName: z.string().trim().min(2).max(100),
  accountNumber: z.string().trim().min(5).max(80),
  bankName: z.string().trim().max(80).optional()
});
export async function POST(request: Request) {
  const blocked = rejectCrossOrigin(request); if (blocked) return blocked;
  try {
    const user = await currentUser();
    if (!user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
    if (!user.verifiedAt) return NextResponse.json({ error: "Verify your email before withdrawing." }, { status: 403 });
    if (!(await consumeRateLimit(`withdrawal:${user.id}`, 3, 24 * 60 * 60 * 1000))) return NextResponse.json({ error: "You have reached the daily withdrawal request limit." }, { status: 429 });
    const parsed = schema.safeParse(await request.json());
    if (!parsed.success) return NextResponse.json({ error: "Check your payout details and amount." }, { status: 422 });
    const input = parsed.data;
    const config = await getConfig();
    const amount = BigInt(input.amountCents);
    if (amount < BigInt(config.minimumWithdrawalCents)) return NextResponse.json({ error: "The request is below the minimum withdrawal amount." }, { status: 422 });
    const completedTasks = await prisma.taskCompletion.count({ where: { userId: user.id, status: "COMPLETED" } });
    const latest = await prisma.user.findUniqueOrThrow({ where: { id: user.id } });
    if (!isStreakActive(latest.lastCheckInDay) || latest.currentStreak < config.minimumStreakDays || completedTasks < config.minimumCompletedTasks) {
      return NextResponse.json({ error: "Complete the activity milestones before requesting a payout." }, { status: 403 });
    }
    const recipientCiphertext = encryptPayoutDetails({ name: input.recipientName, accountNumber: input.accountNumber, bankName: input.bankName ?? null });
    const requestRow = await prisma.$transaction(async tx => {
      const debit = await tx.user.updateMany({ where: { id: user.id, balanceCents: { gte: amount } }, data: { balanceCents: { decrement: amount } } });
      if (debit.count !== 1) throw new Error("INSUFFICIENT_BALANCE");
      const ledger = await tx.ledgerEntry.create({ data: {
        userId: user.id, type: LedgerType.WITHDRAWAL, amountCents: -amount,
        idempotencyKey: `withdrawal:${user.id}:${crypto.randomUUID()}`,
        metadata: { method: input.method }, statusEvents: { create: { status: LedgerStatus.PENDING } }
      } });
      return tx.withdrawalRequest.create({ data: {
        userId: user.id, amountCents: amount, method: input.method,
        recipientCiphertext, ledgerEntryId: ledger.id
      }, select: { id: true, amountCents: true, method: true, status: true, createdAt: true } });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    return NextResponse.json({ ok: true, withdrawal: { ...requestRow, amountCents: Number(requestRow.amountCents) } }, { status: 201 });
  } catch (error) {
    if (error instanceof Error && error.message === "INSUFFICIENT_BALANCE") return NextResponse.json({ error: "Your available balance is not enough for this request." }, { status: 409 });
    return NextResponse.json({ error: "Unable to submit the withdrawal request. Check payout setup and try again." }, { status: 500 });
  }
}
export async function GET() {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const rows = await prisma.withdrawalRequest.findMany({ where: { userId: user.id }, orderBy: { createdAt: "desc" }, take: 15, select: { id: true, amountCents: true, method: true, status: true, reviewNote: true, createdAt: true, paidAt: true } });
  return NextResponse.json(rows.map(row => ({ ...row, amountCents: Number(row.amountCents) })));
}
