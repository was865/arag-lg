import type { Metadata } from "next";
import { Suspense } from "react";
import { OverviewView } from "@/components/admin/overview-view";
import { ListSkeleton } from "@/components/ui/skeleton";
import { requireAdminPage } from "@/lib/admin/page-guard";

export const metadata: Metadata = { title: "概要 — ARag" };

async function Guarded() {
  await requireAdminPage("/admin");
  return <OverviewView />;
}

export default function OverviewPage() {
  return (
    <Suspense fallback={<ListSkeleton />}>
      <Guarded />
    </Suspense>
  );
}
