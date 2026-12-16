import { NextResponse } from "next/server";
import { z } from "zod";
import { currentUser } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { getConfig } from "@/lib/config";
import { creditFromPool } from "@/lib/ledger";
import { LedgerType, Prisma } from "@/generated/prisma/client";
import { rejectCrossOrigin } from "@/lib/http";
import { consumeRateLimit } from "@/lib/rate-limit";

export const runtime = "nodejs";
const schema = z.object({ displayName: z.string().trim().min(2).max(60).regex(/^[\p{L}\p{M}][\p{L}\p{M} .’'-]*$/u) });

export async function PUT(request: Request) {
  const blocked = rejectCrossOrigin(request); if (blocked) return blocked;
  try {
    const user = await currentUser();
    if (!user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
    if (!user.verifiedAt) return NextResponse.json({ error: "Verify your email before completing your profile." }, { status: 403 });
    if (!(await consumeRateLimit(`profile:${user.id}`, 5, 60 * 60 * 1000))) return NextResponse.json({ error: "Please wait before updating your profile again." }, { status: 429 });
    const parsed = schema.safeParse(await request.json());
    if (!parsed.success) return NextResponse.json({ error: "Enter a valid display name (2–60 characters)." }, { status: 422 });
    const config = await getConfig();
    const result = await prisma.$transaction(async tx => {
      const latest = await tx.user.findUniqueOrThrow({ where: { id: user.id } });
      const firstCompletion = !latest.profileCompletedAt;
      await tx.user.update({ where: { id: user.id }, data: { displayName: parsed.data.displayName, ...(firstCompletion ? { profileCompletedAt: new Date() } : {}) } });
      let rewardCents = 0;
      if (firstCompletion && config.profileSetupRewardCents > 0) {
        const reward = await creditFromPool(tx, { userId: user.id, amountCents: BigInt(config.profileSetupRewardCents), type: LedgerType.PROFILE_SETUP, idempotencyKey: `profile-setup:${user.id}`, metadata: { milestone: "profile-completion", funding: "approved-promotional-pool" } });
        if (reward) rewardCents = config.profileSetupRewardCents;
      }
      return { displayName: parsed.data.displayName, firstCompletion, rewardCents };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    return NextResponse.json({ ok: true, ...result });
  } catch { return NextResponse.json({ error: "Unable to save your profile." }, { status: 500 }); }
}
