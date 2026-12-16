import { redirect } from "next/navigation";
import { currentUser } from "@/lib/session";
import AdminConsole from "./ui";
export const dynamic = "force-dynamic";
export default async function AdminPage() {
  let user: Awaited<ReturnType<typeof currentUser>> = null;
  try { user = await currentUser(); } catch { return <main className="min-h-screen bg-[#0b1211] p-6 text-white"><div className="mx-auto max-w-xl rounded-3xl border border-white/10 bg-white/5 p-6"><h1 className="text-xl font-black">Admin setup required</h1><p className="mt-2 text-sm text-white/60">Connect the dedicated PostgreSQL database and apply the Prisma migration before opening the control panel.</p></div></main>; }
  if (!user) redirect("/");
  if (user.role !== "ADMIN") redirect("/");
  return <AdminConsole email={user.email} />;
}
