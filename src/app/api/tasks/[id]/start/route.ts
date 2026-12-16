import { NextResponse } from "next/server";
import { currentUser } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { rejectCrossOrigin } from "@/lib/http";
import { consumeRateLimit } from "@/lib/rate-limit";
export const runtime = "nodejs";
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const blocked = rejectCrossOrigin(request); if (blocked) return blocked;
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  if (!user.verifiedAt) return NextResponse.json({ error: "Verify your email before starting partner tasks." }, { status: 403 });
  if (!(await consumeRateLimit(`task-start:${user.id}`, 20, 60 * 60 * 1000))) return NextResponse.json({ error: "Too many task starts. Try again later." }, { status: 429 });
  const { id } = await context.params;
  const task = await prisma.task.findFirst({ where: { id, isActive: true } });
  if (!task) return NextResponse.json({ error: "This task is unavailable." }, { status: 404 });
  await prisma.taskCompletion.updateMany({
    where: { userId: user.id, taskId: id, status: "REJECTED" },
    data: { status: "STARTED", startedAt: new Date(), confirmedAt: null }
  });
  const completed = await prisma.taskCompletion.findFirst({ where: { userId: user.id, taskId: id, status: "COMPLETED" } });
  if (completed) return NextResponse.json({ error: "This task has already been completed." }, { status: 409 });
  const existing = await prisma.taskCompletion.findFirst({ where: { userId: user.id, taskId: id, status: { in: ["STARTED", "PENDING"] } }, orderBy: { startedAt: "desc" } });
  const completion = existing ?? await prisma.taskCompletion.upsert({
    where: { userId_taskId: { userId: user.id, taskId: id } },
    update: {},
    create: { userId: user.id, taskId: id, status: "STARTED" }
  });
  if (completion.status === "COMPLETED") return NextResponse.json({ error: "This task has already been completed." }, { status: 409 });
  let destinationUrl: string | null = null;
  if (task.destinationUrl) {
    const destination = new URL(task.destinationUrl);
    destination.searchParams.set("pq_completion_id", completion.id);
    destinationUrl = destination.toString();
  }
  return NextResponse.json({ ok: true, completionId: completion.id, destinationUrl, message: "Task started. Rewards are credited only after the partner confirms completion." });
}
