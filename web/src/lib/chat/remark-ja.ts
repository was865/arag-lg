/**
 * モデルが書く Markdown のうち、そのままでは記号が見えてしまうものを直す remark プラグイン（specs/025 R65）。
 * - `<br>`: 表のセルの改行に使われる。生の HTML は通さないので文字のまま出る → 改行ノードにする（ほかの HTML は触らない）。
 * - `**在庫なし（ゼロ）**です`: 記号の直後にかなが続くと CommonMark では太字が閉じない → 文字に残った `**…**` を太字にする。
 * 出典番号（remarkCitations）より前に置く。後だと太字の中の番号で文字が分かれ、対が見つからない。
 */
interface MdNode {
  type: string;
  value?: string;
  children?: MdNode[];
}

const BR = /^<br\s*\/?>$/i;
const STRONG = /\*\*(?!\s)([^*\n]+?)(?<!\s)\*\*/g;

function splitStrong(value: string): MdNode[] {
  const out: MdNode[] = [];
  let last = 0;
  for (const m of value.matchAll(STRONG)) {
    if (m.index > last) out.push({ type: "text", value: value.slice(last, m.index) });
    out.push({ type: "strong", children: [{ type: "text", value: m[1] }] });
    last = m.index + m[0].length;
  }
  if (last < value.length) out.push({ type: "text", value: value.slice(last) });
  return out;
}

/** 文字だけの太字なら元の書き方（`**…**`）に戻した文字、文字ならそのまま。それ以外は null */
function source(node: MdNode): string | null {
  if (node.type === "text") return node.value ?? "";
  const only = node.children?.length === 1 ? node.children[0]! : null;
  return node.type === "strong" && only?.type === "text" ? `**${only.value}**` : null;
}

/**
 * 並んだ文字と太字をまとめて対を取り直す。`**「A」**と**「B」**` は CommonMark では間の「と」だけが太字になるので、
 * 残った文字だけを見ても直せない。`**` が文字に残っていない並びは触らない。
 */
function repairRun(run: MdNode[]): MdNode[] {
  if (!run.some((n) => n.type === "text" && n.value?.includes("**"))) return run;
  return splitStrong(run.map(source).join(""));
}

function transform(node: MdNode): void {
  if (!node.children) return;
  const out: MdNode[] = [];
  let run: MdNode[] = [];
  const flush = () => {
    out.push(...repairRun(run));
    run = [];
  };
  for (const child of node.children) {
    if (source(child) !== null) {
      run.push(child);
      continue;
    }
    flush();
    if (child.type === "html" && BR.test(child.value ?? "")) out.push({ type: "break" });
    else {
      transform(child);
      out.push(child);
    }
  }
  flush();
  node.children = out;
}

export function remarkJa() {
  return (tree: MdNode): void => transform(tree);
}
