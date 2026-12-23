"use client";

import { createContext, useContext } from "react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { formula, type NumberCheck } from "@/lib/chat/number-check";
import { useT } from "@/i18n/context";
import { cn } from "@/lib/utils";

export const NumbersContext = createContext<NumberCheck | null>(null);

/**
 * 照合で分かったことを、本文の数字そのものに付ける印（specs/054 R7）。
 * 見当たらない数字は波線、計算で確かめた数字は点線。押すと理由か式を出す。
 * ボタンの中の文字は選択してコピーしたときに抜けるブラウザがあるので、span にする。
 */
export function NumberMark({ value, children }: { value: string; children: React.ReactNode }) {
  const { t } = useT();
  const check = useContext(NumbersContext);
  const derived = check?.derived.get(value);
  return (
    <Popover>
      <PopoverTrigger asChild>
        <span
          role="button"
          tabIndex={0}
          data-number={value}
          title={derived ? formula(derived) : t.chat.numberMissing}
          onKeyDown={(e) => {
            if (e.key !== "Enter" && e.key !== " ") return;
            e.preventDefault();
            e.currentTarget.click();
          }}
          className={cn(
            "cursor-help rounded-[3px] underline underline-offset-[3px] outline-none transition-colors duration-(--duration-fast) focus-visible:ring-2 focus-visible:ring-accent/50",
            derived
              ? "decoration-muted-2 decoration-dotted hover:decoration-fg data-[state=open]:decoration-fg"
              : "decoration-danger decoration-wavy decoration-1 hover:bg-danger-soft data-[state=open]:bg-danger-soft",
          )}
        >
          {children}
        </span>
      </PopoverTrigger>
      <PopoverContent side="top" className="w-max max-w-[min(360px,calc(100vw-20px))] px-3.5 py-2.5">
        {derived ? (
          <>
            <div className="nums text-body font-semibold text-fg">{formula(derived)}</div>
            <div className="mt-0.5 text-caption text-muted">{derived.op === "calc" ? t.chat.numberCalculated : t.chat.numberDerived}</div>
          </>
        ) : (
          <>
            <div className="text-body font-semibold text-danger">{t.chat.numberMissing}</div>
            <div className="mt-0.5 text-caption text-muted">{t.chat.unverifiedNumbersHint}</div>
          </>
        )}
      </PopoverContent>
    </Popover>
  );
}

/** 同じターンの本文の、その数字まで送る（知らせの数字を押したとき。R9） */
export function goToNumber(from: Element, value: string): void {
  const mark = from.closest("[data-turn]")?.querySelector<HTMLElement>(`[data-answer] [data-number="${CSS.escape(value)}"]`);
  mark?.scrollIntoView({ block: "center", behavior: "smooth" });
  mark?.focus({ preventScroll: true });
  // 着いた所が分かるように、少しのあいだ地の色を付ける
  mark?.animate([{ backgroundColor: "var(--danger-soft)" }, { backgroundColor: "var(--danger-soft)", offset: 0.7 }, { backgroundColor: "transparent" }], 1800);
}
