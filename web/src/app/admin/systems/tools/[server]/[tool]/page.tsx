import type { Metadata } from "next";
import { Suspense } from "react";
import { McpToolDetail } from "@/components/admin/mcp-tool-detail";
import { ListSkeleton } from "@/components/ui/skeleton";
import { requireAdminPage } from "@/lib/admin/page-guard";

export const metadata: Metadata = { title: "ツールの審査 — ARag" };

type Params = Promise<{ server: string; tool: string }>;

async function Guarded({ params }: { params: Params }) {
  const { server, tool } = await params;
  await requireAdminPage("/admin/systems/tools");
  return <McpToolDetail serverName={decodeURIComponent(server)} toolName={decodeURIComponent(tool)} />;
}

export default function McpToolPage({ params }: { params: Params }) {
  return (
    <Suspense fallback={<ListSkeleton />}>
      <Guarded params={params} />
    </Suspense>
  );
}
