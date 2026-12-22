import type { Metadata } from "next";
import { Suspense } from "react";
import { DepartmentsView } from "@/components/admin/departments-view";
import { ListSkeleton } from "@/components/ui/skeleton";
import { requireAdminPage } from "@/lib/admin/page-guard";

export const metadata: Metadata = { title: "部門 — ARag" };

async function Guarded() {
  await requireAdminPage("/admin/departments");
  return <DepartmentsView />;
}

export default function DepartmentsPage() {
  return (
    <Suspense fallback={<ListSkeleton />}>
      <Guarded />
    </Suspense>
  );
}
