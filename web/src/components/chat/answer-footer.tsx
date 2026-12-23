"use client";

import { useState } from "react";
import { cn } from "@/lib/utils";
import { ICON, IconButton, Button } from "@/components/ui/button";
import { Icon } from "@/components/icons";
import { IconSwap } from "@/components/ui/icon-swap";
import { useCopied } from "@/hooks/use-copied";
import { useLiveChange } from "@/hooks/use-live-change";
import type { FeedbackReasonTag, TurnFeedback } from "@/lib/feedback-types";
import type { Turn } from "@/lib/types";
import { ApiError } from "@/lib/chat/api";
import { interpolate } from "@/i18n/interpolate";
import { numberContext } from "@/lib/chat/number-context";
import { canon } from "@/lib/chat/number-check";
import { goToNumber } from "@/components/chat/number-mark";
import { useT } from "@/i18n/context";
import { FeedbackPopover } from "@/components/chat/feedback-popover";
import { Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger } from "@/components/ui/menu";

/** トークン数の短い表示（1000 以上は k）。 */
export function formatTokens(tokens: number): string {
  return tokens >= 1000 ? `${(tokens / 1000).toFixed(1).replace(/\.0$/, "")}k` : String(tokens);
}

interface Props {
  tokens: number;
  durationMs: number;
  /** コピーできたら true（記号をチェックに変える） */
  onCopy: () => Promise<boolean>;
  onDownload: () => void;
  onDownloadHtml: () => void;
  onRegenerate: () => void;
  /** 👍 トグル、または 👎/👍 を取り消す（同 rating 再押下）。 */
  onFeedback: (v: "up" | "down") => void;
  /** 👎 の詳細（理由タグ + コメント）送信。 */
  onFeedbackDetail: (v: { reasonTags: FeedbackReasonTag[]; comment: string }) => void;
  feedback: TurnFeedback | null;
  /** messageId 未確定（保存前ライブ）なら操作不可。 */
  feedbackDisabled?: boolean;
}

/**
 * 回答の下の操作。常に見せるのは「コピー・再生成・良い・良くない・その他」の 5 つ（specs/028 R8）。
 * 保存 2 つと所要時間・トークン（技術的な情報）は「その他」のメニューに入れる。
 */
export function AnswerFooter({ tokens, durationMs, onCopy, onDownload, onDownloadHtml, onRegenerate, onFeedback, onFeedbackDetail, feedback, feedbackDisabled }: Props) {
  const { t } = useT();
  const [popoverOpen, setPopoverOpen] = useState(false);
  const [copied, markCopied] = useCopied();
  const copy = async () => {
    if (await onCopy()) markCopied();
  };
  // 評価を付けた瞬間だけ印が跳ねる（開いた時点で付いている評価は動かさない）
  const rated = useLiveChange(feedback?.rating ?? null);
  const pop = (v: "up" | "down") => (rated > 0 && feedback?.rating === v ? "live-bump" : undefined);

  function handleDown() {
    if (feedbackDisabled) return;
    // 既に down のときは取り消し。それ以外は理由ポップオーバーを開く。
    if (feedback?.rating === "down") onFeedback("down");
    else setPopoverOpen(true);
  }
  return (
    <div className="mt-1 flex items-center justify-end gap-0.5">
      <IconButton label={copied ? t.chat.copied : t.chat.copyTitle} className={cn(copied && "text-fg")} onClick={() => void copy()}>
        <IconSwap id={copied ? "done" : "copy"}>
          <Icon name={copied ? "check" : "copy"} size={ICON.sm} />
        </IconSwap>
      </IconButton>
      <IconButton label={t.chat.regenerateTitle} onClick={onRegenerate}>
        <svg viewBox="0 0 16 16" width="12" height="12">
          <path d="M13 8a5 5 0 11-1.5-3.5L13 6V3" stroke="currentColor" strokeWidth="1.4" fill="none" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </IconButton>
      <IconButton
        label={t.chat.feedbackUpTitle}
        aria-pressed={feedback?.rating === "up"}
        className={cn(feedback?.rating === "up" && "text-accent hover:text-accent")}
        disabled={feedbackDisabled}
        onClick={() => onFeedback("up")}
      >
        <svg viewBox="0 0 16 16" width="12" height="12" className={pop("up")} fill={feedback?.rating === "up" ? "currentColor" : "none"}>
          <path d="M3 8h2v6H3zM5 8l3-5c0-1 1.5-1 1.5 0V7h3.5a1 1 0 011 1.3l-1.3 4a1 1 0 01-1 .7H5" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round" />
        </svg>
      </IconButton>
      <FeedbackPopover
        open={popoverOpen}
        onOpenChange={setPopoverOpen}
        initial={feedback?.rating === "down" ? { reasonTags: feedback.reasonTags, comment: feedback.comment } : null}
        onSubmit={(v) => { onFeedbackDetail(v); setPopoverOpen(false); }}
      >
        <IconButton
          label={t.chat.feedbackDownTitle}
          aria-pressed={feedback?.rating === "down"}
          className={cn(feedback?.rating === "down" && "text-danger hover:text-danger")}
          disabled={feedbackDisabled}
          onClick={handleDown}
        >
          <svg viewBox="0 0 16 16" width="12" height="12" className={pop("down")} style={{ transform: "rotate(180deg)" }} fill={feedback?.rating === "down" ? "currentColor" : "none"}>
            <path d="M3 8h2v6H3zM5 8l3-5c0-1 1.5-1 1.5 0V7h3.5a1 1 0 011 1.3l-1.3 4a1 1 0 01-1 .7H5" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round" />
          </svg>
        </IconButton>
      </FeedbackPopover>
      <Menu>
        <MenuTrigger asChild>
          <IconButton label={t.chat.moreActions} icon="more" iconSize={12} />
        </MenuTrigger>
        <MenuContent align="end" side="top">
          <MenuItem icon="download" onSelect={onDownload}>{t.chat.saveMarkdown}</MenuItem>
          <MenuItem icon="code" onSelect={onDownloadHtml}>{t.chat.saveHtml}</MenuItem>
          <MenuSeparator />
          <dl className="m-0 grid grid-cols-[1fr_auto] gap-x-4 gap-y-1.5 px-2.5 py-1.5 text-footnote">
            <dt className="text-muted">{t.chat.answerDetailTime}</dt>
            <dd className="nums m-0 text-right text-fg">{(durationMs / 1000).toFixed(1)} 秒</dd>
            <dt className="text-muted">{t.chat.answerDetailTokens}</dt>
            <dd className="nums m-0 text-right text-fg">{formatTokens(tokens)}</dd>
          </dl>
        </MenuContent>
      </Menu>
    </div>
  );
}

/** 報告できるターンか（保存したメッセージがある）。受付前の取消・runner_lost の失敗では出さない。 */
export function canReport(turn: Turn): boolean {
  return Boolean(turn.messageId) && !turn.unsaved;
}

/** 報告の送信の失敗が「メッセージが保存されていない」（404）か。 */
export function isUnsavedMessage(e: unknown): boolean {
  return e instanceof ApiError && e.status === 404;
}

/**
 * 「問題を報告」（specs/028 R12）。失敗・取消・回答なしの通知に置き、理由「エラー・回答が出ない」を選んだ状態で
 * 報告の欄を開く（利用者は外せる）。送ると評価は「良くない」になる。
 */
export function ReportProblem({ onSubmit }: { onSubmit: (v: { reasonTags: FeedbackReasonTag[]; comment: string }) => void }) {
  const { t } = useT();
  const [open, setOpen] = useState(false);
  return (
    <FeedbackPopover
      open={open}
      onOpenChange={setOpen}
      initial={{ reasonTags: ["error"], comment: null }}
      onSubmit={(v) => { onSubmit(v); setOpen(false); }}
    >
      <Button variant="plain" size="sm" className="shrink-0 text-muted" onClick={() => setOpen(true)}>
        {t.chat.reportProblem}
      </Button>
    </FeedbackPopover>
  );
}

export function CancelledNotice({ onRetry, report }: { onRetry: () => void; report?: React.ReactNode }) {
  const { t } = useT();
  return (
    <div className="flex items-center gap-2.5 rounded-card border-[0.5px] border-dashed border-divider-strong bg-surface-2 px-3.5 py-2.5 text-body text-muted">
      <svg viewBox="0 0 16 16" width="14" height="14">
        <rect x="3" y="3" width="10" height="10" rx="2" stroke="currentColor" strokeWidth="1.4" fill="none" />
        <path d="M6 6l4 4M10 6l-4 4" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
      </svg>
      <span>{t.chat.cancelledNotice}</span>
      <span className="ml-auto flex items-center gap-1">
        {report}
        <Button variant="plain" size="sm" className="font-semibold" onClick={onRetry}>
          {t.chat.retryRun}
        </Button>
      </span>
    </div>
  );
}

/** 資料を調べたのに引用の無い回答（小さいモデルで起きる）。内容を確かめるよう促す。 */
export function UncitedNotice() {
  const { t } = useT();
  return (
    <div className="flex items-start gap-2.5 card-sunken px-3.5 py-2.5 text-footnote text-muted">
      <svg viewBox="0 0 16 16" width="14" height="14" className="mt-px shrink-0" aria-hidden>
        <path d="M8 2.5l6 10.5H2z" stroke="currentColor" strokeWidth="1.3" fill="none" strokeLinejoin="round" />
        <path d="M8 6.5v3M8 11.2v.1" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
      </svg>
      <span>
        <strong className="font-semibold text-fg">{t.chat.noAnswerUncited}</strong>
        {t.chat.noAnswerUncitedHint}
      </span>
    </div>
  );
}

/** 一度に出す数字の数（残りは「ほか N 個」。specs/043 R9） */
const NUMBERS_SHOWN = 8;

/**
 * 回答の数字のうち、資料・計算結果に見当たらなかったもの（specs/026 R16）。
 * 見出しに件数を書き、数字は回答の中の前後の文と一緒に出す（数字そのものを件数と読み違えないように。specs/043 R7・R8）。
 */
export function UnverifiedNumbersNotice({ numbers, answer = "" }: { numbers: string[]; answer?: string }) {
  const { t } = useT();
  if (numbers.length === 0) return null;
  const shown = numbers.slice(0, NUMBERS_SHOWN);
  return (
    <div className="card-sunken px-3.5 py-2 text-footnote text-muted">
      <div className="flex items-center gap-2">
        <svg viewBox="0 0 16 16" width="14" height="14" className="shrink-0" aria-hidden>
          <path d="M8 2.5l6 10.5H2z" stroke="currentColor" strokeWidth="1.3" fill="none" strokeLinejoin="round" />
          <path d="M8 6.5v3M8 11.2v.1" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
        </svg>
        <strong className="font-semibold text-fg">
          {interpolate(t.chat.unverifiedNumbersCount, { n: String(numbers.length) })}
        </strong>
        <span>{t.chat.unverifiedNumbersHint}</span>
      </div>
      <ul className="mt-1.5 space-y-1 pl-[22px]">
        {shown.map((n) => {
          const c = numberContext(answer, n);
          return (
            <li key={n} className="text-fg-2">
              {c ? (
                // 押すと本文のその数字まで送る（specs/054 R9）
                <button
                  type="button"
                  className="cursor-pointer rounded-[4px] border-0 bg-transparent p-0 text-left text-inherit outline-none hover:text-fg focus-visible:ring-2 focus-visible:ring-accent/50"
                  onClick={(e) => goToNumber(e.currentTarget, canon(n))}
                >
                  {c.before}
                  <mark className="bg-transparent font-semibold tabular-nums text-fg underline decoration-danger decoration-wavy decoration-1 underline-offset-[3px]">{n}</mark>
                  {c.after}
                </button>
              ) : (
                <mark className="bg-transparent font-semibold tabular-nums text-fg">{n}</mark>
              )}
            </li>
          );
        })}
        {numbers.length > NUMBERS_SHOWN && (
          <li>{interpolate(t.chat.unverifiedNumbersMore, { n: String(numbers.length - NUMBERS_SHOWN) })}</li>
        )}
      </ul>
    </div>
  );
}

/** 生成に失敗したターン（理由とやり直し）。 */
export function ErrorNotice({ message, onRetry, report }: { message?: string; onRetry: () => void; report?: React.ReactNode }) {
  const { t } = useT();
  return (
    <div role="alert" className="flex items-center gap-2.5 rounded-card border-[0.5px] border-danger/40 bg-danger-soft px-3.5 py-2.5 text-body text-danger">
      <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden>
        <circle cx="8" cy="8" r="6" stroke="currentColor" strokeWidth="1.4" fill="none" />
        <path d="M8 4.8v3.6M8 10.8v.4" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
      </svg>
      {/* 「モデルごとの理由」のように複数行で届くことがある */}
      <span className="min-w-0 flex-1 whitespace-pre-line [overflow-wrap:anywhere]">{message || t.chat.runFailedNotice}</span>
      {report}
      <Button variant="plain" size="sm" className="font-semibold" onClick={onRetry}>
        {t.chat.retryRun}
      </Button>
    </div>
  );
}
