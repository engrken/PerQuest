import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { getConfig } from "@/lib/config";
import { creditFromPool } from "@/lib/ledger";
import { LedgerType, Prisma } from "@/generated/prisma/client";
import { handleAuthError, rejectCrossOrigin } from "@/lib/http";
export const runtime = "nodejs";
function weekRange() {
  const f = new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Manila", year: "numeric", month: "2-digit", day: "2-digit" });
  const p = Object.fromEntries(f.formatToParts(new Date()).map(x => [x.type, x.value]));
  const localToday = new Date(`${p.year}-${p.month}-${p.day}T12:00:00+08:00`);
  localToday.setDate(localToday.getDate() - ((localToday.getDay() + 6) % 7));
  const key = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Manila", year: "numeric", month: "2-digit", day: "2-digit" }).format(localToday);
  const start = new Date(`${key}T00:00:00+08:00`);
  const end = new Date(start); end.setDate(end.getDate() + 7);
  return { key, start, end };
}
export async function POST(request: Request) {
  const blocked = rejectCrossOrigin(request); if (blocked) return blocked;
  try {
    const admin = await requireAdmin();
    const config = await getConfig(); const prizePool = BigInt(config.weeklyLeaderboardPoolCents);
    if (prizePool <= 0n) return NextResponse.json({ error: "Allocate a funded weekly prize pool first." }, { status: 409 });
    const { key, start, end } = weekRange();
    const alreadyAwarded = await prisma.weeklyPrize.count({ where: { weekKey: key } });
    if (alreadyAwarded > 0) return NextResponse.json({ error: "This week’s leaderboard prizes have already been distributed." }, { status: 409 });
    const standings = await prisma.referralAttribution.groupBy({ by: ["inviterId"], where: { qualifyingAt: { gte: start, lt: end } }, _count: { _all: true }, orderBy: { _count: { inviterId: "desc" } }, take: 3 });
    const weights = [50, 30, 20]; const results: string[] = [];
    await prisma.$transaction(async tx => {
      const existing = await tx.weeklyPrize.count({ where: { weekKey: key } });
      if (existing > 0) throw new Error("ALREADY_AWARDED");
      for (let i = 0; i < standings.length; i++) {
        const amount = prizePool * BigInt(weights[i]) / 100n;
        if (amount <= 0n) continue;
        const prize = await creditFromPool(tx, { userId: standings[i].inviterId, amountCents: amount, type: LedgerType.WEEKLY_LEADERBOARD_BONUS, idempotencyKey: `leaderboard:${key}:${standings[i].inviterId}`, metadata: { weekKey: key, rank: i + 1, approvedBy: admin.id } });
        if (!prize) throw new Error("PRIZE_POOL_INSUFFICIENT");
        await tx.weeklyPrize.create({ data: { weekKey: key, userId: standings[i].inviterId, rank: i + 1, amountCents: amount, ledgerEntryId: prize.id } });
        results.push(standings[i].inviterId);
      }
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    return NextResponse.json({ ok: true, awarded: results.length, weekKey: key });
  } catch (error) { if (error instanceof Error && error.message === "ALREADY_AWARDED") return NextResponse.json({ error: "This week’s leaderboard prizes have already been distributed." }, { status: 409 }); if (error instanceof Error && error.message === "PRIZE_POOL_INSUFFICIENT") return NextResponse.json({ error: "The funded pool cannot cover the full prize allocation." }, { status: 409 }); return handleAuthError(error); }
}
