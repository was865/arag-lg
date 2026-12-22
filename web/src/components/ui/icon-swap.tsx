"use client";

/**
 * 記号の入れ替え（specs/025 R62）。同じ場所で、旧い記号が縮んで消え、新しい記号が広がって現れる。
 * 「コピー → 済み」「送信 → 停止」のように、押した場所の状態が変わったことを示すときに使う。
 * 最初の表示では動かさない。
 */
import { AnimatePresence, m } from "motion/react";
import { DURATION } from "@/lib/motion";

export function IconSwap({ id, children }: {
  /** 今の状態の名前。変わると入れ替わる */
  id: string;
  children: React.ReactNode;
}) {
  return (
    <span className="grid place-items-center">
      <AnimatePresence initial={false} mode="popLayout">
        <m.span
          key={id}
          className="col-start-1 row-start-1 grid place-items-center"
          initial={{ opacity: 0, scale: 0.5 }}
          animate={{ opacity: 1, scale: 1 }}
          exit={{ opacity: 0, scale: 0.5, transition: { duration: DURATION.exit } }}
        >
          {children}
        </m.span>
      </AnimatePresence>
    </span>
  );
}
