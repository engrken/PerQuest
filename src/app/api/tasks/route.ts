import { NextResponse } from "next/server";
import { currentUser } from "@/lib/session";
import { prisma } from "@/lib/prisma";
export const runtime = "nodejs";
export async function GET() {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const tasks = await prisma.task.findMany({ where: { isActive: true }, orderBy: { createdAt: "desc" } });
  const ids = tasks.map(x => x.id);
  const completions = ids.length ? await prisma.taskCompletion.findMany({ where: { userId: user.id, taskId: { in: ids } }, orderBy: { startedAt: "desc" } }) : [];
  const latest = new Map<string, (typeof completions)[number]>();
  for (const completion of completions) if (!latest.has(completion.taskId)) latest.set(completion.taskId, completion);
  return NextResponse.json(tasks.map(task => {
    const completion = latest.get(task.id);
    return { id: task.id, title: task.title, description: task.description, kind: task.kind, rewardCents: Number(task.rewardCents), status: completion?.status ?? "AVAILABLE", destinationUrl: task.destinationUrl };
  }));
}
