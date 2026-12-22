/** サイドバーのスレッドの区分（specs/025 R61）。暦日で分ける。並びは受け取った順（新しい順）のまま。 */
import { sidebar } from "@/i18n/locales/ja/sidebar";

const DAY = 86_400_000;

function label(iso: string, now: Date): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return sidebar.groupEarlier;
  const day = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const days = Math.round((day(now) - day(d)) / DAY);
  if (days <= 0) return sidebar.groupToday;
  if (days === 1) return sidebar.groupYesterday;
  if (days <= 7) return sidebar.groupLast7Days;
  if (days <= 30) return sidebar.groupLast30Days;
  const month = `${d.getMonth() + 1}月`;
  return d.getFullYear() === now.getFullYear() ? month : `${d.getFullYear()}年${month}`;
}

export function groupThreads<T extends { updatedAt: string; pinned?: boolean }>(threads: T[], now: Date): { label: string; items: T[] }[] {
  const groups = new Map<string, T[]>();
  const pinned = threads.filter((t) => t.pinned);
  if (pinned.length) groups.set(sidebar.groupPinned, pinned);
  for (const t of threads) {
    if (t.pinned) continue;
    const key = label(t.updatedAt, now);
    const items = groups.get(key);
    if (items) items.push(t);
    else groups.set(key, [t]);
  }
  return [...groups].map(([key, items]) => ({ label: key, items }));
}
