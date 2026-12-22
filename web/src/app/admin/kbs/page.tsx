import type { Metadata } from "next";
import { Suspense } from "react";
import { KbsView } from "@/components/admin/kbs-view";
import { ListSkeleton } from "@/components/ui/skeleton";
import { requireAdminPage } from "@/lib/admin/page-guard";

export const metadata: Metadata = { title: "ナレッジベース — ARag" };

async function Guarded() {
  await requireAdminPage("/admin/kbs");
  return <KbsView />;
}

export default function KbsPage() {
  return (
    <Suspense fallback={<ListSkeleton />}>
      <Guarded />
    </Suspense>
  );
}
