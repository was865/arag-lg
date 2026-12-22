/**
 * 回答の中の <br>（表のセルの中の改行。GFM の表はセルに改行を書けないので <br> で書く）を、
 * markdown の改行（break ノード）にする remark プラグイン。
 *
 * 回答の HTML は描かない（react-markdown は html ノードを描かない）。<br> だけを break に替えるので、
 * ほかのタグは今までどおり描かれない。<br> が文字のまま見えることも無くなる。
 */

// @types/mdast / unist-util-visit は未宣言の transitive 依存のため直接 import せず、局所型で扱う。
interface MdNode {
  type: string;
  value?: string;
  children?: MdNode[];
}

const BR = /^<br\s*\/?>$/i;

function transform(node: MdNode): void {
  if (!node.children) return;
  node.children = node.children.map((child) =>
    child.type === "html" && BR.test((child.value ?? "").trim()) ? { type: "break" } : child,
  );
  for (const child of node.children) transform(child);
}

export function remarkBr() {
  return (tree: MdNode) => transform(tree);
}
