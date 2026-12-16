import { NextResponse } from "next/server";
import { z } from "zod";
import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { getConfig } from "@/lib/config";
import { recordLedger, creditFromPool } from "@/lib/ledger";
import { LedgerStatus, LedgerType, Prisma } from "@/generated/prisma/client";

export const runtime = "nodejs";
const schema = z.object({
  externalEventId: z.string().min(4).max(180),
  completionId: z.string().min(8).max(64),
  grossRevenueCents: z.number().int().min(0).max(100_000_000),
  netRevenueCents: z.number().int().min(0).max(100_000_000),
  currency: z.literal("PHP").default("PHP")
});
function safeHexEqual(a: string, b: string) {
  try { const x = Buffer.from(a, "hex"), y = Buffer.from(b, "hex"); return x.length === y.length && timingSafeEqual(x, y); } catch { return false; }
}
export async function POST(request: Request, context: { params: Promise<{ partner: string }> }) {
  const contentLength = Number(request.headers.get("content-length") ?? 0);
  if (contentLength > 16_384) return NextResponse.json({ error: "Postback payload is too large." }, { status: 413 });
  const raw = await request.text();
  if (Buffer.byteLength(raw) > 16_384) return NextResponse.json({ error: "Postback payload is too large." }, { status: 413 });
  const { partner } = await context.params;
  let partnerSecrets: Record<string, string> = {};
  try { partnerSecrets = JSON.parse(process.env.PARTNER_POSTBACK_SECRETS ?? "{}") as Record<string, string>; } catch { return NextResponse.json({ error: "Partner postback secret map is invalid." }, { status: 503 }); }
  const hasPartnerMap = Object.keys(partnerSecrets).length > 0;
  const secret = hasPartnerMap ? partnerSecrets[partner] : process.env.PARTNER_POSTBACK_SECRET;
  if (!secret || Buffer.byteLength(secret) < 32) return NextResponse.json({ error: "This partner's postback secret is not configured." }, { status: 503 });
  const timestamp = request.headers.get("x-pq-timestamp") ?? "";
  const signature = request.headers.get("x-pq-signature") ?? "";
  if (!/^\d{10,13}$/.test(timestamp) || !/^[a-f0-9]{64}$/.test(signature)) return NextResponse.json({ error: "Missing or malformed signature." }, { status: 401 });
  const timestampMs = timestamp.length === 13 ? Number(timestamp) : Number(timestamp) * 1000;
  if (Math.abs(Date.now() - timestampMs) > 5 * 60 * 1000) return NextResponse.json({ error: "Postback timestamp expired." }, { status: 401 });
  const expected = createHmac("sha256", secret).update(`${timestamp}.${raw}`).digest("hex");
  if (!safeHexEqual(expected, signature)) return NextResponse.json({ error: "Invalid signature." }, { status: 401 });
  let rawPayload: unknown;
  try { rawPayload = JSON.parse(raw); } catch { return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 }); }
  const parsed = schema.safeParse(rawPayload);
  if (!parsed.success) return NextResponse.json({ error: "Invalid postback payload." }, { status: 422 });
  const event = parsed.data;
  if (event.netRevenueCents > event.grossRevenueCents) return NextResponse.json({ error: "Net revenue cannot exceed gross revenue." }, { status: 422 });
  const payloadHash = createHash("sha256").update(raw).digest("hex");
  try {
    const config = await getConfig();
    await prisma.$transaction(async tx => {
      await tx.partnerPostback.create({ data: { partnerKey: partner, externalEventId: event.externalEventId, payloadHash } });
      const completion = await tx.taskCompletion.findUnique({
        where: { id: event.completionId },
        include: { user: true, task: true }
      });
      if (!completion || !["STARTED", "PENDING"].includes(completion.status)) throw new Error("COMPLETION_NOT_FOUND");
      if (completion.task.partnerKey !== partner) throw new Error("PARTNER_MISMATCH");
      if (!completion.user.verifiedAt) throw new Error("USER_NOT_VERIFIED");
      const task = completion.task;
      const user = completion.user;
      const attribution = await tx.referralAttribution.findUnique({ where: { invitedUserId: user.id } });
      const firstQualified = Boolean(attribution && !attribution.qualifyingAt);
      const share = attribution ? BigInt(Math.floor(event.netRevenueCents * config.referralShareBps / 10_000)) : 0n;
      const bounty = firstQualified ? BigInt(config.referralBountyCents) : 0n;
      const reward = task.rewardCents;
      const threshold = BigInt(config.minimumWithdrawalCents);
      const progressBps = threshold > 0n ? Number(user.balanceCents > 0n ? (user.balanceCents * 10000n / threshold) : 0n) : 0;
      const curveBand = progressBps < 6500 ? "early" : progressBps < 8500 ? "middle" : "final";
      const topUpBps = config.rewardPacingWeights[curveBand === "early" ? "earlyBps" : curveBand === "middle" ? "middleBps" : "finalBps"];
      const promotionalTopUp = reward * BigInt(topUpBps) / 10000n;
      if (reward + share + bounty > BigInt(event.netRevenueCents)) throw new Error("REWARD_EXCEEDS_NET_REVENUE");
      const revenue = await tx.revenueEvent.create({ data: {
        externalEventId: event.externalEventId, taskId: task.id, userId: user.id, taskCompletionId: completion.id,
        grossRevenueCents: BigInt(event.grossRevenueCents), netRevenueCents: BigInt(event.netRevenueCents), currency: event.currency
      } });
      await tx.taskCompletion.update({ where: { id: completion.id }, data: { status: "COMPLETED", confirmedAt: new Date() } });
      if (reward > 0n) await recordLedger(tx, { userId: user.id, type: LedgerType.TASK_REWARD, amountCents: reward, idempotencyKey: `task:${event.externalEventId}`, status: LedgerStatus.COMPLETED, metadata: { revenueEventId: revenue.id, taskId: task.id, partner } });
      if (promotionalTopUp > 0n) await creditFromPool(tx, { userId: user.id, amountCents: promotionalTopUp, type: LedgerType.PROMOTIONAL_TOPUP, idempotencyKey: `pacing:${event.externalEventId}`, metadata: { revenueEventId: revenue.id, taskId: task.id, progressBpsBeforeCompletion: progressBps, curveBand, topUpBps, funding: "global-promotional-pool" } });
      if (attribution) {
        if (share > 0n) await recordLedger(tx, { userId: attribution.inviterId, type: LedgerType.REVENUE_SHARE, amountCents: share, idempotencyKey: `share:${event.externalEventId}`, status: LedgerStatus.COMPLETED, metadata: { revenueEventId: revenue.id, directReferralId: user.id, rateBps: config.referralShareBps } });
        if (bounty > 0n) await recordLedger(tx, { userId: attribution.inviterId, type: LedgerType.REFERRAL_BOUNTY, amountCents: bounty, idempotencyKey: `bounty:${user.id}`, status: LedgerStatus.COMPLETED, metadata: { revenueEventId: revenue.id, qualifyingEvent: event.externalEventId } });
        if (firstQualified) await tx.referralAttribution.update({ where: { id: attribution.id }, data: { qualifyingAt: new Date(), bountyPaidAt: bounty > 0n ? new Date() : null } });
      }
      await tx.partnerPostback.update({ where: { externalEventId: event.externalEventId }, data: { status: "PROCESSED", processedAt: new Date() } });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, timeout: 10_000 });
    return NextResponse.json({ ok: true, accepted: true });
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    const code = typeof error === "object" && error !== null && "code" in error ? String((error as {code?:unknown}).code) : "";
    if (code === "P2002" || message.includes("P2002")) {
      const existing = await prisma.partnerPostback.findUnique({ where: { externalEventId: event.externalEventId } }).catch(() => null);
      if (existing && existing.partnerKey === partner && existing.payloadHash === payloadHash) return NextResponse.json({ ok: true, duplicate: true });
      return NextResponse.json({ error: "This external event ID was already used by a different partner or with a different payload." }, { status: 409 });
    }
    if (message === "COMPLETION_NOT_FOUND") return NextResponse.json({ error: "No matching pending task completion." }, { status: 404 });
    if (message === "PARTNER_MISMATCH") return NextResponse.json({ error: "This completion does not belong to the callback partner." }, { status: 403 });
    if (message === "USER_NOT_VERIFIED") return NextResponse.json({ error: "The account must be verified before rewards can be credited." }, { status: 403 });
    if (message === "REWARD_EXCEEDS_NET_REVENUE") return NextResponse.json({ error: "Confirmed net revenue does not cover configured rewards." }, { status: 409 });
    return NextResponse.json({ error: "Postback could not be processed." }, { status: 500 });
  }
}
