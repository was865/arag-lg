"use client";

/** 原本を画面で見せられないときの面。ダウンロードと、解析した本文への道を出す。 */
import { Button } from "@/components/ui/button";
import { useT } from "@/i18n/context";
import { originalUrl } from "@/lib/library/api";

interface Props {
  docId: string;
  title?: string;
  description?: string;
  onShowParsed?: () => void;
  onRetry?: () => void;
}

export function UnsupportedPreview({ docId, title, description, onShowParsed, onRetry }: Props) {
  const { t } = useT();
  return (
    <div className="grid h-full place-items-center p-8 text-center">
      <div className="max-w-[380px]">
        <div className="mb-1.5 text-body font-semibold text-fg">{title ?? t.documents.unsupportedTitle}</div>
        <div className="mb-4 text-footnote leading-[1.6] text-muted">{description ?? t.documents.unsupportedDescription}</div>
        <div className="flex flex-wrap items-center justify-center gap-2">
          {onRetry && (
            <Button size="sm" onClick={onRetry}>
              {t.documents.convertRetry}
            </Button>
          )}
          <Button asChild variant="secondary" size="sm">
            <a href={originalUrl(docId)} download>
              {t.documents.unsupportedDownload}
            </a>
          </Button>
          {onShowParsed && (
            <Button variant="secondary" size="sm" onClick={onShowParsed}>
              {t.sources.showCitedText}
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
