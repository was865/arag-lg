/**
 * 本文の数字のうち、見当たらない数字と計算で確かめた数字を <data value> に包む remark プラグイン（specs/054 R7・R8）。
 * 文字のノードだけを見るので、コード・数式の中には付かない。リンク・引用の印の中も飛ばす。
 * 引用の印を分けた後（remark-citations の後）に掛ける。
 */
import { splitNumbers, type NumberCheck } from "@/lib/chat/number-check";

interface MdNode {
  type: string;
  value?: string;
  children?: MdNode[];
  data?: { hName?: string; hProperties?: Record<string, unknown> };
}

export function remarkNumbers(check: NumberCheck) {
  const walk = (node: MdNode): void => {
    // 子の無いノード（数式・改行）に children を作らない（あるだけで、描く側が中を読みにいく）
    if (!node.children) return;
    node.children = node.children.flatMap((child): MdNode[] => {
      if (child.type === "link") return [child];
      if (child.type !== "text" || !child.value) {
        walk(child);
        return [child];
      }
      return splitNumbers(child.value, check).map((part) =>
        typeof part === "string"
          ? { type: "text", value: part }
          : { type: "checkedNumber", data: { hName: "data", hProperties: { value: part.value } }, children: [{ type: "text", value: part.text }] },
      );
    });
  };
  return (tree: MdNode): void => walk(tree);
}
