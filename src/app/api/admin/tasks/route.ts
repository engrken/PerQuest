import { NextResponse } from "next/server";
import { z } from "zod";
import { TaskKind } from "@/generated/prisma/client";
import { requireAdmin } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { handleAuthError, rejectCrossOrigin } from "@/lib/http";
const schema = z.object({ title: z.string().min(3).max(100), description: z.string().max(500), kind: z.nativeEnum(TaskKind), partnerKey: z.string().min(2).max(60), externalTaskId: z.string().max(120).optional(), destinationUrl: z.string().url().max(1000).refine(value => new URL(value).protocol === "https:", "Destination must use HTTPS.").optional(), rewardCents: z.number().int().min(1).max(100_000), isActive: z.boolean().default(false) });
export async function GET() {
  try { await requireAdmin(); const tasks = await prisma.task.findMany({ orderBy: { createdAt: "desc" } }); return NextResponse.json(tasks.map(x => ({ ...x, rewardCents: Number(x.rewardCents) }))); }
  catch (error) { return handleAuthError(error); }
}
export async function POST(request: Request) {
  const blocked = rejectCrossOrigin(request); if (blocked) return blocked;
  try {
    await requireAdmin(); const parsed = schema.safeParse(await request.json());
    if (!parsed.success) return NextResponse.json({ error: "Invalid task details." }, { status: 422 });
    const task = await prisma.task.create({ data: { ...parsed.data, rewardCents: BigInt(parsed.data.rewardCents) } });
    return NextResponse.json({ id: task.id, title: task.title }, { status: 201 });
  } catch (error) { return handleAuthError(error); }
}
