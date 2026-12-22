/** ブラウザのタブの題（specs/025 R60）。 */
const MAX = 40;

export function tabTitle({ title, status }: {
  title: string;
  /** running = 生成中、finished = タブが隠れている間に終わった（戻ると消す） */
  status?: "running" | "finished";
}): string {
  const chars = [...title.trim()];
  const short = chars.length > MAX ? `${chars.slice(0, MAX).join("")}…` : chars.join("");
  const base = short ? `${short} — ARag` : "ARag";
  if (status === "running") return `回答中… ${base}`;
  if (status === "finished") return `回答済み: ${base}`;
  return base;
}
