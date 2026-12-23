"use client";

/**
 * Office の原本（specs/055 R6・R7・R10）。変換した PDF を見せ、変換できなければ、ダウンロードと解析した本文への道を出す。
 * 出典パネルと、ライブラリの文書ビューアで使う。
 */
import { useCallback, useState } from "react";
import { UnsupportedPreview } from "@/components/documents/unsupported-preview";
import { PdfOriginal, type PdfOriginalProps } from "@/components/sources/pdf-original";
import { useT } from "@/i18n/context";
import { isSpreadsheet } from "@/lib/file-types";

interface Props extends Pick<PdfOriginalProps, "docId" | "cited" | "look" | "startPage"> {
  filename: string;
  onShowParsed?: () => void;
}

export function OfficeOriginal({ docId, filename, cited, look, startPage, onShowParsed }: Props) {
  const { t } = useT();
  const [failed, setFailed] = useState<{ broken: boolean } | null>(null);
  // 422 は文書そのものが変換できない。ほかは、変換の容器が忙しい・止まっているなど、後でできるかもしれないもの
  const onFail = useCallback((status: number | null) => setFailed({ broken: status === 422 }), []);
  if (failed)
    return (
      <UnsupportedPreview
        docId={docId}
        title={failed.broken ? t.documents.convertBrokenTitle : t.documents.convertFailedTitle}
        description={failed.broken ? t.documents.convertBrokenDescription : t.documents.convertFailedDescription}
        onShowParsed={onShowParsed}
        onRetry={failed.broken ? undefined : () => setFailed(null)}
      />
    );
  return (
    <PdfOriginal docId={docId} converted={isSpreadsheet(filename) ? "sheet" : "document"} cited={cited} look={look} startPage={startPage} onFail={onFail} />
  );
}
