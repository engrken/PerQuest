import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { handleAuthError } from "@/lib/http";
import { LedgerStatus, LedgerType } from "@/generated/prisma/client";
export const runtime = "nodejs";
export async function GET() {
  try {
    await requireAdmin();
    const [revenue, entries, paid, pending, users, flagged] = await Promise.all([
      prisma.revenueEvent.aggregate({ _sum: { grossRevenueCents: true, netRevenueCents: true }, _count: { _all: true } }),
      prisma.ledgerEntry.findMany({ where: { type: { in: [LedgerType.SIGNUP_BONUS, LedgerType.PROFILE_SETUP, LedgerType.DAILY_CHECKIN, LedgerType.LUCKY_SPIN, LedgerType.TASK_REWARD, LedgerType.PROMOTIONAL_TOPUP, LedgerType.REFERRAL_BOUNTY, LedgerType.REVENUE_SHARE, LedgerType.WEEKLY_LEADERBOARD_BONUS] } }, include: { statusEvents: { orderBy: { sequence: "desc" }, take: 1 } } }),
      prisma.withdrawalRequest.aggregate({ where: { status: "PAID" }, _sum: { amountCents: true }, _count: { _all: true } }),
      prisma.withdrawalRequest.aggregate({ where: { status: { in: ["PENDING", "APPROVED"] } }, _sum: { amountCents: true }, _count: { _all: true } }),
      prisma.user.count(),
      prisma.rateLimitBucket.count({ where: { count: { gte: 20 } } })
    ]);
    const issued = entries.filter(x => x.statusEvents[0]?.status === LedgerStatus.COMPLETED).reduce((sum, x) => sum + (x.amountCents > 0n ? x.amountCents : 0n), 0n);
    return NextResponse.json({
      grossRevenueCents: Number(revenue._sum.grossRevenueCents ?? 0n), netRevenueCents: Number(revenue._sum.netRevenueCents ?? 0n),
      confirmedRevenueEvents: revenue._count._all, rewardsIssuedCents: Number(issued),
      paidOutCents: Number(paid._sum.amountCents ?? 0n), paidOutCount: paid._count._all,
      pendingWithdrawalsCents: Number(pending._sum.amountCents ?? 0n), pendingWithdrawalCount: pending._count._all,
      totalUsers: users, rateLimitFlags: flagged
    });
  } catch (error) { return handleAuthError(error); }
}
