import { redirect } from "next/navigation";

/** 利用状況は概要に移した（specs/051 R4）。前の URL から来た人を送る。 */
export default function AnalyticsPage() {
  redirect("/admin");
}
