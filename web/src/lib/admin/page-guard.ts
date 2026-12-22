import "server-only";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { getAuth } from "@/lib/auth/server";

/** 今の人が owner・admin か（管理コンソールの枠を描くかどうか）。 */
export async function isAdminSession(): Promise<boolean> {
  const role = (await getAuth().api.getSession({ headers: await headers() }))?.user.role;
  return role === "owner" || role === "admin";
}

/** 管理のページの番（specs/051 R5）。owner・admin 以外はチャットへ、未ログインはログインへ。各ページで必ず呼ぶ。 */
export async function requireAdminPage(path: string): Promise<void> {
  const session = await getAuth().api.getSession({ headers: await headers() });
  if (!session) redirect(`/login?next=${encodeURIComponent(path)}`);
  if (session.user.role !== "owner" && session.user.role !== "admin") redirect("/");
}
