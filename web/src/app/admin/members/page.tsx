import type { Metadata } from "next";
import { Suspense } from "react";
import { MembersView } from "@/components/admin/members-view";
import { ListSkeleton } from "@/components/ui/skeleton";
import { requireAdminPage } from "@/lib/admin/page-guard";

export const metadata: Metadata = { title: "メンバー — ARag" };

async function Guarded() {
  await requireAdminPage("/admin/members");
  return <MembersView />;
}

export default function MembersPage() {
  return (
    <Suspense fallback={<ListSkeleton />}>
      <Guarded />
    </Suspense>
  );
}
