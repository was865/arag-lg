import { Suspense, type ReactNode } from "react";
import { AdminShell } from "@/components/admin/admin-shell";
import { isAdminSession } from "@/lib/admin/page-guard";

/**
 * 管理コンソールの枠（specs/051 R2・R5）。ページを移っても左の欄を描き直さない。
 * ここでは枠を出すかどうかだけを決める。layout は移動のたびに確かめ直されないので、番は各ページの requireAdminPage が持つ。
 */
async function Frame({ children }: { children: ReactNode }) {
  return (await isAdminSession()) ? <AdminShell>{children}</AdminShell> : children;
}

export default function AdminLayout({ children }: { children: ReactNode }) {
  return (
    <Suspense fallback={<div className="h-dvh bg-bg" />}>
      <Frame>{children}</Frame>
    </Suspense>
  );
}
