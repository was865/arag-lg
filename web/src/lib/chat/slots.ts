/**
 * 書いている途中の回答の差し込み（`{{3|P-1043|現在庫}}`）を「…」で隠す（specs/046）。
 * 値はシステムが確定のときに入れるので、途中の本文に差し込みの書き方を見せない。閉じていない末尾の差し込みも隠す。
 */
export function hideSlots(raw: string): string {
  if (!raw.includes("{{")) return raw;
  let out = raw;
  // 入れ子（calc の中の差し込み）を内側から消す
  for (let i = 0; i < 3 && /\{\{[^{}\n]*\}\}/.test(out); i++) {
    out = out.replace(/\{\{[^{}\n]*\}\}/g, "…");
  }
  const open = out.lastIndexOf("{{");
  return open >= 0 && !out.slice(open).includes("}}") ? out.slice(0, open) + "…" : out;
}
