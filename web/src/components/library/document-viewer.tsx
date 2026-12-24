"use client";

/** 文書ビューア（specs/007-document-viewer）。ライブラリの上に重ねて、解析結果（章ごとの整形表示・目次）と原本を読む。
 * - 章は 50 件ずつ読み、末尾が見えたら続きを読む（R4）。目次から未読の章へ飛ぶときはそこまで読み足す。
 * - 「この文書に質問」で検索範囲をこの文書に絞ってチャットへ戻る（R9）。 */
import { Changes } from "@/components/revisions/changes";
import { useChanges } from "@/components/revisions/use-changes";
import { ErrorText } from "@/components/ui/data-list";
import { ListSkeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { FileTile } from "@/components/ui/file-tile";
import { m } from "motion/react";
import { DURATION, EASE } from "@/lib/motion";
import { useCallback, useEffect, useRef, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button, IconButton } from "@/components/ui/button";
import { Icon } from "@/components/icons";
import { OriginalPreview } from "@/components/documents/original-preview";
import { InspectPane } from "@/components/library/inspect-pane";
import { RenderedSectionBody } from "@/components/sources/rendered-section-body";
import { ApiError } from "@/lib/chat/api";
import { getTextPreviewKind } from "@/lib/file-types";
import { libraryApi, originalUrl, type DocumentOut, type OutlineSection, type SectionOut } from "@/lib/library/api";
import { docStatus, formatBytes } from "@/lib/library/view";
import { activeSectionId, outlineIndent, pipeTablesToHtml, resolveAssets } from "@/lib/library/viewer";
import { cn } from "@/lib/utils";
import { t } from "@/i18n";
import { interpolate } from "@/i18n/interpolate";

const PAGE = 50;
const TEXT_LIMIT = 1024 * 1024;

type Tab = "parsed" | "changes" | "inspect" | "original";

export interface DocumentViewerProps {
  doc: DocumentOut;
  kbName: string;
  onClose: () => void;
  onAsk: (doc: DocumentOut) => void;
  /** 管理者なら Docling の生 JSON へのリンクを出す（specs/030 R4） */
  isAdmin?: boolean;
  /** 指定すると「解析の確認」を、この章のチャンクを選んだ状態で開く（回答の出典から。specs/030 R13） */
  initialSectionId?: string | null;
  /** 指定すると「変更点」を、この古い版と比べた状態で開く（specs/057） */
  compareWith?: string | null;
  /** 前の版・改訂版へ移る */
  onOpenVersion?: (documentId: string) => void;
}

export function DocumentViewer({ doc: initial, kbName, onClose, onAsk, isAdmin = false, initialSectionId = null, compareWith = null, onOpenVersion }: DocumentViewerProps) {
  const [doc, setDoc] = useState(initial);
  const ready = doc.status === "ready";
  const [tab, setTab] = useState<Tab>(!ready ? "original" : compareWith ? "changes" : initialSectionId ? "inspect" : "parsed");
  const [outlineOpen, setOutlineOpen] = useState(false);
  const st = docStatus(doc.status);
  // 比べる古い版。回答が引用した版か、登録済みの前の版
  const against = compareWith ?? doc.previous?.id ?? null;

  // 状態・件数は開いた時点の最新を取り直す
  useEffect(() => {
    let alive = true;
    libraryApi.document(initial.id).then(
      (d) => alive && setDoc(d),
      () => {},
    );
    return () => {
      alive = false;
    };
  }, [initial.id]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented) onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  const facts = [
    kbName,
    st.label,
    doc.page_count ? interpolate(t.viewer.pageCount, { page_count: doc.page_count }) : null,
    ready ? interpolate(t.viewer.chunkCount, { chunk_count: doc.chunk_count }) : null,
    formatBytes(doc.size),
  ].filter(Boolean);

  return (
    <m.div
      role="dialog"
      // eslint-disable-next-line no-restricted-syntax -- 文書ビューアは画面全体を置き換える独立したビューで、ダイアログの見た目に収まらない
      aria-modal="true"
      aria-label={doc.filename}
      // 少し下から上がって現れ、閉じるときは下がって消える（呼び出し側の AnimatePresence が閉じる動きを待つ）
      initial={{ opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: 16, transition: { duration: DURATION.exit, ease: EASE.in } }}
      className="fixed inset-0 z-[200] grid grid-cols-[minmax(0,1fr)] grid-rows-[auto_auto_minmax(0,1fr)] bg-bg"
    >
      <header className="flex h-[56px] items-center gap-2.5 border-b-[0.5px] border-divider px-4 max-md:h-[52px] max-md:gap-1.5 max-md:px-2">
        <IconButton label={t.common.close} icon="chevronLeft" iconSize={16} onClick={onClose} className="h-[34px] w-[34px] text-fg" />
        <FileTile filename={doc.filename} className="max-md:hidden" />
        <div className="min-w-0 flex-1">
          <h2 className="m-0 truncate text-callout font-semibold text-fg" title={doc.filename}>
            {doc.filename}
          </h2>
          <div className="flex min-w-0 items-center gap-1.5 text-caption text-muted">
            <span className="truncate">{facts.join(" · ")}</span>
            {ready && !!doc.parse_warnings && (
              <button onClick={() => setTab("inspect")} title={t.viewer.openInspect} className="shrink-0 rounded-full">
                <Badge tone="danger">{interpolate(t.library.parseWarnings, { parse_warnings: doc.parse_warnings })}</Badge>
              </button>
            )}
          </div>
        </div>
        <IconButton asChild label={t.viewer.openOriginalTab} className="h-8 w-8">
          <a href={originalUrl(doc.id)} target="_blank" rel="noopener">
            <Icon name="external" size={14} />
          </a>
        </IconButton>
        <IconButton asChild label={t.common.download} className="h-8 w-8">
          <a href={originalUrl(doc.id)} download={doc.filename}>
            <Icon name="download" size={14} />
          </a>
        </IconButton>
        <Button variant="primary" size="md"
          disabled={!ready}
          onClick={() => onAsk(doc)}
          title={ready ? undefined : t.viewer.askAfterParse}
          className="max-md:px-2.5"
        >
          <Icon name="chat" size={13} />
          <span className="max-md:hidden">{t.viewer.askThisDoc}</span>
          <span className="hidden max-md:inline">{t.viewer.askShort}</span>
        </Button>
      </header>

      <Tabs value={tab} onValueChange={(v) => setTab(v as Tab)} className="contents">
        <div className="flex items-center gap-1 border-b-[0.5px] border-divider px-4 py-2 max-md:px-2">
          {ready && (
            <IconButton
              label={t.viewer.outline}
              icon="menu"
              aria-expanded={outlineOpen}
              onClick={() => setOutlineOpen((x) => !x)}
              className={cn("mr-1 hidden", tab === "parsed" && "max-md:inline-flex")}
            />
          )}
          <TabsList aria-label={t.viewer.tabsLabel}>
            {(
              [
                ["parsed", t.viewer.tabParsed],
                ["changes", t.revisions.tabChanges],
                ["inspect", t.viewer.tabInspect],
                ["original", t.viewer.tabOriginal],
              ] as const
            )
              .filter(([key]) => (key === "inspect" ? ready : key === "changes" ? ready && against : true))
              .map(([key, label]) => (
                <TabsTrigger key={key} value={key}>
                  {label}
                </TabsTrigger>
              ))}
          </TabsList>
          {doc.next ? (
            <div className="ml-auto flex min-w-0 items-center gap-2 pl-2">
              <Badge title={interpolate(t.revisions.oldVersionHint, { name: doc.next.filename })}>{t.revisions.oldVersion}</Badge>
              <Button variant="secondary" size="sm" title={doc.next.filename} onClick={() => onOpenVersion?.(doc.next!.id)}>
                {t.revisions.openCurrent}
              </Button>
            </div>
          ) : (
            doc.previous && (
              <Button variant="ghost" size="sm" title={doc.previous.filename} onClick={() => onOpenVersion?.(doc.previous!.id)} className="ml-auto text-muted">
                {t.revisions.openPrevious}
              </Button>
            )
          )}
        </div>

        <div className="min-h-0">
          <TabsContent value="parsed" className="h-full outline-none">
            {ready ? (
              <ParsedPane docId={doc.id} outlineOpen={outlineOpen} onCloseOutline={() => setOutlineOpen(false)} />
            ) : (
              <NotReady status={doc.status} onShowOriginal={() => setTab("original")} />
            )}
          </TabsContent>
          {ready && against && (
            <TabsContent value="changes" className="h-full overflow-y-auto outline-none">
              <ChangesPane docId={doc.id} against={against} />
            </TabsContent>
          )}
          {ready && (
            <TabsContent value="inspect" className="h-full outline-none">
              <InspectPane doc={doc} isAdmin={isAdmin} initialSectionId={initialSectionId} />
            </TabsContent>
          )}
          <TabsContent value="original" className="h-full outline-none">
            <OriginalPane doc={doc} onShowParsed={ready ? () => setTab("parsed") : undefined} />
          </TabsContent>
        </div>
      </Tabs>
    </m.div>
  );
}

function ChangesPane({ docId, against }: { docId: string; against: string }) {
  const result = useChanges(docId, against);
  return (
    <div className="mx-auto max-w-[820px] px-8 pb-24 pt-6 max-md:px-4">
      {!result ? (
        <ListSkeleton rows={6} />
      ) : "error" in result ? (
        <ErrorText>{result.error}</ErrorText>
      ) : (
        <>
          <p className="m-0 mb-5 truncate text-footnote text-muted" title={result.data.old.filename}>
            {interpolate(t.revisions.comparing, { old: result.data.old.filename })}
          </p>
          <Changes changes={result.data} />
        </>
      )}
    </div>
  );
}

function NotReady({ status, onShowOriginal }: { status: string; onShowOriginal: () => void }) {
  const failed = status === "error" || status === "cancelled";
  return (
    <div className="grid h-full place-items-center p-8 text-center">
      <div className="max-w-[360px]">
        <div className="mb-1.5 text-body font-semibold text-fg">
          {failed ? t.viewer.parseFailedTitle : t.viewer.parsingTitle}
        </div>
        <div className="mb-4 text-footnote leading-[1.6] text-muted">
          {failed
            ? t.viewer.parseFailedBody
            : t.viewer.parsingBody}
        </div>
        <Button variant="secondary" size="sm"
          onClick={onShowOriginal}
        >
          {t.viewer.showOriginal}
        </Button>
      </div>
    </div>
  );
}

// ── 整形表示 ─────────────────────────────────────────────────────────────

function ParsedPane({
  docId,
  outlineOpen,
  onCloseOutline,
}: {
  docId: string;
  outlineOpen: boolean;
  onCloseOutline: () => void;
}) {
  const [outline, setOutline] = useState<OutlineSection[] | null>(null);
  const [sections, setSections] = useState<SectionOut[]>([]);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [active, setActive] = useState<string | null>(null);
  const loading = useRef(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const sentinelRef = useRef<HTMLDivElement>(null);
  const loadedRef = useRef<SectionOut[]>([]);
  const doneRef = useRef(false);

  /** 少なくとも count 件まで読む（目次から飛ぶとき・末尾が見えたとき）。 */
  const loadUntil = useCallback(
    async (count: number) => {
      if (loading.current) return;
      loading.current = true;
      try {
        while (!doneRef.current && loadedRef.current.length < count) {
          const offset = loadedRef.current.length;
          const limit = Math.min(100, Math.max(PAGE, count - offset));
          const page = await libraryApi.sections(docId, offset, limit);
          loadedRef.current = [...loadedRef.current, ...page];
          if (page.length < limit) doneRef.current = true;
          setSections(loadedRef.current);
          setDone(doneRef.current);
        }
      } catch (e) {
        setError(e instanceof ApiError ? e.message : t.viewer.bodyLoadFailed);
      } finally {
        loading.current = false;
      }
    },
    [docId],
  );

  useEffect(() => {
    let alive = true;
    libraryApi.outline(docId).then(
      (o) => alive && setOutline(o),
      () => alive && setOutline([]),
    );
    void loadUntil(PAGE);
    return () => {
      alive = false;
    };
  }, [docId, loadUntil]);

  // 末尾が見えたら続きを読む
  useEffect(() => {
    const el = sentinelRef.current;
    if (!el || done) return;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((x) => x.isIntersecting)) void loadUntil(loadedRef.current.length + PAGE);
      },
      { root: scrollRef.current, rootMargin: "600px 0px" },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [done, loadUntil, sections.length]);

  const onScroll = () => {
    const root = scrollRef.current;
    if (!root) return;
    const tops = Array.from(root.querySelectorAll<HTMLElement>("[data-section-id]")).map((el) => ({
      id: el.dataset.sectionId!,
      top: el.offsetTop,
    }));
    setActive(activeSectionId(tops, root.scrollTop));
  };
  useEffect(onScroll, [sections.length]);

  const jump = async (index: number, id: string) => {
    onCloseOutline();
    if (loadedRef.current.length <= index) await loadUntil(index + 1);
    requestAnimationFrame(() => {
      const el = scrollRef.current?.querySelector<HTMLElement>(`[data-section-id="${id}"]`);
      if (el && scrollRef.current) scrollRef.current.scrollTo({ top: el.offsetTop - 12, behavior: "smooth" });
    });
  };

  const indents = outline ? outlineIndent(outline) : [];
  const toc = (
    <nav aria-label={t.viewer.outline} className="flex flex-col gap-px p-2">
      <div className="px-2 pb-1.5 pt-1 eyebrow">{t.viewer.outline}</div>
      {outline === null ? (
        <div className="px-2 py-1 text-footnote text-muted">{t.common.loading}</div>
      ) : outline.length === 0 ? (
        <div className="px-2 py-1 text-footnote text-muted">{t.viewer.noHeadings}</div>
      ) : (
        outline.map((s, i) => (
          <button
            key={s.id}
            onClick={() => void jump(i, s.id)}
            aria-current={active === s.id ? "location" : undefined}
            style={{ paddingLeft: 8 + indents[i]! * 12 }}
            className={cn(
              "flex w-full items-baseline gap-2 rounded-control py-1.5 pr-2 text-left text-footnote leading-[1.45]",
              active === s.id ? "bg-accent-soft font-medium text-fg" : "text-fg-2 hover:bg-divider",
            )}
          >
            <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{headingOf(s.heading_path) || t.viewer.untitledSection}</span>
            {s.page_start != null && <span className="shrink-0 nums text-mini text-muted-2">p.{s.page_start}</span>}
          </button>
        ))
      )}
    </nav>
  );

  return (
    <div className="relative grid h-full grid-cols-[260px_minmax(0,1fr)] max-md:grid-cols-[minmax(0,1fr)]">
      <aside className="min-h-0 overflow-y-auto border-r-[0.5px] border-divider max-md:hidden">{toc}</aside>
      {outlineOpen && (
        <div className="absolute inset-0 z-[5] hidden bg-[rgba(20,18,15,0.35)] max-md:block" onClick={onCloseOutline}>
          <aside
            onClick={(e) => e.stopPropagation()}
            className="h-full w-[min(300px,85vw)] animate-pop-in overflow-y-auto border-r-[0.5px] border-divider bg-surface shadow-e3"
          >
            {toc}
          </aside>
        </div>
      )}
      <div ref={scrollRef} onScroll={onScroll} className="relative min-h-0 overflow-y-auto">
        <div className="mx-auto max-w-[820px] px-8 pb-24 pt-6 max-md:px-4">
          {sections.map((s) => (
            <section key={s.id} data-section-id={s.id} className="border-b-[0.5px] border-divider py-5 last:border-b-0">
              <SectionHeading section={s} />
              <RenderedSectionBody body={pipeTablesToHtml(resolveAssets(s.text, docId))} className="text-body" />
            </section>
          ))}
          {error ? (
            <div className="py-6 text-center text-footnote text-danger">
              {error}
              <button
                onClick={() => {
                  setError(null);
                  void loadUntil(loadedRef.current.length + PAGE);
                }}
                className="ml-2 underline"
              >
                {t.common.tryAgain}
              </button>
            </div>
          ) : !done ? (
            <div ref={sentinelRef} className="grid h-20 place-items-center">
              <Spinner size="md" label={t.common.loading} />
            </div>
          ) : sections.length === 0 ? (
            <div className="py-16 text-center text-body text-muted">{t.viewer.noBody}</div>
          ) : null}
        </div>
      </div>
    </div>
  );
}

/** heading_path（「章 > 節」）の最後の見出し。 */
function headingOf(path: string): string {
  const parts = path.split(/\s*>\s*/).filter(Boolean);
  return parts[parts.length - 1] ?? "";
}

function SectionHeading({ section: s }: { section: SectionOut }) {
  const parts = s.heading_path.split(/\s*>\s*/).filter(Boolean);
  const title = parts.pop();
  const pages =
    s.page_start == null ? null : s.page_end && s.page_end !== s.page_start ? `p.${s.page_start}–${s.page_end}` : `p.${s.page_start}`;
  if (!title && !pages) return null;
  return (
    <div className="mb-2.5">
      {parts.length > 0 && <div className="mb-0.5 truncate text-caption text-muted-2">{parts.join(" › ")}</div>}
      <div className="flex items-baseline gap-2">
        {title && (
          <h3 className={cn("m-0 min-w-0 flex-1 font-bold text-fg", s.level <= 1 ? "text-title" : s.level === 2 ? "text-headline" : "text-callout")}>
            {title}
          </h3>
        )}
        {pages && <span className="ml-auto shrink-0 nums text-mini text-muted-2">{pages}</span>}
      </div>
    </div>
  );
}

// ── 原本 ─────────────────────────────────────────────────────────────────

function OriginalPane({ doc, onShowParsed }: { doc: DocumentOut; onShowParsed?: () => void }) {
  const kind = getTextPreviewKind(doc.filename);
  if (kind) return <TextOriginal docId={doc.id} kind={kind} />;
  return <OriginalPreview docId={doc.id} filename={doc.filename} onShowParsed={onShowParsed} />;
}

/** テキスト系の原本を文字列として見せる（R8: 1 MB まで）。 */
function TextOriginal({ docId, kind }: { docId: string; kind: string }) {
  const [state, setState] = useState<{ text: string; truncated: boolean } | { error: string } | null>(null);

  useEffect(() => {
    const ctrl = new AbortController();
    (async () => {
      const res = await fetch(originalUrl(docId), { signal: ctrl.signal });
      if (!res.ok || !res.body) throw new Error(String(res.status));
      const reader = res.body.getReader();
      const chunks: Uint8Array[] = [];
      let size = 0;
      let truncated = false;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        chunks.push(value);
        size += value.length;
        if (size > TEXT_LIMIT) {
          truncated = true;
          await reader.cancel();
          break;
        }
      }
      const buf = new Uint8Array(Math.min(size, TEXT_LIMIT));
      let at = 0;
      for (const c of chunks) {
        const part = c.subarray(0, Math.min(c.length, buf.length - at));
        buf.set(part, at);
        at += part.length;
        if (at >= buf.length) break;
      }
      let text = new TextDecoder("utf-8").decode(buf);
      if (kind === "json" && !truncated) {
        try {
          text = JSON.stringify(JSON.parse(text), null, 2);
        } catch {
          // 整形できなければそのまま
        }
      }
      setState({ text, truncated });
    })().catch((e: unknown) => {
      if (!ctrl.signal.aborted) setState({ error: e instanceof Error ? e.message : "" });
    });
    return () => ctrl.abort();
  }, [docId, kind]);

  if (state === null) {
    return (
      <div className="px-8 py-6 max-md:px-4">
        <ListSkeleton rows={6} />
      </div>
    );
  }
  if ("error" in state) {
    return <div className="grid h-full place-items-center text-footnote text-danger">{t.viewer.originalLoadFailed}</div>;
  }
  const mono = kind !== "markdown";
  return (
    <div className="h-full overflow-auto">
      {state.truncated && (
        <div className="sticky top-0 border-b-[0.5px] border-divider bg-surface-2 px-4 py-2 text-caption text-muted">
          {interpolate(t.viewer.textTruncated, { TEXT_LIMIT: formatBytes(TEXT_LIMIT) })}
        </div>
      )}
      <pre
        className={cn(
          "m-0 mx-auto max-w-[900px] whitespace-pre-wrap px-8 py-6 text-fg-2 [overflow-wrap:anywhere] max-md:px-4",
          mono ? "font-mono text-footnote leading-[1.6]" : "font-sans text-body leading-[1.75]",
        )}
      >
        {state.text}
      </pre>
    </div>
  );
}
