"use client";
/** 深く調べる（specs/039）の画面の部品: 入力欄の切り替え・実行中の計画と予算・勧めの操作。 */
import { useEffect, useState } from "react";
import { Icon } from "@/components/icons";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { composerFold } from "@/components/chat/composer-classes";
import { useT } from "@/i18n/context";
import { interpolate } from "@/i18n/interpolate";
import type { DeepBudgetView, DeepProgress, PlanItem } from "@/lib/chat/deep";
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
      title={`${t.chat.deepToggle}: ${t.chat.deepToggleTitle}`}
      aria-label={t.chat.deepToggle}
      disabled={disabled}
      onClick={() => onChange(!on)}
      data-testid="deep-toggle"
      className={cn(
        "inline-flex h-7 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-control border-0 px-2 text-footnote font-medium transition-colors max-md:h-8 max-md:px-1.5 @max-[360px]/composer:px-1.5 disabled:opacity-45",
        on ? "bg-accent-soft text-accent" : "bg-transparent text-muted hover:bg-divider hover:text-fg",
        className,
      )}
    >
      <DeepGlyph />
      <span className={composerFold.deep}>{t.chat.deepToggle}</span>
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

/** 計画の項目の印（Claude Code の作業一覧と同じ並び）: まだ＝空の丸・調べ中＝回る輪・済み＝印・やめた＝横線。
 *  朱（accent）は引用・送信・選択中だけなので、色は使わず形と濃淡で分ける。 */
function PlanMark({ status, label, live }: { status: PlanItem["status"]; label: string; live: boolean }) {
  // 終わった後の「調べ中」は回さない（動いていないものを動いて見せない）。半分を塗った丸にする
  if (status === "doing" && !live)
    return (
      <span
        role="img"
        aria-label={label}
        className="mt-[3px] inline-flex h-3.5 w-3.5 shrink-0 rounded-full border-[1.5px] border-fg-2 bg-[linear-gradient(90deg,var(--fg-2)_50%,transparent_50%)]"
      />
    );
  if (status === "doing")
    return (
      <span className="mt-[3px] inline-flex h-3.5 w-3.5 shrink-0 items-center justify-center">
        <Spinner size="md" label={label} className="h-3.5 w-3.5" />
      </span>
    );
  return (
    <span
      role="img"
      aria-label={label}
      className={cn(
        "mt-[3px] inline-flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-full",
        status === "todo" && "border-[1.5px] border-divider-strong",
        status === "done" && "bg-fg-2 text-surface",
        status === "dropped" && "text-muted-2",
      )}
    >
      {status === "done" && <Icon name="check" size={10} />}
      {status === "dropped" && <span className="h-[1.5px] w-2 rounded-full bg-current" />}
    </span>
  );
}

/** 深く調べるの計画・予算・子の調査・順番（記録から組み立てた DeepProgress を見せる）。
 *  実行中は開いて今の計画と予算を出し、終わった後は「済み n/m」の見出しに畳んで回答の上に残す（specs/039 R7・R22）。 */
export function DeepProgressPanel({
  progress,
  running = true,
  className,
}: {
  progress: DeepProgress;
  running?: boolean;
  className?: string;
}) {
  const { t } = useT();
  const [open, setOpen] = useState(false);
  if (progress.queue != null) {
    return (
      <div className={cn("card-sunken flex items-center gap-2 px-3.5 py-2.5 text-footnote text-muted", className)} aria-live="polite">
        <span className="h-1.5 w-1.5 animate-breathe rounded-full bg-muted-2 motion-reduce:animate-none" />
        {interpolate(t.chat.deepQueued, { n: String(progress.queue) })}
      </div>
    );
  }
  const b = running ? progress.budget : null;
  const plan = progress.plan;
  const done = plan.filter((it) => it.status === "done").length;
  const live = plan.filter((it) => it.status !== "dropped").length;
  const shown = running || open;
  // 終わったのに、立てた計画の状態が一度も更新されていない（すべて「まだ」）なら、「済み 0/n」と言わない。
  // 調べ終えて回答したのに未着手に見えてしまうため、進み具合が記録されていないことをそのまま書く（specs/042 R11）
  const untracked = !running && plan.length > 0 && plan.every((it) => it.status === "todo");
  const count = plan.length > 0 && (
    <span className="font-mono text-caption text-muted">
      {untracked
        ? interpolate(t.chat.deepPlanNoProgress, { total: String(live) })
        : interpolate(t.chat.deepPlanCount, { done: String(done), total: String(live) })}
    </span>
  );
  return (
    <div className={cn("card-sunken flex flex-col gap-2.5 px-3.5 py-3", className)} data-testid="deep-progress">
      {running ? (
        <div className="flex items-center gap-2">
          <span className="eyebrow">{t.chat.deepPlan}</span>
          {count}
          <div className="min-w-0 flex-1" />
          {progress.delegates > 0 && <Badge>{interpolate(t.chat.deepDelegates, { n: String(progress.delegates) })}</Badge>}
        </div>
      ) : (
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
          className="-mx-1 flex items-center gap-2 rounded-control border-0 bg-transparent px-1 text-left hover:bg-divider"
        >
          <span className="eyebrow">{t.chat.deepPlan}</span>
          {count}
          <div className="min-w-0 flex-1" />
          <Icon name="chevronDown" size={12} className={cn("text-muted transition-transform", open && "rotate-180")} />
        </button>
      )}
      {!running && progress.unfinished.length > 0 && (
        <div className="text-caption text-muted">{unfinishedText(progress, t.chat)}</div>
      )}
      {shown &&
        (plan.length ? (
          <ol className="m-0 flex list-none flex-col gap-1.5 p-0" aria-live={running ? "polite" : undefined}>
            {plan.map((it, i) => (
              <li key={i} className="flex items-start gap-2.5 text-footnote leading-[1.5]">
                <PlanMark status={it.status} label={t.chat.planStatus[it.status] ?? it.status} live={running} />
                <span className="min-w-0 break-words">
                  <span
                    className={cn(
                      it.status === "done"
                        ? "text-muted"
                        : it.status === "dropped"
                          ? "text-muted-2 line-through decoration-divider-strong"
                          : it.status === "doing"
                            ? "font-medium text-fg"
                            : "text-fg-2",
                    )}
                  >
                    {it.text}
                  </span>
                  {/* やめた理由は線を引かずに添える（何が分からないままかを利用者に伝える。specs/039 R29） */}
                  {it.status === "dropped" && it.note && <span className="ml-2 text-caption text-muted">— {it.note}</span>}
                </span>
              </li>
            ))}
          </ol>
        ) : (
          running && <div className="text-footnote text-muted">{t.chat.deepPlanEmpty}</div>
        ))}
      {/* 社内システムが拒んだ・伏せたもの。計画の書き方に依らず記録から出し、畳んでいても見せる（specs/039 R30） */}
      {!!progress.unseen?.length && (
        <div className="flex flex-col gap-0.5 text-caption text-muted" data-testid="deep-unseen">
          <span className="font-medium text-fg-2">{t.chat.deepUnseen}</span>
          <ul className="m-0 list-none p-0">
            {progress.unseen.map((u) => (
              <li key={u}>{u}</li>
            ))}
          </ul>
        </div>
      )}
      {b && (b.metered ? <BudgetBar b={b} /> : <TimeBar b={b} startedAt={progress.startedAt} />)}
    </div>
  );
}

function Bar({ fraction, final, label }: { fraction: number; final: boolean; label: string }) {
  const pct = Math.round(Math.min(1, Math.max(0, fraction)) * 100);
  return (
    <div className="h-1 overflow-hidden rounded-full bg-divider" role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}>
      <div className={cn("h-full rounded-full transition-[width]", final ? "bg-danger" : "bg-fg-2")} style={{ width: `${pct}%` }} />
    </div>
  );
}

/** 従量のモデル: トークンを含む予算の使った割合（費用の予算。specs/039 R6）。 */
function BudgetBar({ b }: { b: DeepBudgetView }) {
  const { t } = useT();
  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-center justify-between text-caption text-muted">
        <span>{b.final ? t.chat.deepBudgetFinal : t.chat.deepBudget}</span>
        <span className="font-mono">{Math.round(b.fraction * 100)}%</span>
      </div>
      <Bar fraction={b.fraction} final={b.final} label={t.chat.deepBudget} />
    </div>
  );
}

/** ローカルのモデル: 費用は掛からないので、待ち時間の上限に対する経過を出す（specs/039 R28）。1 秒ごとに進める。 */
function TimeBar({ b, startedAt }: { b: DeepBudgetView; startedAt?: number }) {
  const { t } = useT();
  // 時刻は描画の中で読まない（Next の prerender で値が固まる）。ブラウザで最初の一拍から数え始める
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    const tick = () => setNow(Date.now());
    const first = setTimeout(tick, 0);
    const id = setInterval(tick, 1000);
    return () => {
      clearTimeout(first);
      clearInterval(id);
    };
  }, []);
  const elapsed = startedAt && now != null ? Math.max(0, (now - startedAt) / 1000) : 0;
  // 時間と呼び出し数のうち進んだ方（記録の割合）と、時計の割合の大きい方
  const fraction = Math.max(b.fraction, b.seconds ? elapsed / b.seconds : 0);
  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-center justify-between text-caption text-muted">
        <span>{b.final ? t.chat.deepLimitFinal : t.chat.deepTime}</span>
        <span className="font-mono">
          {interpolate(t.chat.deepTimeOf, { elapsed: clock(elapsed), max: String(Math.round(b.seconds / 60)) })}
        </span>
      </div>
      <Bar fraction={fraction} final={b.final} label={t.chat.deepTime} />
    </div>
  );
}

/** 済まなかった項目を、調べていない（todo）と調べ終えていない（doing）に分けて言う（specs/039 R30）。 */
function unfinishedText(progress: DeepProgress, c: { deepPlanUnfinished: string; deepPlanUnfinishedPartly: string; deepPlanUnfinishedBoth: string }): string {
  const doing = new Set(progress.plan.filter((it) => it.status === "doing").map((it) => it.text));
  const partly = progress.unfinished.filter((x) => doing.has(x)).length;
  const none = progress.unfinished.length - partly;
  if (partly && none) return interpolate(c.deepPlanUnfinishedBoth, { n: String(none), m: String(partly) });
  return interpolate(partly ? c.deepPlanUnfinishedPartly : c.deepPlanUnfinished, { n: String(partly || none) });
}

function clock(sec: number): string {
  const s = Math.floor(sec);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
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
