import type { Metadata } from "next";
import { Suspense } from "react";
import { McpToolsView } from "@/components/admin/mcp-tools-view";
import { ListSkeleton } from "@/components/ui/skeleton";
import { requireAdminPage } from "@/lib/admin/page-guard";

export const metadata: Metadata = { title: "社内システムのツール — ARag" };

async function Guarded() {
  await requireAdminPage("/admin/systems/tools");
  return <McpToolsView />;
}

export default function McpToolsPage() {
  return (
    <Suspense fallback={<ListSkeleton />}>
      <Guarded />
    </Suspense>
  );
}
