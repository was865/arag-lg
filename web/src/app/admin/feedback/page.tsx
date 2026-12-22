import type { Metadata } from "next";
import { Suspense } from "react";
import { FeedbackView } from "@/components/admin/feedback-view";
import { ListSkeleton } from "@/components/ui/skeleton";
import { requireAdminPage } from "@/lib/admin/page-guard";

export const metadata: Metadata = { title: "フィードバック — ARag" };

async function Guarded() {
  await requireAdminPage("/admin/feedback");
  return <FeedbackView />;
}

export default function FeedbackPage() {
  return (
    <Suspense fallback={<ListSkeleton />}>
      <Guarded />
    </Suspense>
  );
}
