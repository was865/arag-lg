"use client";
/** 待っている間の経過の秒（社内システムの問い合わせ specs/033 R18・モデルの読み込み specs/041 R10）。
 * この画面が見始めてからの秒を 1 秒ごとに数える（作った動きではない）。template は {s} を含む文（既定は「問い合わせ中」）。 */
import { useEffect, useState } from "react";
import { useT } from "@/i18n/context";
import { interpolate } from "@/i18n/interpolate";

export function Elapsed({ className, template }: { className?: string; template?: string }) {
  const { t } = useT();
  const [s, setS] = useState(0);
  useEffect(() => {
    const t0 = Date.now();
    const id = setInterval(() => setS(Math.floor((Date.now() - t0) / 1000)), 1000);
    return () => clearInterval(id);
  }, []);
  return (
    <span className={className} aria-live="off">
      {interpolate(template ?? t.chat.systemQuerying, { s: String(s) })}
    </span>
  );
}
