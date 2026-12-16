import { NextResponse } from "next/server";
import { currentUser } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { localDayKey } from "@/lib/security";
import { creditFromPool } from "@/lib/ledger";
import { getConfig } from "@/lib/config";
import { LedgerType, Prisma } from "@/generated/prisma/client";
import { rejectCrossOrigin } from "@/lib/http";
import { consumeRateLimit } from "@/lib/rate-limit";

export const runtime = "nodejs";
function previousDay(day: string) {
  const d = new Date(`${day}T12:00:00+08:00`); d.setDate(d.getDate() - 1);
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Manila", year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
}
export async function POST(request: Request) {
  const blocked = rejectCrossOrigin(request); if (blocked) return blocked;
  try {
    const user = await currentUser();
    if (!user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
    if (!user.verifiedAt) return NextResponse.json({ error: "Verify your email first." }, { status: 403 });
    if (!(await consumeRateLimit(`checkin:${user.id}`, 3, 60 * 60 * 1000))) return NextResponse.json({ error: "Please wait before trying again." }, { status: 429 });
    const dayKey = localDayKey();
    const config = await getConfig();
    const result = await prisma.$transaction(async tx => {
      const latest = await tx.user.findUniqueOrThrow({ where: { id: user.id } });
      if (latest.lastCheckInDay === dayKey) throw new Error("ALREADY_CLAIMED");
      const streakDay = latest.lastCheckInDay === previousDay(dayKey) ? latest.currentStreak + 1 : 1;
      const schedule = config.checkinScheduleCents as readonly number[];
      const scheduledCents = Number(schedule[Math.min(streakDay, 7) - 1] ?? 0);
      const rewardCents = BigInt(scheduledCents > 0 ? scheduledCents : config.checkinRewardCents);
      await tx.user.update({ where: { id: user.id }, data: { currentStreak: streakDay, lastCheckInDay: dayKey } });
      const ledger = rewardCents > 0n ? await creditFromPool(tx, {
        userId: user.id, amountCents: rewardCents, type: LedgerType.DAILY_CHECKIN,
        idempotencyKey: `checkin:${user.id}:${dayKey}`, metadata: { dayKey, streakDay }
      }) : null;
      const actualReward = ledger ? rewardCents : 0n;
      await tx.checkInClaim.create({ data: { userId: user.id, dayKey, streakDay, rewardCents: actualReward } });
      return { streakDay, rewardCents: Number(actualReward) };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    return NextResponse.json({ ok: true, ...result });
  } catch (error) {
    if (error instanceof Error && error.message === "ALREADY_CLAIMED") return NextResponse.json({ error: "Today's check-in is already claimed." }, { status: 409 });
    return NextResponse.json({ error: "Unable to claim today's check-in." }, { status: 500 });
  }
}
