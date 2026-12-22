import type { Metadata } from "next";
import { Suspense } from "react";
import { AuditView } from "@/components/admin/audit-view";
import { ListSkeleton } from "@/components/ui/skeleton";
import { requireAdminPage } from "@/lib/admin/page-guard";

export const metadata: Metadata = { title: "監査ログ — ARag" };

async function Guarded() {
  await requireAdminPage("/admin/audit");
  return <AuditView />;
}

export default function AuditPage() {
  return (
    <Suspense fallback={<ListSkeleton />}>
      <Guarded />
    </Suspense>
  );
}
