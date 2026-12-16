import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { LedgerStatus, LedgerType } from "@/generated/prisma/client";
export const runtime = "nodejs";
export async function GET() {
  try {
    const rows = await prisma.ledgerEntry.findMany({
      where: { type: { in: [LedgerType.TASK_REWARD, LedgerType.WITHDRAWAL] } },
      include: { user: { select: { email: true } }, statusEvents: { orderBy: { sequence: "desc" }, take: 1 } },
      orderBy: { createdAt: "desc" }, take: 20
    });
    return NextResponse.json(rows.filter(x => x.statusEvents[0]?.status === LedgerStatus.COMPLETED).slice(0, 8).map(x => ({
      label: x.type === LedgerType.WITHDRAWAL ? "Verified payout" : "Task completed",
      member: `${x.user.email.slice(0, 1).toUpperCase()}••••${x.user.email.split("@")[0].slice(-1)}`,
      amountCents: Number(x.amountCents < 0n ? -x.amountCents : x.amountCents), createdAt: x.createdAt
    })));
  } catch { return NextResponse.json([]); }
}
