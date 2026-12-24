/**
 * 引用した箇所が、回答の後の改訂で変わったことの知らせ（specs/057 R13〜R15）。
 * 変わった文だけを示し、回答が正しいかの判断はしない。元の回答は書き換えない。
 */
import { Icon } from "@/components/icons";
import { ChangeRow } from "@/components/revisions/changes";
import { Button } from "@/components/ui/button";
import type { CitedRevision, RevisedAnswer } from "@/lib/chat/api";
import { t } from "@/i18n";
import { interpolate } from "@/i18n/interpolate";

/** 1 つの文書で見せる文の数（残りは変更点の画面で見る） */
const ROWS = 3;

export function RevisionNotice({
  revised,
  onAskAgain,
  onShowChanges,
}: {
  revised: RevisedAnswer;
  /** 未指定（生成中など）なら出さない */
  onAskAgain?: () => void;
  onShowChanges: (item: CitedRevision) => void;
}) {
  return (
    <div role="note" className="flex gap-2.5 card-sunken px-3.5 py-2.5 text-footnote text-fg-2">
      <Icon name="layers" size={14} className="mt-[3px] shrink-0 text-muted" />
      <div className="min-w-0 flex-1">
        <p className="m-0 text-body font-semibold leading-[1.6] text-fg">{t.revisions.answerRevised}</p>
        {revised.items.map((i) => (
          <div key={i.old.id} className="mt-1.5">
            {i.rows.slice(0, ROWS).map((r, k) => (
              <ChangeRow key={k} row={r} className="line-clamp-3 leading-[1.75]" />
            ))}
            {i.rows.length > ROWS && <p className="m-0 nums text-muted">{interpolate(t.revisions.moreRows, { n: i.rows.length - ROWS })}</p>}
            <button
              type="button"
              onClick={() => onShowChanges(i)}
              title={t.revisions.showChanges}
              className="mt-0.5 block max-w-full cursor-pointer truncate rounded-[4px] border-0 bg-transparent p-0 text-left text-caption text-muted underline decoration-divider-strong underline-offset-[3px] outline-none hover:text-fg focus-visible:ring-2 focus-visible:ring-accent/50"
            >
              {interpolate(t.revisions.answerSource, { old: i.old.filename, current: i.current.filename })}
            </button>
          </div>
        ))}
        {onAskAgain && (
          <Button variant="secondary" size="sm" onClick={onAskAgain} className="mt-2">
            {t.revisions.askAgain}
          </Button>
        )}
      </div>
    </div>
  );
}
