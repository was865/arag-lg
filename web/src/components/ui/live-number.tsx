"use client";

/**
 * 数を出す。画面を開いた後に値が変わったときだけ、旧い値から新しい値へ数え進め、1 度だけ軽く跳ねる。
 * 開いた時点の値はそのまま出す（動きは「変わった」ことの説明）。動きを減らす設定では、すぐ新しい値にする。
 */
import { useEffect, useRef, useState } from "react";
import { useLiveChange } from "@/hooks/use-live-change";
import { COUNT_MS, countAt } from "@/lib/motion";
import { cn } from "@/lib/utils";

const grouped = (n: number) => n.toLocaleString("ja-JP");

export function LiveNumber({ value, format = grouped, className }: {
  value: number;
  /** 表示の形（既定は 3 桁ごとの区切り） */
  format?: (n: number) => string;
  className?: string;
}) {
  const change = useLiveChange(value);
  const [shown, setShown] = useState(value);
  const shownRef = useRef(value);

  useEffect(() => {
    const from = shownRef.current;
    if (from === value) return;
    const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
    const t0 = performance.now();
    let raf = 0;
    const tick = (now: number) => {
      const p = reduced ? 1 : (now - t0) / COUNT_MS;
      const n = countAt(from, value, p);
      shownRef.current = n;
      setShown(n);
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value]);

  return (
    <span key={change} className={cn("nums inline-block", change > 0 && "live-bump", className)}>
      {format(shown)}
    </span>
  );
}
