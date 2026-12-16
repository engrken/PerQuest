import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/session";
import { getConfig, setConfig } from "@/lib/config";
import { handleAuthError, rejectCrossOrigin } from "@/lib/http";
import { z } from "zod";

export const runtime = "nodejs";
const basisPoints = z.number().int().min(0).max(10_000);
const schema = z.object({
  minimumWithdrawalCents: z.number().int().min(1).max(100_000_000).optional(),
  minimumStreakDays: z.number().int().min(1).max(365).optional(),
  minimumCompletedTasks: z.number().int().min(1).max(1_000).optional(),
  referralShareBps: z.number().int().min(0).max(1_500).optional(),
  referralBountyCents: z.number().int().min(0).max(100_000_000).optional(),
  welcomeBonusCents: z.number().int().min(0).max(100_000_000).optional(),
  welcomeBonusPercentBps: z.number().int().min(0).max(7_500).optional(),
  profileSetupRewardCents: z.number().int().min(0).max(1_000_000).optional(),
  rewardPacingWeights: z.object({ earlyBps: basisPoints, middleBps: basisPoints, finalBps: basisPoints }).strict().optional(),
  checkinRewardCents: z.number().int().min(0).max(1_000_000).optional(),
  checkinScheduleCents: z.array(z.number().int().min(0).max(1_000_000)).length(7).optional(),
  dailySpinCapCents: z.number().int().min(0).max(100_000_000).optional(),
  weeklyLeaderboardPoolCents: z.number().int().min(0).max(100_000_000).optional(),
  welcomeBonusEnabled: z.boolean().optional(),
  promotionalDrawEnabled: z.boolean().optional(),
  promotionalDrawLegallyApproved: z.boolean().optional(),
  promotionalDrawApprovalReference: z.string().trim().max(160).optional()
}).strict();

export async function GET() {
  try { await requireAdmin(); return NextResponse.json(await getConfig()); }
  catch (error) { return handleAuthError(error); }
}

export async function PUT(request: Request) {
  const blocked = rejectCrossOrigin(request); if (blocked) return blocked;
  try {
    await requireAdmin();
    const parsed = schema.safeParse(await request.json());
    if (!parsed.success) return NextResponse.json({ error: "Invalid configuration. Check the allowed ranges and field types." }, { status: 422 });
    if (Object.keys(parsed.data).length === 0) return NextResponse.json({ error: "No settings were supplied." }, { status: 422 });

    const current = await getConfig();
    const nextThreshold = parsed.data.minimumWithdrawalCents ?? current.minimumWithdrawalCents;
    const nextFallbackBonus = parsed.data.welcomeBonusCents ?? current.welcomeBonusCents;
    if (BigInt(nextFallbackBonus) * 10_000n > BigInt(nextThreshold) * 7_500n) {
      return NextResponse.json({ error: "The fixed welcome reward cannot exceed 75% of the minimum withdrawal threshold." }, { status: 422 });
    }
    const curve = parsed.data.rewardPacingWeights;
    if (curve && !(curve.earlyBps >= curve.middleBps && curve.middleBps >= curve.finalBps)) {
      return NextResponse.json({ error: "Pacing weights must diminish from early to middle to final progress." }, { status: 422 });
    }
    if (parsed.data.promotionalDrawEnabled === true) {
      const approved = parsed.data.promotionalDrawLegallyApproved ?? current.promotionalDrawLegallyApproved;
      const reference = parsed.data.promotionalDrawApprovalReference ?? current.promotionalDrawApprovalReference;
      if (!approved || !reference.trim()) return NextResponse.json({ error: "A documented legal approval is required before enabling promotional draws." }, { status: 422 });
    }
    return NextResponse.json(await setConfig(parsed.data as Record<string, unknown>));
  } catch (error) { return handleAuthError(error); }
}
