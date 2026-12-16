import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAdmin } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { handleAuthError, rejectCrossOrigin } from "@/lib/http";
import { Prisma } from "@/generated/prisma/client";

export const runtime = "nodejs";
const schema = z.object({
  amountCents: z.number().int().positive().max(100_000_000),
  source: z.enum(["SPONSOR_INVOICE", "AD_REVENUE", "MARKETING_BUDGET", "OWNER_CAPITAL"]),
  reference: z.string().trim().min(4).max(160),
  note: z.string().trim().max(500).optional()
});
export async function GET() {
  try {
    await requireAdmin();
    const [pool, allocations] = await Promise.all([
      prisma.rewardPool.findUnique({ where: { id: "global" } }),
      prisma.poolAllocation.findMany({ orderBy: { createdAt: "desc" }, take: 30 })
    ]);
    return NextResponse.json({
      allocatedCents: Number(pool?.allocatedCents ?? 0n), spentCents: Number(pool?.spentCents ?? 0n),
      availableCents: Number((pool?.allocatedCents ?? 0n) - (pool?.spentCents ?? 0n)),
      allocations: allocations.map(x => ({ id: x.id, amountCents: Number(x.amountCents), source: x.source, reference: x.reference, createdAt: x.createdAt }))
    });
  } catch (error) { return handleAuthError(error); }
}
export async function POST(request: Request) {
  const blocked = rejectCrossOrigin(request); if (blocked) return blocked;
  try {
    const admin = await requireAdmin();
    const parsed = schema.safeParse(await request.json());
    if (!parsed.success) return NextResponse.json({ error: "Provide a valid amount, funding source and unique receipt/reference." }, { status: 422 });
    const input = parsed.data;
    const result = await prisma.$transaction(async tx => {
      const allocation = await tx.poolAllocation.create({ data: {
        amountCents: BigInt(input.amountCents), source: input.source,
        reference: input.reference, allocatedById: admin.id
      } });
      const pool = await tx.rewardPool.upsert({
        where: { id: "global" }, create: { id: "global", allocatedCents: BigInt(input.amountCents) },
        update: { allocatedCents: { increment: BigInt(input.amountCents) } }
      });
      return { allocation, pool };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    return NextResponse.json({ ok: true, allocation: { id: result.allocation.id, amountCents: Number(result.allocation.amountCents) }, availableCents: Number(result.pool.allocatedCents - result.pool.spentCents) }, { status: 201 });
  } catch (error) {
    const code = typeof error === "object" && error !== null && "code" in error ? String((error as {code?:unknown}).code) : "";
    if (code === "P2002") return NextResponse.json({ error: "That funding reference has already been recorded." }, { status: 409 });
    if (error instanceof Error && error.message === "FORBIDDEN") return NextResponse.json({ error: "Admin access required." }, { status: 403 });
    return handleAuthError(error);
  }
}
