import { NextResponse } from "next/server";
import { z } from "zod";
import { randomInt } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { codeHash, clientIp, hmac, authSecretsReady } from "@/lib/security";
import { consumeRateLimit } from "@/lib/rate-limit";
import { rejectCrossOrigin } from "@/lib/http";

export const runtime = "nodejs";
const bodySchema = z.object({ email: z.string().email().max(254), referralCode: z.string().trim().max(32).optional() });
function makeCode() { return String(randomInt(100000, 999999)); }

export async function POST(request: Request) {
  const blocked = rejectCrossOrigin(request); if (blocked) return blocked;
  try {
    if (!process.env.DATABASE_URL) return NextResponse.json({ error: "Database setup is not complete." }, { status: 503 });
    if (!authSecretsReady()) return NextResponse.json({ error: "Authentication security secrets are not configured." }, { status: 503 });
    if (!process.env.RESEND_API_KEY || !process.env.EMAIL_FROM) return NextResponse.json({ error: "Email delivery is not configured." }, { status: 503 });
    const parsed = bodySchema.safeParse(await request.json());
    if (!parsed.success) return NextResponse.json({ error: "Enter a valid email address." }, { status: 422 });
    const email = parsed.data.email.toLowerCase().trim();
    const ipHash = hmac(clientIp(request), process.env.IP_HASH_SECRET!);
    if (!(await consumeRateLimit(`otp:ip:${ipHash}`, 8, 60 * 60 * 1000))) return NextResponse.json({ error: "Too many requests. Try again later." }, { status: 429 });
    if (!(await consumeRateLimit(`otp:email:${hmac(email)}`, 4, 60 * 60 * 1000))) return NextResponse.json({ error: "Too many codes requested for this email." }, { status: 429 });

    const referral = parsed.data.referralCode ? await prisma.user.findUnique({ where: { referralCode: parsed.data.referralCode } }) : null;
    const referralCode = (await import("node:crypto")).randomBytes(6).toString("hex").toUpperCase();
    // Do not trust a browser-supplied device identifier; use a privacy-preserving network/browser signal.
    const deviceId = `${ipHash}:${request.headers.get("user-agent") ?? "unknown"}`;
    const deviceHash = hmac(deviceId, process.env.DEVICE_HASH_SECRET!);
    if (!(await consumeRateLimit(`otp:device:${deviceHash}`, 5, 24 * 60 * 60 * 1000))) return NextResponse.json({ error: "Too many accounts have requested verification from this device." }, { status: 429 });
    const user = await prisma.user.upsert({
      where: { email },
      create: { email, referralCode, referredById: referral?.id, deviceHash },
      update: {}
    });
    if (!user.deviceHash) await prisma.user.update({ where: { id: user.id }, data: { deviceHash } });
    if (referral && referral.id !== user.id) {
      await prisma.$transaction(async tx => {
        const existing = await tx.user.findUniqueOrThrow({ where: { id: user.id } });
        if (!existing.referredById) await tx.user.update({ where: { id: user.id }, data: { referredById: referral.id } });
        if (!existing.referredById || existing.referredById === referral.id) {
          await tx.referralAttribution.createMany({ data: [{ inviterId: referral.id, invitedUserId: user.id }], skipDuplicates: true });
        }
      });
    }
    const code = makeCode();
    await prisma.otpChallenge.updateMany({ where: { userId: user.id, consumedAt: null }, data: { consumedAt: new Date() } });
    await prisma.otpChallenge.create({ data: {
      userId: user.id, codeHash: codeHash(email, code), ipHash, expiresAt: new Date(Date.now() + 10 * 60 * 1000)
    } });

    const mail = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        from: process.env.EMAIL_FROM,
        to: [email],
        subject: "Your PerkQuest sign-in code",
        html: `<div style="font-family:Arial,sans-serif;max-width:480px;margin:auto;padding:24px"><h1>PerkQuest</h1><p>Your one-time sign-in code is:</p><p style="font-size:32px;font-weight:700;letter-spacing:8px">${code}</p><p>This code expires in 10 minutes. Never share it with anyone.</p></div>`
      })
    });
    if (!mail.ok) {
      await prisma.otpChallenge.updateMany({ where: { userId: user.id, codeHash: codeHash(email, code), consumedAt: null }, data: { consumedAt: new Date() } });
      return NextResponse.json({ error: "We could not send your code. Please try again." }, { status: 502 });
    }
    return NextResponse.json({ ok: true, message: "A sign-in code has been sent to your email." });
  } catch {
    return NextResponse.json({ error: "Unable to request a sign-in code." }, { status: 500 });
  }
}
