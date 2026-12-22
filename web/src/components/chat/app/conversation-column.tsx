"use client";

/**
 * 会話の列。サイドバーの開閉で主列の幅が動く間、毎コマ折り返し直さない（文が揺れない。specs/052 R12）。
 * サイドバーの幅の transition を見て、同じ時間・同じ曲線で左端だけを動かす。値は lib/steady-column。
 */
import { useLayoutEffect, useRef, type ReactNode } from "react";
import { useSidebarCollapsed } from "@/components/shell/sidebar-state";
import { steadyColumn } from "@/lib/steady-column";

export function ConversationColumn({ className, children }: { className: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const collapsed = useSidebarCollapsed();
  const before = useRef(collapsed);

  useLayoutEffect(() => {
    if (before.current === collapsed) return;
    before.current = collapsed;
    const col = ref.current;
    const main = col?.parentElement;
    const aside = document.querySelector<HTMLElement>("[data-sb] > aside");
    if (!col || !main || !aside) return;
    // 位置を読むと transition が始まる。前の動きの途中なら、その見えている位置から続ける
    const box = main.getBoundingClientRect();
    const left = col.getBoundingClientRect().left - box.left;
    const now = aside.getBoundingClientRect().width;
    for (const a of col.getAnimations()) if (a.id === "steady-column") a.cancel();
    const glide = aside
      .getAnimations()
      .find((a): a is CSSTransition => a instanceof CSSTransition && a.transitionProperty === "width");
    // 狭い画面（引き出し）と「視差効果を減らす」では幅が動かない
    if (!(glide?.effect instanceof KeyframeEffect)) return;
    const end = parseFloat(String(glide.effect.getKeyframes().at(-1)?.width));
    if (!Number.isFinite(end)) return;

    const { width, fromMargin, toMargin } = steadyColumn({
      mainEnd: main.clientWidth + now - end,
      left,
      max: parseFloat(getComputedStyle(col).maxWidth) || Infinity,
    });
    const { duration, easing } = glide.effect.getTiming();
    col.animate(
      [
        { width: `${width}px`, marginLeft: `${fromMargin}px` },
        { width: `${width}px`, marginLeft: `${toMargin}px` },
      ],
      { id: "steady-column", duration, easing },
    );
  }, [collapsed]);

  return (
    <div ref={ref} className={className}>
      {children}
    </div>
  );
}
