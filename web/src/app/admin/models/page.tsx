import type { Metadata } from "next";
import { Suspense } from "react";
import { ModelsView } from "@/components/admin/models-view";
import { ListSkeleton } from "@/components/ui/skeleton";
import { requireAdminPage } from "@/lib/admin/page-guard";

export const metadata: Metadata = { title: "モデル — ARag" };

async function Guarded() {
  await requireAdminPage("/admin/models");
  return <ModelsView />;
}

export default function ModelsPage() {
  return (
    <Suspense fallback={<ListSkeleton />}>
      <Guarded />
    </Suspense>
  );
}
