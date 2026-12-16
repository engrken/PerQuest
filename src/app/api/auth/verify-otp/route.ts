import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { codeHash, clientIp, hmac, safeEqual, authSecretsReady } from "@/lib/security";
import { issueSession, SESSION_COOKIE } from "@/lib/session";
import { getConfig } from "@/lib/config";
import { creditFromPool } from "@/lib/ledger";
import { LedgerType, Prisma } from "@/generated/prisma/client";
import { rejectCrossOrigin } from "@/lib/http";
import { consumeRateLimit } from "@/lib/rate-limit";

export const runtime = "nodejs";
const schema = z.object({ email: z.string().email(), code: z.string().regex(/^\d{6}$/) });
export async function POST(request: Request) {
  const blocked = rejectCrossOrigin(request); if (blocked) return blocked;
  try {
    if (!authSecretsReady()) return NextResponse.json({ error: "Authentication security secrets are not configured." }, { status: 503 });
    const parsed = schema.safeParse(await request.json());
    if (!parsed.success) return NextResponse.json({ error: "Enter the six-digit code." }, { status: 422 });
    const email = parsed.data.email.toLowerCase().trim();
    const user = await prisma.user.findUnique({ where: { email } });
    if (!user) return NextResponse.json({ error: "Code is invalid or expired." }, { status: 400 });
    if (!(await consumeRateLimit(`otp:verify:${user.id}`, 10, 60 * 60 * 1000))) return NextResponse.json({ error: "Too many verification attempts. Request a new code later." }, { status: 429 });
    const challenge = await prisma.otpChallenge.findFirst({ where: { userId: user.id, consumedAt: null, expiresAt: { gt: new Date() } }, orderBy: { createdAt: "desc" } });
    if (!challenge || challenge.attemptCount >= 5) return NextResponse.json({ error: "Code is invalid or expired." }, { status: 400 });
    const expected = codeHash(email, parsed.data.code);
    if (!safeEqual(expected, challenge.codeHash)) {
      const attempt = await prisma.otpChallenge.updateMany({ where: { id: challenge.id, attemptCount: { lt: 5 }, consumedAt: null }, data: { attemptCount: { increment: 1 } } });
      return NextResponse.json({ error: attempt.count ? "Code is incorrect." : "This code is locked. Request a new code." }, { status: 400 });
    }
    const config = await getConfig();
    await prisma.$transaction(async tx => {
      const consumed = await tx.otpChallenge.updateMany({ where: { id: challenge.id, consumedAt: null, expiresAt: { gt: new Date() }, attemptCount: { lt: 5 } }, data: { consumedAt: new Date() } });
      if (consumed.count !== 1) throw new Error("OTP_ALREADY_USED");
      await tx.user.update({ where: { id: user.id }, data: { verifiedAt: user.verifiedAt ?? new Date() } });
      const percentBonus = BigInt(config.minimumWithdrawalCents) * BigInt(config.welcomeBonusPercentBps) / 10_000n;
      const bonusCents = config.welcomeBonusEnabled ? (percentBonus > 0n ? percentBonus : BigInt(config.welcomeBonusCents)) : 0n;
      if (!user.verifiedAt && bonusCents > 0n) await creditFromPool(tx, {
        userId: user.id, amountCents: bonusCents, type: LedgerType.SIGNUP_BONUS,
        idempotencyKey: `signup-bonus:${user.id}`, metadata: { funding: "approved-promotional-pool" }
      });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    const session = await issueSession(user.id);
    const response = NextResponse.json({ ok: true, user: { email: user.email, displayName: user.displayName, referralCode: user.referralCode } });
    response.cookies.set(SESSION_COOKIE, session.token, { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/", expires: session.expiresAt });
    return response;
  } catch (error) {
    if (error instanceof Error && error.message === "OTP_ALREADY_USED") return NextResponse.json({ error: "This code has already been used. Request a new code." }, { status: 409 });
    return NextResponse.json({ error: "Unable to verify the code." }, { status: 500 });
  }
}
