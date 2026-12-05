/** 確かめられなかった数字が回答のどこに出たか（specs/043 R8）。 */

/** 前後に出す文字数 */
const SPAN = 12;

export type NumberContext = { before: string; number: string; after: string };

/**
 * 回答の中で数字 n が出てくる最初の箇所と、その前後の文を返す。見つからなければ null。
 * 引用の印 [n] は外してから探し、別の数字の一部（2019 の 19・19.5・1,190）は同じ数字とみなさない。
 */
export function numberContext(answer: string, n: string): NumberContext | null {
  const text = answer.replace(/\s*\[\d+\](?!\()/g, "");
  const esc = n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const m = new RegExp(`(?<![\\d.,])${esc}(?![\\d]|[.,]\\d)`).exec(text);
  if (!m) return null;
  const start = m.index;
  const end = start + n.length;
  const head = text.slice(Math.max(0, start - SPAN), start);
  const tail = text.slice(end, end + SPAN);
  return {
    before: (start > SPAN ? "…" : "") + head.replace(/^[\s\S]*\n/, ""),
    number: n,
    after: tail.replace(/\n[\s\S]*$/, "") + (end + SPAN < text.length && !tail.includes("\n") ? "…" : ""),
  };
}
