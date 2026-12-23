"use client";

import { createContext, useContext, useMemo, useState } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import rehypeKatex from "rehype-katex";
import { cn } from "@/lib/utils";
import type { CitationStyle } from "@/lib/types";
import { useT } from "@/i18n/context";
import { interpolate } from "@/i18n/interpolate";
import { remarkCitations } from "@/components/chat/remark-citations";
import { remarkBr } from "@/components/chat/remark-br";
import { remarkLead } from "@/components/chat/remark-lead";
import { remarkStrong } from "@/components/chat/remark-strong";
import { sealClass } from "@/components/ui/seal";
import { linkEvidence, showEvidence } from "@/components/chat/evidence-link";
import { remarkNumbers } from "@/components/chat/remark-numbers";
import { rehypeDigitCommas } from "@/lib/tex";
import { NumberMark, NumbersContext } from "@/components/chat/number-mark";
import { splitForFade } from "@/lib/chat/evidence";
import type { NumberCheck } from "@/lib/chat/number-check";

export interface AnswerMarkdownProps {
  text: string;
  /** occ: 同じ番号の何度目の印か（どの文の根拠か） */
  onCite: (n: number, occ: number) => void;
  citationStyle: CitationStyle;
  /** 生成中（届いた文字を淡く出す） */
  streaming?: boolean;
  /** 数字の照合の結果。確定した回答の数字に印を付ける（specs/054） */
  numbers?: NumberCheck | null;
  className?: string;
}

function citeBtnClass(style: CitationStyle, quiet: boolean) {
  const base =
    "inline-flex cursor-pointer items-center justify-center border-0 font-mono leading-none transition-[background,transform] duration-100 hover:-translate-y-px";
  if (style === "chip")
    return cn(base, "mx-0.5 h-[18px] rounded-control border border-accent-soft bg-surface px-[5px] text-mini font-semibold text-accent hover:bg-accent-soft");
  if (style === "pill")
    return cn(base, "mx-0.5 h-[18px] rounded-full bg-accent-fill px-[7px] text-mini font-semibold text-white");
  // numbered: 朱の印（specs/025 R43）。ふだんは淡く、ホバー・連動（data-on）で朱の塗りになる（specs/042 R2）。
  // 並ぶと本文より目立つので、大きさ・位置は動かさない。直前と同じ番号は色も付けない（specs/053 R12）。
  // 原本の窓が見せている箇所の印（data-active）は、窓が出ている幅でだけ塗りにする
  return cn(
    sealClass({ size: "sm", tone: quiet ? "quiet" : "soft" }),
    "mx-0.5 cursor-pointer border-0 align-[2px] outline-none hover:bg-accent-fill hover:text-white focus-visible:ring-2 focus-visible:ring-accent/50 @[760px]:data-[active]:bg-accent-fill @[760px]:data-[active]:text-white",
  );
}

/** 連動（data-on）の見え方。番号の印は塗りに変わるだけ（Seal の soft）、ほかの形は今までどおり少し浮く */
function citeOnClass(style: CitationStyle) {
  return style === "numbered" ? "" : "data-[on]:-translate-y-px data-[on]:scale-110 data-[on]:shadow-[0_0_0_4px_var(--accent-soft)]";
}

/** 引用番号ボタン。クリックで該当出典を開く（onCite）。ホバー・フォーカスで同じ番号の根拠を光らせ、原本の窓をその箇所へ移す。 */
function CitationButton({ n, occ, quiet, style, onCite }: {
  n: number;
  /** 同じ番号の何度目の印か（どの文の根拠かを見分ける。specs/053） */
  occ: number;
  quiet: boolean;
  style: CitationStyle;
  onCite: (n: number, occ: number) => void;
}) {
  const { t } = useT();
  const link = (on: boolean) => (e: { currentTarget: Element }) => {
    linkEvidence(e.currentTarget, n, on);
    if (on) showEvidence(e.currentTarget, { n, occ });
  };
  return (
    <button
      data-cite={n}
      data-occ={occ}
      className={cn(citeBtnClass(style, quiet), citeOnClass(style))}
      title={interpolate(t.chat.openCitation, { n: String(n) })}
      onClick={() => onCite(n, occ)}
      onPointerEnter={link(true)}
      onPointerLeave={link(false)}
      onFocus={link(true)}
      onBlur={link(false)}
    >
      {style === "chip" ? `[${n}]` : n}
    </button>
  );
}

/**
 * 生成中の回答の文字を小分けにして <span class="stream-tok"> で包む rehype プラグイン（specs/025 R20）。
 * 新しく増えた span だけが淡く現れる（前の span は React が同じ要素として残すので出し直しにならない）。
 * コード・数式の中は包まない。@types/hast は未宣言の依存なので、必要最小限の局所型で扱う。
 */
interface HastNode {
  type: string;
  tagName?: string;
  value?: string;
  properties?: Record<string, unknown>;
  children?: HastNode[];
}
const NO_FADE = new Set(["code", "pre", "svg", "math"]);
function fadeIn(node: HastNode): void {
  if (!node.children) return;
  const cls = node.properties?.className;
  if (node.tagName && (NO_FADE.has(node.tagName) || (Array.isArray(cls) && cls.some((c) => String(c).startsWith("katex"))))) return;
  node.children = node.children.flatMap((child) => {
    if (child.type !== "text" || !child.value) {
      fadeIn(child);
      return [child];
    }
    return splitForFade(child.value).map((part) =>
      /^\s+$/.test(part)
        ? { type: "text", value: part }
        : { type: "element", tagName: "span", properties: { className: ["stream-tok"] }, children: [{ type: "text", value: part }] },
    );
  });
}
function rehypeStreamFade() {
  return (tree: HastNode): void => fadeIn(tree);
}

/**
 * 回答本文にインライン表示された markdown 画像を描画する。
 * セキュリティ: 自社アセット (/api/documents/...) のみ描画する。外部 URL や
 * 未解決の相対パスは、悪意ある文書に誘導されたエージェントによる外部取得・
 * 情報漏洩の経路になりうるため画像化せずテキストとして扱う。
 */
function AnswerImage({ src, alt }: { src: string; alt: string }) {
  const [failed, setFailed] = useState(false);
  const { t } = useT();
  if (!src.startsWith("/api/documents/")) {
    return <span>{alt || src}</span>;
  }
  if (failed) {
    return (
      <span className="text-footnote text-muted">
        {interpolate(t.chat.imageLoadError, { alt: alt ? alt : "" })}
      </span>
    );
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element -- 認証付き動的アセットのため next/image は使わない
    <img
      src={src}
      alt={alt}
      loading="lazy"
      onError={() => setFailed(true)}
      className="my-2 block max-w-full rounded-[8px] border-[0.5px] border-divider"
    />
  );
}

// 見出し/段落/リスト/コード/表/区切り/画像をデザイントークンに合わせて装飾する。
// チャット本文の既定 14.5px に合わせ、見出しは MarkdownView より一段小さく抑える。
const ANSWER_PROSE = [
  // answer-math: 数式の地（globals.css。specs/053 R19）
  "answer-math text-callout leading-[1.7] text-fg-2 [overflow-wrap:anywhere]",
  "[&>*:first-child]:mt-0 [&>*:last-child]:mb-0",
  "[&_h1]:mt-4 [&_h1]:mb-2 [&_h1]:text-title [&_h1]:font-bold [&_h1]:tracking-[-0.005em] [&_h1]:text-fg",
  "[&_h2]:mt-4 [&_h2]:mb-2 [&_h2]:text-headline [&_h2]:font-bold [&_h2]:tracking-[-0.005em] [&_h2]:text-fg",
  "[&_h3]:mt-3.5 [&_h3]:mb-1.5 [&_h3]:text-callout [&_h3]:font-semibold [&_h3]:text-fg",
  "[&_h4]:mt-3 [&_h4]:mb-1 [&_h4]:text-body [&_h4]:font-semibold [&_h4]:text-fg",
  "[&_p]:my-2",
  // 結論（最初の短い段落。remark-lead が付ける。specs/053 R13）
  "[&>p.lead]:mb-3 [&>p.lead]:text-headline [&>p.lead]:leading-[1.7] [&>p.lead]:text-fg",
  "[&_strong]:font-semibold [&_strong]:text-fg",
  "[&_ul]:my-2 [&_ul]:list-disc [&_ul]:pl-5",
  "[&_ol]:my-2 [&_ol]:list-decimal [&_ol]:pl-5",
  "[&_li]:my-0.5 [&_li]:marker:text-muted",
  "[&_blockquote]:my-2 [&_blockquote]:border-l-2 [&_blockquote]:border-divider-strong [&_blockquote]:pl-3 [&_blockquote]:text-muted",
  "[&_code]:rounded [&_code]:bg-surface-2 [&_code]:px-1 [&_code]:py-0.5 [&_code]:font-mono [&_code]:text-footnote",
  "[&_pre]:my-3 [&_pre]:overflow-x-auto [&_pre]:rounded-[8px] [&_pre]:border-[0.5px] [&_pre]:border-divider [&_pre]:bg-surface-2 [&_pre]:p-3",
  "[&_pre_code]:bg-transparent [&_pre_code]:p-0 [&_pre_code]:text-footnote",
  "[&_table]:my-3 [&_table]:block [&_table]:w-fit [&_table]:max-w-full [&_table]:overflow-x-auto [&_table]:border-collapse [&_table]:text-footnote",
  "[&_th]:border-[0.5px] [&_th]:border-divider [&_th]:bg-surface-2 [&_th]:px-2 [&_th]:py-1 [&_th]:text-left [&_th]:font-semibold [&_th]:text-fg",
  "[&_td]:border-[0.5px] [&_td]:border-divider [&_td]:px-2 [&_td]:py-1",
  "[&_hr]:my-4 [&_hr]:border-divider",
  "[&_a]:text-accent [&_a]:underline",
].join(" ");

const CiteContext = createContext<{ onCite: (n: number, occ: number) => void; style: CitationStyle }>({ onCite: () => {}, style: "numbered" });

function AnswerLink({ href, children, ...rest }: React.ComponentProps<"a">) {
  const { onCite, style } = useContext(CiteContext);
  if (typeof href === "string" && href.startsWith("#cite-")) {
    const n = Number(href.slice("#cite-".length));
    // remark-citations が付けた印の並び
    const mark = rest as { "data-occ"?: number | string; "data-quiet"?: unknown };
    if (Number.isFinite(n)) {
      return <CitationButton n={n} occ={Number(mark["data-occ"] ?? 0)} quiet={Boolean(mark["data-quiet"])} style={style} onCite={onCite} />;
    }
  }
  return (
    <a href={href} target="_blank" rel="noopener noreferrer">{children}</a>
  );
}

// 描画のたびに関数を作ると、印のボタンが毎回作り直される（原本の窓が付けた印とフォーカスが消える）ので、外に置く
const COMPONENTS: Components = {
  a: ({ href, children, ...rest }) => <AnswerLink href={href} {...rest}>{children}</AnswerLink>,
  data: ({ value, children }) => <NumberMark value={String(value)}>{children}</NumberMark>,
  img: ({ src, alt }) => <AnswerImage src={typeof src === "string" ? src : ""} alt={alt ?? ""} />,
};

/**
 * チャット回答を完全な Markdown(GFM: 見出し・表・区切り・コード・タスクリスト、
 * および数式)として整形描画する。markdown-lite だった旧 CitedText を置き換える。
 * 引用番号 [N] はクリック可能なボタン、画像は自社アセットのみ描画する。
 * セキュリティ上、生 HTML は描画しない(rehype-raw 不使用)。
 */
export function AnswerMarkdown({ text, onCite, citationStyle, streaming, numbers, className }: AnswerMarkdownProps) {
  const cite = useMemo(() => ({ onCite, style: citationStyle }), [onCite, citationStyle]);
  const check = !streaming && numbers && (numbers.missing.length > 0 || numbers.derived.size > 0) ? numbers : null;
  return (
    <CiteContext.Provider value={cite}>
    <NumbersContext.Provider value={check}>
    <div className={cn(ANSWER_PROSE, className)}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm, remarkMath, remarkStrong, remarkCitations, remarkLead, remarkBr, ...(check ? [[remarkNumbers, check] as [typeof remarkNumbers, NumberCheck]] : [])]}
        rehypePlugins={streaming ? [rehypeDigitCommas, rehypeKatex, rehypeStreamFade] : [rehypeDigitCommas, rehypeKatex]}
        components={COMPONENTS}
      >
        {text}
      </ReactMarkdown>
    </div>
    </NumbersContext.Provider>
    </CiteContext.Provider>
  );
}
