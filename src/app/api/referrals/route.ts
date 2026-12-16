import { NextResponse } from "next/server";
import { currentUser } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { getConfig } from "@/lib/config";

export const runtime = "nodejs";
function startOfWeek(date = new Date()) {
  const formatter = new Intl.DateTimeFormat("en-US", { timeZone: process.env.APP_TIME_ZONE ?? "Asia/Manila", weekday: "short", year: "numeric", month: "2-digit", day: "2-digit" });
  const parts = Object.fromEntries(formatter.formatToParts(date).map(x => [x.type, x.value]));
  const today = new Date(`${parts.year}-${parts.month}-${parts.day}T12:00:00+08:00`);
  const day = (today.getDay() + 6) % 7; today.setDate(today.getDate() - day);
  const localDate = new Intl.DateTimeFormat("en-CA", { timeZone: process.env.APP_TIME_ZONE ?? "Asia/Manila", year: "numeric", month: "2-digit", day: "2-digit" }).format(today);
  return new Date(`${localDate}T00:00:00+08:00`);
}
export async function GET(request: Request) {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const url = new URL(request.url);
  const origin = process.env.NEXT_PUBLIC_APP_URL ?? url.origin;
  const [count, qualified, leaderboard, config] = await Promise.all([
    prisma.referralAttribution.count({ where: { inviterId: user.id } }),
    prisma.referralAttribution.count({ where: { inviterId: user.id, qualifyingAt: { not: null } } }),
    prisma.referralAttribution.groupBy({ by: ["inviterId"], where: { qualifyingAt: { gte: startOfWeek() } }, _count: { _all: true }, orderBy: { _count: { inviterId: "desc" } }, take: 10 }),
    getConfig()
  ]);
  const userIds = leaderboard.map(x => x.inviterId);
  const names = await prisma.user.findMany({ where: { id: { in: userIds } }, select: { id: true, displayName: true, email: true } });
  const nameMap = new Map(names.map(x => [x.id, x.displayName || `${x.email.slice(0, 2)}•••`]));
  return NextResponse.json({
    code: user.referralCode,
    url: `${origin}/?ref=${encodeURIComponent(user.referralCode)}`,
    inviteCount: count,
    qualifiedCount: qualified,
    shareBps: config.referralShareBps,
    leaderboard: leaderboard.map((x, i) => ({ rank: i + 1, user: nameMap.get(x.inviterId) ?? "Member", qualified: x._count._all }))
  });
}
