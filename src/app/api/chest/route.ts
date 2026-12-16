import { NextResponse } from "next/server";
import { randomInt } from "node:crypto";
import { currentUser } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { getConfig } from "@/lib/config";
import { localDayKey } from "@/lib/security";
import { creditFromPool } from "@/lib/ledger";
import { LedgerType, Prisma } from "@/generated/prisma/client";
import { rejectCrossOrigin } from "@/lib/http";
import { consumeRateLimit } from "@/lib/rate-limit";

export const runtime = "nodejs";
const outcomes = [
  { cents: 0, weight: 40 }, { cents: 25, weight: 30 }, { cents: 50, weight: 18 },
  { cents: 100, weight: 9 }, { cents: 500, weight: 3 }
];
export async function POST(request: Request) {
  const blocked = rejectCrossOrigin(request); if (blocked) return blocked;
  try {
    const user = await currentUser();
    if (!user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
    if (!user.verifiedAt) return NextResponse.json({ error: "Verify your email before opening the daily chest." }, { status: 403 });
    if (!(await consumeRateLimit(`spin:${user.id}`, 3, 60 * 60 * 1000))) return NextResponse.json({ error: "Please wait before trying again." }, { status: 429 });
    const config = await getConfig();
    if (!config.promotionalDrawEnabled || !config.promotionalDrawLegallyApproved) {
      return NextResponse.json({ error: "Promotional draws are not enabled. Rewards will appear here after the promotion is approved." }, { status: 403 });
    }
    const dayKey = localDayKey();
    const draw = await prisma.$transaction(async tx => {
      const exists = await tx.spinClaim.findUnique({ where: { userId_dayKey: { userId: user.id, dayKey } } });
      if (exists) throw new Error("ALREADY_CLAIMED");
      const cap = BigInt(config.dailySpinCapCents);
      if (cap <= 0n) throw new Error("POOL_CLOSED");
      const pool = await tx.dailyPromoPool.upsert({ where: { dayKey }, create: { dayKey, capCents: cap }, update: {} });
      const available = pool.capCents - pool.spentCents;
      if (available <= 0n) throw new Error("POOL_EMPTY");
      const eligible = outcomes.filter(x => BigInt(x.cents) <= available);
      const totalWeight = eligible.reduce((sum, x) => sum + x.weight, 0);
      let ticket = randomInt(0, totalWeight);
      let reward = 0;
      for (const option of eligible) { ticket -= option.weight; if (ticket < 0) { reward = option.cents; break; } }
      const rewardCents = BigInt(reward);
      const updated = await tx.dailyPromoPool.updateMany({ where: { id: pool.id, spentCents: { lte: pool.capCents - rewardCents } }, data: { spentCents: { increment: rewardCents } } });
      if (updated.count !== 1) throw new Error("POOL_EMPTY");
      await tx.spinClaim.create({ data: { userId: user.id, dayKey, rewardCents } });
      if (rewardCents > 0n) {
        const credit = await creditFromPool(tx, { userId: user.id, amountCents: rewardCents, type: LedgerType.LUCKY_SPIN, idempotencyKey: `spin:${user.id}:${dayKey}`, metadata: { dayKey, funding: "daily-promotional-pool" } });
        if (!credit) throw new Error("POOL_EMPTY");
      }
      return { rewardCents: reward };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    return NextResponse.json({ ok: true, ...draw });
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    if (message === "ALREADY_CLAIMED") return NextResponse.json({ error: "Today's chest is already opened." }, { status: 409 });
    if (message === "POOL_CLOSED" || message === "POOL_EMPTY") return NextResponse.json({ error: "Today's promotional pool is unavailable." }, { status: 409 });
    return NextResponse.json({ error: "Unable to open the chest." }, { status: 500 });
  }
}
