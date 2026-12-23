// React の要素ツリーをたどるテスト用の関数。@testing-library/react を入れていないので、
// 関数コンポーネントを直接呼び、返った要素ツリーを検査する。
import * as React from "react";

/** 幅優先で predicate を満たす要素を集める（関数コンポーネントは展開を試みる）。 */
export function collectElements(
  node: React.ReactNode,
  predicate: (el: React.ReactElement) => boolean,
): React.ReactElement[] {
  const results: React.ReactElement[] = [];
  const queue: React.ReactNode[] = [node];
  while (queue.length > 0) {
    const current = queue.shift();
    if (!React.isValidElement(current)) {
      if (Array.isArray(current)) queue.push(...current);
      continue;
    }
    if (predicate(current)) results.push(current);
    if (typeof current.type === "function") {
      try {
        const expanded = (current.type as (p: unknown) => React.ReactNode)(current.props);
        if (expanded) queue.push(expanded);
      } catch {
        // 展開に失敗したら飛ばす（hook の context が要る部品など）
      }
    }
    const children = (current.props as { children?: React.ReactNode }).children;
    if (children) {
      if (Array.isArray(children)) queue.push(...children);
      else queue.push(children);
    }
  }
  return results;
}

/** 幅優先で末端の文字列を集める（関数コンポーネントは展開を試みる）。 */
export function collectTexts(node: React.ReactNode): string[] {
  const results: string[] = [];
  const queue: React.ReactNode[] = [node];
  while (queue.length > 0) {
    const current = queue.shift();
    if (typeof current === "string") {
      results.push(current);
      continue;
    }
    if (!React.isValidElement(current)) {
      if (Array.isArray(current)) queue.push(...current);
      continue;
    }
    if (typeof current.type === "function") {
      try {
        const expanded = (current.type as (p: unknown) => React.ReactNode)(current.props);
        if (expanded) queue.push(expanded);
        continue;
      } catch {
        // 展開に失敗したら children を見る
      }
    }
    const children = (current.props as { children?: React.ReactNode }).children;
    if (children) {
      if (Array.isArray(children)) queue.push(...children);
      else queue.push(children);
    }
  }
  return results;
}
