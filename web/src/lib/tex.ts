/**
 * TeX の数式を KaTeX に渡す前の手直し（specs/053 R20）。式の意味は変えない。
 *
 * TeX は数式の中の「,」を区切りとみなし、後ろに空きを入れる（1,280,000 が「1, 280, 000」に見える）。
 * 3 桁ごとの桁区切りだけを、空きの出ない {,} に替える。
 */
export function digitCommas(tex: string): string {
  // 桁区切りの形（1〜3 桁のあと、3 桁の組が続く）の数だけ。(1, 200) や 1,2 の区切りは空きを残す
  return tex.replace(/(?<![\d.,])\d{1,3}(?:,\d{3})+(?![\d,])/g, (n) => n.replace(/,/g, "{,}"));
}

interface HastNode {
  type: string;
  tagName?: string;
  value?: string;
  properties?: { className?: unknown };
  children?: HastNode[];
}

/** remark-math が作る code.language-math の中身を直す rehype プラグイン。rehype-katex の前に掛ける。 */
export function rehypeDigitCommas() {
  const walk = (node: HastNode): void => {
    const cls = node.properties?.className;
    if (node.tagName === "code" && Array.isArray(cls) && cls.includes("language-math")) {
      for (const c of node.children ?? []) if (c.type === "text" && c.value) c.value = digitCommas(c.value);
      return;
    }
    node.children?.forEach(walk);
  };
  return (tree: HastNode): void => walk(tree);
}
