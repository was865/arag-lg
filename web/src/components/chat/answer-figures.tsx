"use client";

/**
 * 回答に添える原図（specs/044 R6・R7）。引用した節にある図を縮小して並べ、押すと拡大する。
 * 画像は文書のアセット API が配る（閲覧の権限はそこで確かめる。読めなければ「表示できません」）。
 */
import { useState } from "react";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { figureUrl, type AnswerFigure } from "@/lib/chat/figures";
import { useT } from "@/i18n/context";
import { interpolate } from "@/i18n/interpolate";
import { cn } from "@/lib/utils";

type Item = Pick<AnswerFigure, "sourceId" | "name" | "caption"> & { n?: number };

function FigureImage({ item, className }: { item: Item; className?: string }) {
  const { t } = useT();
  const [failed, setFailed] = useState(false);
  if (failed) {
    return (
      <div className={cn("grid place-items-center bg-surface-2 px-2 text-center text-caption text-muted", className)}>
        {t.sources.figureUnavailable}
      </div>
    );
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element -- 認証付きの動的アセットのため next/image は使わない
    <img
      src={figureUrl(item.sourceId, item.name)}
      alt={item.caption || t.sources.figureUntitled}
      loading="lazy"
      onError={() => setFailed(true)}
      className={cn("bg-surface object-contain", className)}
    />
  );
}

/** 原図の縮小の並び。押すと拡大する。 */
export function FigureStrip({ items, size = "md" }: { items: Item[]; size?: "sm" | "md" }) {
  const { t } = useT();
  const [open, setOpen] = useState<Item | null>(null);
  if (items.length === 0) return null;
  const title = (f: Item) => f.caption || t.sources.figureUntitled;
  return (
    <>
      <ul className="m-0 flex min-w-0 list-none flex-wrap gap-2 p-0">
        {items.map((f) => (
          <li key={`${f.sourceId}|${f.name}`} className={size === "sm" ? "w-[132px]" : "w-[180px]"}>
            <button
              type="button"
              onClick={() => setOpen(f)}
              aria-label={interpolate(t.sources.figureEnlarge, { caption: title(f) })}
              className="flex w-full flex-col gap-1 rounded-[8px] text-left outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              <FigureImage
                item={f}
                className={cn(
                  "w-full rounded-[8px] border-[0.5px] border-divider",
                  size === "sm" ? "h-[88px]" : "h-[120px]",
                )}
              />
              <span className="flex min-w-0 items-baseline gap-1 text-caption text-muted">
                {f.n !== undefined && <span className="nums shrink-0 font-semibold text-accent">[{f.n}]</span>}
                <span className="truncate">{title(f)}</span>
              </span>
            </button>
          </li>
        ))}
      </ul>
      <Dialog open={open !== null} onOpenChange={(v) => !v && setOpen(null)}>
        {open && (
          <DialogContent title={title(open)} size="xl">
            <div className="min-h-0 overflow-auto px-5 pb-5">
              <FigureImage item={open} className="max-h-[70vh] w-full rounded-[8px]" />
            </div>
          </DialogContent>
        )}
      </Dialog>
    </>
  );
}

/** 回答の下の原図（根拠のカードの後）。 */
export function AnswerFigures({ items }: { items: AnswerFigure[] }) {
  const { t } = useT();
  if (items.length === 0) return null;
  return (
    <section aria-label={t.chat.figuresHeading} className="flex min-w-0 flex-col gap-2">
      <h3 className="eyebrow m-0">{t.chat.figuresHeading}</h3>
      <FigureStrip items={items} />
    </section>
  );
}
