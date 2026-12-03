"use client";
/** 深く調べる（specs/039）の画面の部品: 入力欄の切り替え・実行中の計画と予算・勧めの操作。 */
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useT } from "@/i18n/context";
import { interpolate } from "@/i18n/interpolate";
import type { DeepProgress, PlanItem } from "@/lib/chat/deep";
import { cn } from "@/lib/utils";

/** 入力欄の「深く調べる」（押した状態を保つ切り替え）。 */
export function DeepToggle({
  on,
  onChange,
  disabled,
  className,
}: {
  on: boolean;
  onChange: (v: boolean) => void;
  disabled?: boolean;
  className?: string;
}) {
  const { t } = useT();
  return (
    <button
      type="button"
      aria-pressed={on}
      title={t.chat.deepToggleTitle}
      disabled={disabled}
      onClick={() => onChange(!on)}
      data-testid="deep-toggle"
      className={cn(
        "inline-flex h-7 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-control border-0 px-2 text-footnote font-medium transition-colors max-md:h-8 disabled:opacity-45",
        on ? "bg-accent-soft text-accent" : "bg-transparent text-muted hover:bg-divider hover:text-fg",
        className,
      )}
    >
      <DeepGlyph />
      <span className="max-md:hidden">{t.chat.deepToggle}</span>
    </button>
  );
}

/** 層を下りる印（深く調べる）。 */
function DeepGlyph() {
  return (
    <svg viewBox="0 0 16 16" width="13" height="13" aria-hidden fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <path d="M2.5 4.5h11M4.5 8h7M6.5 11.5h3" />
    </svg>
  );
}

// 朱（accent）は引用・送信・選択中だけに使うので、計画の状態は濃淡で分ける（調べ中を濃く）
const PLAN_TONE: Record<PlanItem["status"], "neutral" | "outline"> = {
  todo: "outline",
  doing: "neutral",
  done: "outline",
  dropped: "outline",
};

/** 実行中の計画・予算・子の調査・順番（記録から組み立てた DeepProgress を見せる）。 */
export function DeepProgressPanel({ progress, className }: { progress: DeepProgress; className?: string }) {
  const { t } = useT();
  if (progress.queue != null) {
    return (
      <div className={cn("card-sunken flex items-center gap-2 px-3.5 py-2.5 text-footnote text-muted", className)} aria-live="polite">
        <span className="h-1.5 w-1.5 animate-breathe rounded-full bg-muted-2 motion-reduce:animate-none" />
        {interpolate(t.chat.deepQueued, { n: String(progress.queue) })}
      </div>
    );
  }
  const b = progress.budget;
  return (
    <div className={cn("card-sunken flex flex-col gap-2.5 px-3.5 py-3", className)} data-testid="deep-progress">
      <div className="flex items-center gap-2">
        <span className="eyebrow">{t.chat.deepPlan}</span>
        <div className="min-w-0 flex-1" />
        {progress.delegates > 0 && <Badge>{interpolate(t.chat.deepDelegates, { n: String(progress.delegates) })}</Badge>}
      </div>
      {progress.plan.length ? (
        <ol className="m-0 flex list-none flex-col gap-1 p-0">
          {progress.plan.map((it, i) => (
            <li key={i} className="flex items-start gap-2 text-footnote leading-[1.5]">
              <Badge tone={PLAN_TONE[it.status]} className="mt-px w-[52px] justify-center">
                {t.chat.planStatus[it.status] ?? it.status}
              </Badge>
              <span className={cn("min-w-0 break-words", it.status === "done" || it.status === "dropped"
                    ? "text-muted line-through decoration-divider-strong"
                    : it.status === "doing"
                      ? "font-medium text-fg"
                      : "text-fg-2")}>
                {it.text}
              </span>
            </li>
          ))}
        </ol>
      ) : (
        <div className="text-footnote text-muted">{t.chat.deepPlanEmpty}</div>
      )}
      {b && (
        <div className="flex flex-col gap-1">
          <div className="flex items-center justify-between text-caption text-muted">
            <span>{b.final ? t.chat.deepBudgetFinal : t.chat.deepBudget}</span>
            <span className="font-mono">{Math.round(b.fraction * 100)}%</span>
          </div>
          <div
            className="h-1 overflow-hidden rounded-full bg-divider"
            role="progressbar"
            aria-label={t.chat.deepBudget}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(b.fraction * 100)}
          >
            <div className={cn("h-full rounded-full transition-[width]", b.final ? "bg-danger" : "bg-fg-2")} style={{ width: `${Math.round(b.fraction * 100)}%` }} />
          </div>
        </div>
      )}
    </div>
  );
}

/** 「深く調べる」の勧め（suggest は回答の上、fallback は回答の下に置く）。 */
export function DeepOffer({ kind, onDeep, className }: { kind: "suggest" | "fallback"; onDeep: () => void; className?: string }) {
  const { t } = useT();
  return (
    <div className={cn("card-sunken flex flex-wrap items-center gap-x-3 gap-y-2 px-3.5 py-2.5", className)} data-testid="deep-offer">
      <span className="min-w-0 flex-1 text-footnote text-fg-2">
        {kind === "suggest" ? t.chat.deepOfferSuggest : t.chat.deepOfferFallback}
      </span>
      <Button size="sm" onClick={onDeep}>
        <DeepGlyph />
        {t.chat.deepOfferButton}
      </Button>
    </div>
  );
}
