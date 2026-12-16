import { NextResponse } from "next/server";
import { currentUser } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { getConfig } from "@/lib/config";
import { LedgerStatus } from "@/generated/prisma/client";
import { localDayKey, isStreakActive } from "@/lib/security";

export const runtime = "nodejs";
export async function GET() {
  try {
    const [user, config] = await Promise.all([currentUser(), getConfig()]);
    if (!user) return NextResponse.json({ authenticated: false, config: {
      minimumWithdrawalCents: config.minimumWithdrawalCents,
      minimumStreakDays: config.minimumStreakDays,
      minimumCompletedTasks: config.minimumCompletedTasks,
      currency: config.currency,
      promotionalDrawEnabled: config.promotionalDrawEnabled && config.promotionalDrawLegallyApproved
    } });
    const [completedTasks, activity, todayClaim, referralCount] = await Promise.all([
      prisma.taskCompletion.count({ where: { userId: user.id, status: "COMPLETED" } }),
      prisma.ledgerEntry.findMany({ where: { userId: user.id }, include: { statusEvents: { orderBy: { sequence: "desc" }, take: 1 } }, orderBy: { createdAt: "desc" }, take: 6 }),
      prisma.checkInClaim.findUnique({ where: { userId_dayKey: { userId: user.id, dayKey: localDayKey() } } }),
      prisma.referralAttribution.count({ where: { inviterId: user.id } })
    ]);
    const todayActivity = activity.filter(x => x.statusEvents[0]?.status === LedgerStatus.COMPLETED);
    return NextResponse.json({ authenticated: true, user: {
      id: user.id, email: user.email, displayName: user.displayName, role: user.role,
      verified: Boolean(user.verifiedAt), referralCode: user.referralCode,
      balanceCents: Number(user.balanceCents), currentStreak: user.currentStreak,
      lastCheckInDay: user.lastCheckInDay, streakActive: isStreakActive(user.lastCheckInDay), completedTasks, referralCount,
      checkedInToday: Boolean(todayClaim)
    }, activity: todayActivity.map(x => ({ type: x.type, amountCents: Number(x.amountCents), createdAt: x.createdAt })), config: {
      minimumWithdrawalCents: config.minimumWithdrawalCents,
      minimumStreakDays: config.minimumStreakDays,
      minimumCompletedTasks: config.minimumCompletedTasks,
      currency: config.currency,
      promotionalDrawEnabled: config.promotionalDrawEnabled && config.promotionalDrawLegallyApproved
    } });
  } catch {
    return NextResponse.json({ authenticated: false, unavailable: true, message: "Database not connected yet." });
  }
}
