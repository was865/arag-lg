"use client";

// 原本プレビュー。PDF と画像はブラウザで、Office は変換して表示し、それ以外はダウンロード導線を出す。
import { UnsupportedPreview } from "@/components/documents/unsupported-preview";
import { OfficeOriginal } from "@/components/sources/office-original";
import { isConvertibleToPdf, isImage, isPdf } from "@/lib/file-types";
import { originalUrl } from "@/lib/library/api";

const PDF_VIEW_PARAMS = "toolbar=0&navpanes=0&statusbar=0&view=FitH";

/** 原本を画面で見せられる形式か（specs/053 R28、specs/055 R7） */
export const canPreview = (filename: string): boolean => isPdf(filename) || isImage(filename) || isConvertibleToPdf(filename);

interface OriginalPreviewProps {
  docId: string;
  filename: string;
  pdfPage?: number;
  onShowParsed?: () => void;
}

export function OriginalPreview({ docId, filename, pdfPage, onShowParsed }: OriginalPreviewProps) {
  const url = originalUrl(docId);
  if (isPdf(filename)) {
    const src = `${url}#${pdfPage ? `page=${pdfPage}&` : ""}${PDF_VIEW_PARAMS}`;
    return <iframe key={pdfPage ?? 0} title={filename} src={src} className="h-full w-full border-0" />;
  }
  if (isImage(filename)) {
    return (
      <div className="grid h-full place-items-center p-5">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={url} alt={filename} className="max-h-full max-w-full rounded-control border-[0.5px] border-divider" />
      </div>
    );
  }
  if (isConvertibleToPdf(filename)) return <OfficeOriginal docId={docId} filename={filename} cited={null} look={null} startPage={1} onShowParsed={onShowParsed} />;
  return <UnsupportedPreview docId={docId} onShowParsed={onShowParsed} />;
}
