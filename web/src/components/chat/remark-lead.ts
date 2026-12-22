/**
 * 回答の最初の段落が短いとき、結論として見せる印（class の lead）を付ける remark プラグイン（specs/053 R13）。
 * 生成中も同じ規則で決める（短いうちは結論の見た目。長くなったら普通の段落に戻る）。
 */
interface MdNode {
  type: string;
  value?: string;
  children?: MdNode[];
  data?: { hProperties?: Record<string, unknown> };
}

export const LEAD_MAX = 90;

const textOf = (n: MdNode): string => (n.type === "link" ? "" : (n.value ?? n.children?.map(textOf).join("") ?? ""));
const hasImage = (n: MdNode): boolean => n.type === "image" || Boolean(n.children?.some(hasImage));

export function remarkLead() {
  return (tree: MdNode): void => {
    const first = tree.children?.[0];
    if (first?.type !== "paragraph" || hasImage(first)) return;
    const length = textOf(first).trim().length;
    if (length > 0 && length <= LEAD_MAX) first.data = { hProperties: { className: ["lead"] } };
  };
}
