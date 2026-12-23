"use client";

import { useCallback, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { PanelResizer } from "@/components/sources/panel-resizer";
import { PlainSectionBody, RenderedSectionBody } from "@/components/sources/rendered-section-body";
import { useT } from "@/i18n/context";
import { interpolate } from "@/i18n/interpolate";
import { canPreview, OriginalPreview } from "@/components/documents/original-preview";
import { OfficeOriginal } from "@/components/sources/office-original";
import { PdfOriginal } from "@/components/sources/pdf-original";
import { isConvertibleToPdf, isPdf } from "@/lib/file-types";
import { usePassageMarks } from "@/components/sources/passage-marks";
import type { Look } from "@/lib/chat/passage";
import type { CitationMap, Source, SourceType } from "@/lib/types";
import { IconButton, Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { FigureStrip } from "@/components/chat/answer-figures";
import { Segmented } from "@/components/ui/segmented";
import { SystemRecordLive } from "@/components/chat/tool-steps/system-record-live";

export type RightPanelAction = "open-source" | "download" | "share" | "inspect";

interface Props {
  sources: Source[];
  contextQuery?: string;
  citationMap: CitationMap;
  activeSourceId: string;
  highlightSectionId: string | null;
  /** 引用箇所の中で探す、回答の文（specs/053 R16） */
  look?: Look | null;
  /** 見せ方。開いた所（原本の窓・本文の印）で決めることがあるので、外で持つ（specs/053 R29） */
  view: SourceView;
  onViewChange: (view: SourceView) => void;
  onSetActive: (id: string) => void;
  onClose: () => void;
  /** inspect のときは、引用された章（あれば）を第 3 引数で渡す */
  onAction: (kind: RightPanelAction, source: Source, sectionId?: string | null) => void;
  resizable?: boolean;
  panelWidth?: number;
  onResizeWidth?: (px: number) => void;
  /** 共有ボタンを出すか（共有は P4 以降）。 */
  canShare?: boolean;
  /** 回答のメッセージ id（社内システムの記録を「最新にする」に使う。保存前は無い） */
  messageId?: string;
}

function SourceIcon({ type }: { type: SourceType }) {
  const map: Record<SourceType, React.ReactNode> = {
    meeting: (
      <>
        <rect x="2" y="3" width="12" height="11" rx="1.5" stroke="currentColor" strokeWidth="1.4" fill="none" />
        <path d="M5 2v3M11 2v3M2 7h12" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
      </>
    ),
    wiki: <path d="M3 2.5h8a2 2 0 012 2v9.5a1 1 0 01-1.5.8L8 13l-3.5 1.8a1 1 0 01-1.5-.8V4a1.5 1.5 0 011.5-1.5z" stroke="currentColor" strokeWidth="1.4" fill="none" strokeLinejoin="round" />,
    slack: <path d="M3 9.5a2 2 0 110-4h7a2 2 0 110 4M9.5 3a2 2 0 110 4M6.5 13a2 2 0 110-4M6.5 13V6.5M9.5 7v6.5a2 2 0 102-2" stroke="currentColor" strokeWidth="1.4" fill="none" strokeLinecap="round" />,
    // 社内システム（specs/032）: データベースの円筒
    system: (
      <>
        <ellipse cx="8" cy="4" rx="5" ry="1.8" stroke="currentColor" strokeWidth="1.4" fill="none" />
        <path d="M3 4v8c0 1 2.2 1.8 5 1.8s5-.8 5-1.8V4M3 8c0 1 2.2 1.8 5 1.8s5-.8 5-1.8" stroke="currentColor" strokeWidth="1.4" fill="none" />
      </>
    ),
    doc: (
      <>
        <path d="M4 2h6l3 3v9H4V2z" stroke="currentColor" strokeWidth="1.4" fill="none" strokeLinejoin="round" />
        <path d="M10 2v3h3M6 8h5M6 11h5" stroke="currentColor" strokeWidth="1.3" fill="none" strokeLinecap="round" />
      </>
    ),
  };
  return (
    <svg viewBox="0 0 16 16" width="13" height="13">
      {map[type]}
    </svg>
  );
}

export type SourceView = "html" | "text" | "original";

export function RightPanel({ sources, citationMap, contextQuery, activeSourceId, highlightSectionId, look = null, view, onViewChange, onSetActive, onClose, onAction, resizable, panelWidth = 420, onResizeWidth, canShare = false, messageId }: Props) {
  const { t } = useT();
  const bodyRef = useRef<HTMLDivElement>(null);
  const hlRef = useRef<HTMLDivElement>(null);
  // pdf.js で開けなかった文書。ブラウザの表示に戻す
  const [plainPdf, setPlainPdf] = useState<string | null>(null);

  const active = sources.find((s) => s.id === activeSourceId) || sources[0];
  // ハイライト中セクション → 先頭セクションの順でページを決定。
  const hlSec = active?.sections.find((s) => s.id === highlightSectionId);
  // docling のページ番号は 1 始まりなのでそのまま使う（以前は +1 して 1 ページ後ろ・最終ページなら範囲外を開いていた）
  const pdfPage = Math.max(1, (hlSec?.page ?? active?.sections[0]?.page ?? 1) | 0);
  // 社内システムの結果には原本も解析も無い（specs/032 R20）。表だけを出し、文書の操作は出さない
  const isSystem = active?.type === "system";
  const filename = active?.title || active?.path || "";
  // 原本を画面で見せられない形式（Markdown など）には「原本」を出さない（specs/053 R28）
  const previewable = canPreview(filename);
  const effectiveMode: SourceView = isSystem || (view === "original" && !previewable) ? "html" : view;
  const citedSec = hlSec ?? active?.sections[0];
  const cited = citedSec ? { id: citedSec.id, body: citedSec.body, page: citedSec.page ?? null } : null;

  usePassageMarks(bodyRef, hlRef, look, `${activeSourceId}|${highlightSectionId}|${effectiveMode}`);
  const activeId = active?.id;
  const failPdf = useCallback(() => setPlainPdf(activeId ?? null), [activeId]);

  const citationNum = (id: string) => {
    const entry = Object.entries(citationMap).find(([, c]) => c.sourceId === id);
    return entry ? entry[0] : "?";
  };

  // 位置・幅・出入りの動きは AppShell が受け持つ
  const panelCls =
    "grid min-h-0 min-w-0 overflow-hidden border-l-[0.5px] border-divider bg-bg-2 max-wide:border-l-0";

  // sources はストリーミング完了(done)まで空。空状態でクラッシュしないよう placeholder を出す。
  if (!active) {
    return (
      <div className={cn(panelCls, "grid-rows-[auto_1fr]")}>
        <div className="flex h-[52px] items-center justify-between border-b-[0.5px] border-divider px-4 max-md:px-3.5">
          <span className="inline-flex items-center gap-2 text-body font-semibold text-fg">{t.sources.panelTitle}</span>
          <IconButton label={t.sources.closePanelTitle} onClick={onClose}>
            <svg viewBox="0 0 16 16" width="12" height="12">
              <path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" strokeWidth="1.4" fill="none" strokeLinecap="round" />
            </svg>
          </IconButton>
        </div>
        <div className="grid place-items-center px-6 text-center text-footnote leading-[1.6] text-muted">
          {t.sources.emptyState}
        </div>
      </div>
    );
  }

  return (
    <div className={cn(panelCls, "relative grid-rows-[auto_auto_auto_1fr_auto]")}>
      {resizable && onResizeWidth && <PanelResizer width={panelWidth} onWidth={onResizeWidth} />}
      {/* Head（+ どのターンの出典かを示す文脈ラベル）を 1 グリッドセルにまとめる。 */}
      <div className="min-w-0">
        <div className="flex h-[52px] items-center justify-between border-b-[0.5px] border-divider px-4 max-md:px-3.5">
          <div className="inline-flex min-w-0 items-center gap-2 text-body font-semibold text-fg">
            <svg viewBox="0 0 16 16" width="13" height="13">
              <path d="M3 3h10v10H3z" stroke="currentColor" strokeWidth="1.4" fill="none" />
              <path d="M6 6h4M6 8.5h4M6 11h2" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
            </svg>
            <span>{t.sources.panelTitle}</span>
            <Badge className="nums font-normal">{sources.length}</Badge>
          </div>
          <div className="flex gap-0.5">
            {!isSystem && (
              <IconButton label={t.sources.openInNewTab} onClick={() => onAction("open-source", active)}>
                <svg viewBox="0 0 16 16" width="12" height="12">
                  <path d="M6 3H3v10h10v-3M9 3h4v4M13 3l-6 6" stroke="currentColor" strokeWidth="1.4" fill="none" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </IconButton>
            )}
            <IconButton label={t.sources.closePanelTitle} onClick={onClose}>
              <svg viewBox="0 0 16 16" width="12" height="12">
                <path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" strokeWidth="1.4" fill="none" strokeLinecap="round" />
              </svg>
            </IconButton>
          </div>
        </div>
        {contextQuery && (
          <div className="truncate border-b-[0.5px] border-divider px-4 py-2 text-caption text-muted max-md:px-3.5">
            {interpolate(t.sources.contextLabel, { query: contextQuery })}
          </div>
        )}
      </div>

      {/* Tabs */}
      <div className="flex min-w-0 flex-col gap-0.5 border-b-[0.5px] border-divider px-2 pb-1 pt-2">
        {sources.map((s) => (
          <button
            key={s.id}
            title={s.title}
            onClick={() => onSetActive(s.id)}
            className={cn(
              "flex w-full items-center gap-2 rounded-control px-2.5 py-1.5 text-left text-footnote transition-colors",
              // 選択強調は背景/影/色のみ。font-weight を上げると CJK が合成太字でちぐはぐになる。
              s.id === active.id ? "bg-surface text-fg shadow-e1" : "bg-transparent text-fg-2 hover:bg-divider hover:text-fg",
            )}
          >
            <span className="shrink-0 font-mono text-mini font-semibold text-accent">[{citationNum(s.id)}]</span>
            <span className={cn("grid place-items-center", s.id === active.id ? "text-fg" : "text-muted")}>
              <SourceIcon type={s.type} />
            </span>
            <span className="min-w-0 flex-1 truncate">{s.title}</span>
          </button>
        ))}
      </div>

      {/* Meta */}
      <div className="flex min-w-0 flex-col gap-1 border-b-[0.5px] border-divider bg-surface-2 px-4 py-2.5 max-md:px-3.5">
        {isSystem ? (
          <div className="text-caption text-fg-2">{t.chat.systemSourceNote}</div>
        ) : (
          <div className="flex items-baseline gap-2 text-caption">
            <span className="eyebrow min-w-[32px] font-mono">{t.sources.metaPath}</span>
            <code className="break-all font-mono text-caption text-fg-2">{active.path}</code>
          </div>
        )}
        {active && !isSystem && (
          <Segmented
            label={t.sources.viewModeLabel}
            value={effectiveMode}
            onChange={onViewChange}
            options={[["html", t.sources.viewHtml], ["text", t.sources.viewText], ...(previewable ? [["original", t.documents.tabOriginal] as const] : [])]}
            className="mt-1 self-start"
          />
        )}
      </div>

      {/* Body */}
      <div ref={bodyRef} className={cn("min-w-0 overflow-x-hidden overflow-y-auto", effectiveMode === "original" ? "p-0" : "px-5 pb-6 pt-[18px] max-md:px-3.5")}>
        {effectiveMode === "original" && isPdf(filename) && plainPdf !== active.id ? (
          <PdfOriginal key={active.id} docId={active.id} cited={cited} look={hlSec ? look : null} startPage={pdfPage} onFail={failPdf} />
        ) : effectiveMode === "original" && isConvertibleToPdf(filename) ? (
          <OfficeOriginal key={active.id} docId={active.id} filename={filename} cited={cited} look={hlSec ? look : null} startPage={pdfPage} onShowParsed={() => onViewChange("html")} />
        ) : effectiveMode === "original" ? (
          <OriginalPreview docId={active.id} filename={filename} pdfPage={pdfPage} />
        ) : (
          <>
        <div className="mb-4 flex min-w-0 items-start gap-2.5">
          <span className="pt-[3px] text-muted">
            <SourceIcon type={active.type} />
          </span>
          <h2 className="m-0 min-w-0 text-headline font-bold leading-[1.35] tracking-[-0.01em] text-fg [overflow-wrap:anywhere]">{active.title}</h2>
        </div>
        {active.sections.map((sec) => {
          const isHl = sec.id === highlightSectionId;
          return (
            <div
              key={sec.id}
              ref={isHl ? hlRef : null}
              className={cn(
                "relative mb-2.5 min-w-0 rounded-card border-[0.5px] border-transparent px-3.5 py-3 transition-[background,box-shadow]",
                // 地は白のまま（中の行と値の印を読めるようにする）
                isHl && "animate-hl-pulse border-accent/50 bg-surface",
              )}
            >
              {isHl && (
                <div className="absolute -top-2 left-3 inline-flex items-center gap-1 rounded-full bg-accent-fill px-1.5 py-0.5 text-mini font-semibold uppercase tracking-[0.04em] text-white">
                  <svg viewBox="0 0 12 12" width="9" height="9">
                    <path d="M2 6l3 3 5-5" stroke="currentColor" strokeWidth="2" fill="none" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                  {t.sources.citedSection}
                </div>
              )}
              <h3 className="mb-1.5 min-w-0 text-footnote font-bold tracking-[-0.005em] text-fg [overflow-wrap:anywhere]">{sec.heading}</h3>
              {/* 図の説明はモデルが書いた文（specs/044 R8） */}
              {sec.blockType === "figure" && <Badge className="mb-1.5">{t.sources.figureDescribed}</Badge>}
              {sec.record ? (
                <SystemRecordLive record={sec.record} messageId={messageId} sectionId={sec.id} t={t} />
              ) : effectiveMode === "text" ? (
                <PlainSectionBody body={sec.body} />
              ) : (
                <RenderedSectionBody body={sec.body} blockType={sec.blockType} />
              )}
              {sec.figures && sec.figures.length > 0 && (
                <div className="mt-2.5">
                  <FigureStrip size="sm" items={sec.figures.map((f) => ({ sourceId: active.id, name: f.name, caption: f.caption }))} />
                </div>
              )}
            </div>
          );
        })}
          </>
        )}
      </div>

      {/* Foot（社内システムの結果は、ダウンロード・解析の確認・共有の対象でない） */}
      {!isSystem && (
      <div className="flex min-w-0 items-center gap-1.5 border-t-[0.5px] border-divider px-3.5 py-2.5 max-md:flex-wrap max-md:gap-y-2">
        <Button variant="secondary" size="sm" onClick={() => onAction("download", active)}>
          <svg viewBox="0 0 16 16" width="11" height="11">
            <path d="M8 2v8m0 0l-3-3m3 3l3-3M3 13h10" stroke="currentColor" strokeWidth="1.5" fill="none" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          {t.sources.download}
        </Button>
        <Button variant="secondary" size="sm" onClick={() => onAction("inspect", active, highlightSectionId)}>
          {t.sources.inspect}
        </Button>
{canShare && (
        <Button variant="secondary" size="sm" onClick={() => onAction("share", active)}>
          <svg viewBox="0 0 16 16" width="11" height="11">
            <circle cx="4" cy="8" r="1.5" fill="currentColor" />
            <circle cx="12" cy="4" r="1.5" fill="currentColor" />
            <circle cx="12" cy="12" r="1.5" fill="currentColor" />
            <path d="M5.3 7.3 10.7 4.7M5.3 8.7l5.4 2.6" stroke="currentColor" strokeWidth="1.3" />
          </svg>
          {t.sources.share}
        </Button>
        )}
        <div className="flex-1 max-md:hidden" />
        {typeof active.score === "number" && (
          <span className="nums text-caption text-muted max-md:ml-auto">
            {t.sources.relevance} <strong className="text-accent">{active.score.toFixed(2)}</strong>
          </span>
        )}
      </div>
      )}
    </div>
  );
}
