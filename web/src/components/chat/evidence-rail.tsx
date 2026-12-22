"use client";

/**
 * 回答の根拠（specs/025 R45・053）。横に幅があるときは「原本の窓」と、その下に根拠の一覧。
 * 幅が足りなければ、一覧だけを横に滑る一列にして回答の下に置く。
 * 本文の印・段落のホバーで窓が動き、同じ番号の印と一覧が互いに光る（evidence-link）。
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { Icon } from "@/components/icons";
import { linkEvidence, markActive, onShowEvidence, type EvidenceRef } from "@/components/chat/evidence-link";
import { SourceWindow, placeLabel } from "@/components/chat/source-window";
import { Seal } from "@/components/ui/seal";
import { overflowData, useOverflow } from "@/components/ui/use-overflow";
import { sectionLabel, type Evidence } from "@/lib/chat/evidence";
import { claimAt, contextAt } from "@/lib/chat/passage";
import { SYSTEM_META, getFileMeta } from "@/lib/file-types";
import { useT } from "@/i18n/context";
import { interpolate } from "@/i18n/interpolate";
import { cn } from "@/lib/utils";

/** 短い回答でも窓と、一覧の 4 件目までは切らずに見せる高さ */
const railMin = (count: number): number => WINDOW_H + (count > 1 ? 8 + Math.min(count, 4) * 48 : 0);
const WINDOW_H = 264;

export function EvidenceRail({ items, question, answer, onOpen, className }: {
  items: Evidence[];
  /** 質問（文に主語が無いとき、何についての文かの手がかり） */
  question: string;
  /** 回答の Markdown（印の付いた文を取り出す） */
  answer: string;
  onOpen: (n: number) => void;
  className?: string;
}) {
  const { t } = useT();
  const { ref: listRef, overflow } = useOverflow<HTMLDivElement>();
  const rootRef = useRef<HTMLDivElement>(null);
  // 利用者が見た印。見るまでは最初の根拠
  const [picked, setPicked] = useState<EvidenceRef | null>(null);
  const shown = items.find((e) => picked && e.numbers.includes(picked.n)) ?? items[0];
  const active: EvidenceRef | null = shown ? (picked && shown.numbers.includes(picked.n) ? picked : { n: shown.numbers[0], occ: 0 }) : null;
  const n = active?.n;
  const occ = active?.occ;

  const row = active?.claim;
  const claim = useMemo(() => row ?? (n == null || occ == null ? "" : claimAt(answer, n, occ)), [answer, n, occ, row]);
  const context = useMemo(() => (n == null || occ == null ? [] : contextAt(answer, n, occ, question)), [answer, n, occ, question]);

  const any = items.length > 0;
  useEffect(() => {
    const turn = rootRef.current?.closest("[data-turn]");
    return turn ? onShowEvidence(turn, setPicked) : undefined;
  }, [any]);
  // 窓が見せている箇所の印を塗りにする。本文の描き直しで印が作り直されても付け直す
  useEffect(() => {
    const turn = rootRef.current?.closest("[data-turn]");
    if (turn) markActive(turn, n == null || occ == null ? null : { n, occ });
  }, [n, occ, answer]);

  // 窓が見せている根拠が、一覧のスクロールの外にあれば見える所まで送る（ページは動かさない）
  useEffect(() => {
    const list = rootRef.current?.querySelector<HTMLElement>("[data-evidence-list]");
    const row = n == null ? null : list?.querySelector<HTMLElement>(`[data-evidence~="${n}"]`);
    if (!list || !row || list.scrollHeight <= list.clientHeight) return;
    const [a, b] = [list.getBoundingClientRect(), row.getBoundingClientRect()];
    if (b.top < a.top || b.bottom > a.bottom) list.scrollBy({ top: b.top < a.top ? b.top - a.top : b.bottom - a.bottom, behavior: "smooth" });
  }, [n]);

  if (!shown || !active) return null;
  return (
    // 横並びのときは、この外枠の高さを回答の側に合わせる（contain:size で中身の高さを行の高さに数えない）。
    // 一覧が多ければ一覧だけが内側でスクロールし、窓は残る。
    <div
      ref={rootRef}
      style={{ ["--rail-min" as string]: `${railMin(items.length)}px` }}
      className={cn("min-w-0 @[760px]:relative @[760px]:min-h-(--rail-min) @[760px]:[contain:size]", className)}
    >
      <aside
        aria-label={t.chat.evidenceHeading}
        className="flex min-w-0 flex-col gap-2 @[760px]:sticky @[760px]:top-[60px] @[760px]:max-h-[min(100%,calc(100dvh-230px))]"
      >
        <SourceWindow
          evidence={shown}
          n={active.n}
          claim={claim}
          context={context}
          onOpen={() => onOpen(active.n)}
          className="hidden h-[264px] @[760px]:flex"
        />
        {/* 狭いときは横に滑らせる一列（縦に積むと画面を占めるため） */}
        <div
          ref={listRef}
          data-evidence-list
          {...overflowData(overflow)}
          className={cn(
            "scroll-fade-x -mx-1 flex min-w-0 snap-x snap-proximity scroll-px-1 flex-row gap-2 overflow-x-auto px-1 py-1 [scrollbar-width:none] @[760px]:scroll-fade-y @[760px]:mx-0 @[760px]:min-h-0 @[760px]:snap-none @[760px]:flex-col @[760px]:gap-0.5 @[760px]:overflow-x-visible @[760px]:overflow-y-auto @[760px]:p-0 [&::-webkit-scrollbar]:hidden",
            // 1 件だけなら、窓の見出しと同じことしか書いていない（R10）
            items.length === 1 && "@[760px]:hidden",
          )}
        >
          {items.map((e) => {
            const meta = e.system ? SYSTEM_META : getFileMeta(e.title);
            const heading = sectionLabel(e.heading);
            const link = (on: boolean) => (ev: { currentTarget: Element }) => {
              e.numbers.forEach((x) => linkEvidence(ev.currentTarget, x, on));
              if (on && e !== shown) setPicked({ n: e.numbers[0], occ: 0 });
            };
            return (
              <button
                key={`${e.sourceId}|${e.sectionId}`}
                type="button"
                data-evidence={e.numbers.join(" ")}
                onClick={() => onOpen(e.numbers[0])}
                onPointerEnter={link(true)}
                onPointerLeave={link(false)}
                onFocus={link(true)}
                onBlur={link(false)}
                title={interpolate(t.chat.openCitation, { n: String(e.numbers[0]) })}
                className={cn(
                  "group/ev flex w-[220px] max-w-[78%] min-w-0 shrink-0 snap-start items-start gap-2 rounded-control border-[0.5px] border-divider-strong bg-surface px-2.5 py-2 text-left outline-none transition-colors focus-visible:ring-2 focus-visible:ring-accent/50",
                  "@[760px]:w-full @[760px]:max-w-full @[760px]:border-transparent @[760px]:bg-transparent @[760px]:py-1.5 @[760px]:hover:bg-divider",
                )}
              >
                <span className="flex shrink-0 gap-0.5 pt-px">
                  {e.numbers.map((x) => (
                    <Seal
                      key={x}
                      n={x}
                      tone="soft"
                      className={cn("group-data-[on]/ev:bg-accent-fill group-data-[on]/ev:text-white", x === n && "@[760px]:bg-accent-fill @[760px]:text-white")}
                    />
                  ))}
                </span>
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="flex min-w-0 items-center gap-1.5">
                    <span className="shrink-0" style={{ color: meta.color }}>
                      <Icon name={meta.iconName} size={11} />
                    </span>
                    <span className="min-w-0 truncate text-caption text-fg">{e.title}</span>
                  </span>
                  {(heading || e.page != null) && (
                    <span className="truncate text-mini text-muted">
                      {heading || (e.page != null && placeLabel(t, e.title, e.page))}
                    </span>
                  )}
                </span>
              </button>
            );
          })}
        </div>
      </aside>
    </div>
  );
}
