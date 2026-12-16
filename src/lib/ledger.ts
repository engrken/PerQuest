import { Prisma, LedgerStatus, LedgerType } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";

export type Tx = Prisma.TransactionClient;
export async function recordLedger(tx: Tx, input: {
  userId: string; type: LedgerType; amountCents: bigint; idempotencyKey: string;
  status?: LedgerStatus; metadata?: Record<string, unknown>; actorId?: string;
}) {
  const entry = await tx.ledgerEntry.create({ data: {
    userId: input.userId, type: input.type, amountCents: input.amountCents,
    idempotencyKey: input.idempotencyKey, metadata: (input.metadata ?? {}) as Prisma.InputJsonValue,
    statusEvents: { create: { status: input.status ?? LedgerStatus.COMPLETED, actorId: input.actorId } }
  } });
  if (input.status === undefined || input.status === LedgerStatus.COMPLETED || input.status === LedgerStatus.PENDING) {
    await tx.user.update({ where: { id: input.userId }, data: { balanceCents: { increment: input.amountCents } } });
  }
  return entry;
}
export async function creditFromPool(tx: Tx, input: {
  userId: string; amountCents: bigint; type: LedgerType; idempotencyKey: string;
  metadata?: Record<string, unknown>; poolId?: string;
}) {
  if (input.amountCents <= 0n) return null;
  const pool = await tx.rewardPool.findUnique({ where: { id: input.poolId ?? "global" } });
  if (!pool || pool.allocatedCents - pool.spentCents < input.amountCents) return null;
  const reservation = await tx.rewardPool.updateMany({
    where: { id: pool.id, spentCents: { lte: pool.allocatedCents - input.amountCents } },
    data: { spentCents: { increment: input.amountCents } }
  });
  if (reservation.count !== 1) return null;
  return recordLedger(tx, { ...input, status: LedgerStatus.COMPLETED });
}
export async function setLedgerStatus(tx: Tx, entryId: string, status: LedgerStatus, note?: string, actorId?: string) {
  const sequence = await tx.ledgerStatusEvent.count({ where: { entryId } });
  return tx.ledgerStatusEvent.create({ data: { entryId, status, sequence, note, actorId } });
}
export async function ledgerStatus(entryId: string) {
  const event = await prisma.ledgerStatusEvent.findFirst({ where: { entryId }, orderBy: { sequence: "desc" } });
  return event?.status ?? LedgerStatus.PENDING;
}
