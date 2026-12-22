import type { Metadata } from "next";
import { Suspense } from "react";
import { SystemsView } from "@/components/admin/systems-view";
import { ListSkeleton } from "@/components/ui/skeleton";
import { requireAdminPage } from "@/lib/admin/page-guard";

export const metadata: Metadata = { title: "社内システム — ARag" };

async function Guarded() {
  await requireAdminPage("/admin/systems");
  return <SystemsView />;
}

export default function SystemsPage() {
  return (
    <Suspense fallback={<ListSkeleton />}>
      <Guarded />
    </Suspense>
  );
}
