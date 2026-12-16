import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { handleAuthError } from "@/lib/http";
export const runtime = "nodejs";
export async function GET() {
  try {
    await requireAdmin();
    const clusters = await prisma.user.groupBy({
      by: ["deviceHash"], where: { deviceHash: { not: null } },
      _count: { _all: true }, orderBy: { _count: { deviceHash: "desc" } }, having: { deviceHash: { _count: { gt: 1 } } }, take: 40
    });
    const hashes = clusters.map(x => x.deviceHash).filter((x): x is string => Boolean(x));
    const members = hashes.length ? await prisma.user.findMany({
      where: { deviceHash: { in: hashes } }, select: { id: true, email: true, createdAt: true, verifiedAt: true, balanceCents: true, deviceHash: true }, orderBy: { createdAt: "desc" }
    }) : [];
    const rows = clusters.map(c => ({
      deviceHash: c.deviceHash?.slice(0, 12) ?? "unknown", accountCount: c._count._all,
      accounts: members.filter(m => m.deviceHash === c.deviceHash).map(m => ({ id: m.id, email: m.email, createdAt: m.createdAt, verified: Boolean(m.verifiedAt), balanceCents: Number(m.balanceCents) }))
    }));
    return NextResponse.json({ clusters: rows });
  } catch (error) { return handleAuthError(error); }
}
