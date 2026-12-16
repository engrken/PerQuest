import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { decryptPayoutDetails } from "@/lib/security";
import { handleAuthError } from "@/lib/http";
export const runtime = "nodejs";
export async function GET() {
  try {
    await requireAdmin();
    const rows = await prisma.withdrawalRequest.findMany({ where: { status: { in: ["PENDING", "APPROVED"] } }, include: { user: { select: { email: true } } }, orderBy: { createdAt: "asc" }, take: 100 });
    return NextResponse.json(rows.map(x => ({ id: x.id, email: x.user.email, amountCents: Number(x.amountCents), method: x.method, status: x.status, recipient: decryptPayoutDetails(x.recipientCiphertext), createdAt: x.createdAt })));
  } catch (error) { return handleAuthError(error); }
}
