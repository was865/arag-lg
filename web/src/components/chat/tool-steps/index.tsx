"use client";

/** エージェントの段階の一覧（「詳細」の中身）。段階をまとめ、子の段階とシステムの処理を畳んで出す。
 * 部品は同じフォルダに分けてある: 共通 shared・入力 step-input・出力 step-output・見せ方 step-views・システムの処理 system-fields・表 table-result。 */
import { useState } from "react";
import { SearchDetail, searchHits } from "@/components/chat/search-detail";
import { cn, formatMs } from "@/lib/utils";
import type { ToolCall, ToolView } from "@/lib/types";
import { useT } from "@/i18n/context";
import { interpolate } from "@/i18n/interpolate";
import type { Dictionary } from "@/i18n/dictionary";
import { LeadIcon, StepTime, TOOL_ICONS, hasInputData, inputSectionLabel, isExpandable, outputSectionLabel, sectionLabelCls, stepDurationLabel } from "./shared";
import { ToolInputBlock } from "./step-input";
import { ToolOutputBlock } from "./step-output";
import { SystemCallView } from "./system-call";
import { ToolStepCard, ToolStepLog, ToolStepTimeline, kidsBodyCls } from "./step-views";
import { mergeTargets, needsAttention, rowText, targetText, type TargetsRow } from "@/lib/chat/step-rows";

export interface Props {
  steps: ToolCall[];
  variant: ToolView;
  expandedMap: Record<string, boolean>;
  onToggleStep: (id: string) => void;
  /** 「システムの処理」を最初から開いておく（管理者が報告を読むとき。specs/028 R14） */
  systemOpen?: boolean;
}

/** フラットな steps を「ルート(parentId なし)」と「子(parentId 別)」に分ける。 */
export function groupSteps(steps: ToolCall[]): { roots: ToolCall[]; childrenOf: Map<string, ToolCall[]> } {
  const roots: ToolCall[] = [];
  const childrenOf = new Map<string, ToolCall[]>();
  for (const s of steps) {
    if (s.parentId) {
      const arr = childrenOf.get(s.parentId) ?? [];
      arr.push(s);
      childrenOf.set(s.parentId, arr);
    } else {
      roots.push(s);
    }
  }
  return { roots, childrenOf };
}

/** 行の開く印（▾）。どの行でも同じ幅の欄に置く（specs/042 R21） */
const Chevron = ({ open }: { open: boolean }) => (
  <span className={cn("grid w-4 shrink-0 place-items-center text-muted-2 transition-transform duration-(--duration-fast)", open && "rotate-180")}>
    <svg viewBox="0 0 16 16" width="11" height="11" aria-hidden>
      <path d="M4 6l4 4 4-4" stroke="currentColor" strokeWidth="1.6" fill="none" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  </span>
);

/** 小さい行の形。印・名前・時間・開く印の縦の線は、大きい行（ToolStepCard の inset）と同じ（specs/042 R21） */
const subRowCls =
  "flex w-full items-center gap-2.5 rounded-control border-0 bg-transparent px-2 py-[3px] text-left text-caption text-fg-2 outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent/50";
/** 開いた中の字下げ（名前の頭に合わせる） */
const subBodyCls = "pb-2 pl-[34px] pr-2 pt-1";

/**
 * 子サブステップの行。詳細があれば展開可能。card / timeline 共通。
 * bare: まとめた行の中など、見出しが同じ名前を出しているときは名前を省く（specs/042 R9）。
 * text: 名前と要約を替える（相手ごとの行など。R20）
 */
export function SubStepRow({ step, expanded, onToggle, t, bare = false, text }: { step: ToolCall; expanded: boolean; onToggle: () => void; t: Dictionary; bare?: boolean; text?: { label: string; summary: string } }) {
  const expandable = isExpandable(step);
  const { label, summary } = text ?? rowText(step);
  const hits = searchHits(step);
  const showInput = hasInputData(step.input);
  const showOutput = step.output != null;
  return (
    <div data-step={step.id}>
      <button
        type="button"
        onClick={expandable ? onToggle : undefined}
        aria-expanded={expandable ? expanded : undefined}
        title={step.rawName ?? step.name}
        className={cn(subRowCls, expandable ? "cursor-pointer hover:bg-surface hover:text-fg" : "cursor-default")}
      >
        <LeadIcon step={step} t={t} />
        {!bare && <span className={cn("shrink-0 truncate text-caption text-fg-2 max-md:shrink", step.name === "system" ? "font-medium" : "font-semibold")}>{label}</span>}
        <span className={cn("min-w-0 flex-1 truncate", bare ? "font-mono text-fg-2" : "text-muted")}>{summary}</span>
        <StepTime steps={[step]} ms={step.durationMs} className="text-mini text-muted-2" t={t}>{stepDurationLabel(step)}</StepTime>
        {expandable ? <Chevron open={expanded} /> : <span aria-hidden className="block w-4 shrink-0" />}
      </button>
      {expandable && expanded && hits && (
        <div className={subBodyCls}>
          <SearchDetail step={step} hits={hits} />
        </div>
      )}
      {expandable && expanded && !hits && step.name === "system_query" && (
        <div className={subBodyCls}>
          <SystemCallView step={step} t={t} />
        </div>
      )}
      {expandable && expanded && !hits && step.name !== "system_query" && (
        <div className={cn("flex flex-col gap-2", subBodyCls)}>
          {showInput && (
            <div>
              <div className={sectionLabelCls}>{inputSectionLabel(step, t)}</div>
              <ToolInputBlock step={step} t={t} />
            </div>
          )}
          {showOutput && (
            <div>
              <div className={sectionLabelCls}>{outputSectionLabel(step, t)}</div>
              <ToolOutputBlock step={step} t={t} />
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/** 相手の社内システムだけが違う同じ記録をまとめた行。開くと相手ごとの行（さらに開くと元の記録。specs/042 R20） */
export function TargetsSubRow({ row, expandedMap, onToggleStep, t }: { row: TargetsRow; expandedMap: Record<string, boolean>; onToggleStep: (id: string) => void; t: Dictionary }) {
  const head = row.steps[0]!;
  const key = targetsKey(row);
  const open = !!expandedMap[key];
  return (
    <div data-targets={row.steps.length}>
      <button type="button" onClick={() => onToggleStep(key)} aria-expanded={open} className={cn(subRowCls, "cursor-pointer hover:bg-surface hover:text-fg")}>
        <LeadIcon step={head} t={t} />
        <span className="shrink-0 truncate font-medium max-md:shrink">{head.label}</span>
        <span className="nums shrink-0 text-muted-2">{interpolate(t.chat.systemCount, { n: String(row.steps.length) })}</span>
        <span className="min-w-0 flex-1 truncate text-muted">{row.names.join("・")}</span>
        <Chevron open={open} />
      </button>
      {open && <TargetsBody row={row} expandedMap={expandedMap} onToggleStep={onToggleStep} t={t} className={kidsBodyCls} />}
    </div>
  );
}

export const targetsKey = (row: TargetsRow) => `t:${row.steps[0]!.id}`;

/** まとめた行を開いた中: 相手ごとに 1 行（名前と理由） */
export function TargetsBody({ row, expandedMap, onToggleStep, t, className }: { row: TargetsRow; expandedMap: Record<string, boolean>; onToggleStep: (id: string) => void; t: Dictionary; className?: string }) {
  return (
    <div className={cn("flex animate-fade-up flex-col gap-px motion-reduce:animate-none", className)}>
      {row.steps.map((s) => (
        <SubStepRow key={s.id} step={s} text={targetText(s)} expanded={!!expandedMap[s.id]} onToggle={() => onToggleStep(s.id)} t={t} />
      ))}
    </div>
  );
}

/** システムの処理の並び（相手だけが違うものはまとめる） */
export function SystemRows({ steps, expandedMap, onToggleStep, t }: { steps: ToolCall[]; expandedMap: Record<string, boolean>; onToggleStep: (id: string) => void; t: Dictionary }) {
  return mergeTargets(steps).map((r) =>
    r.kind === "targets" ? (
      <TargetsSubRow key={targetsKey(r)} row={r} expandedMap={expandedMap} onToggleStep={onToggleStep} t={t} />
    ) : (
      <SubStepRow key={r.step.id} step={r.step} expanded={!!expandedMap[r.step.id]} onToggle={() => onToggleStep(r.step.id)} t={t} />
    ),
  );
}

/** 自動の検索が何のために行われたか（質問文での検索・整理したクエリでの検索）。 */
export function PurposeNote({ step, className }: { step: ToolCall; className?: string }) {
  const purpose = step.input.purpose;
  if (typeof purpose !== "string" || !purpose) return null;
  return <div className={cn("pb-1.5 text-caption leading-[1.5] text-muted", className)}>{purpose}</div>;
}

export function SubSteps({ steps, expandedMap, onToggleStep, t, line = true }: {
  steps: ToolCall[] | undefined;
  expandedMap: Record<string, boolean>;
  onToggleStep: (id: string) => void;
  t: Dictionary;
  /** 左の線を引くか。外側がすでに線を引いているときは重ねない */
  line?: boolean;
}) {
  if (!steps || steps.length === 0) return null;
  // 親（資料を検索）の中身が検索 1 回だけなら、同じことを 2 段で言わず、明細をそのまま出す
  const only = steps.length === 1 ? steps[0] : null;
  const onlyHits = only ? searchHits(only) : null;
  if (only && onlyHits)
    return (
      <div className={line ? undefined : "px-2"}>
        <SearchDetail step={only} hits={onlyHits} />
      </div>
    );
  return (
    <div className={cn("flex flex-col gap-px", line && "ml-[7px] border-l-[1.5px] border-divider pl-1.5")}>
      {steps.map((s) => (
        <SubStepRow key={s.id} step={s} expanded={!!expandedMap[s.id]} onToggle={() => onToggleStep(s.id)} t={t} />
      ))}
    </div>
  );
}

/**
 * システムの処理（引用の整形・ツールの必須化・回数の上限・前のターンの省略・会話の要約）を 1 組に畳む。
 * 記録には全部残すが、エージェントが自分で行った段階（検索・読む・計算・見直し）の流れを邪魔しないよう、
 * 末尾に件数だけを出し、開くと 1 件 1 行、さらに開くと中身が見える（3 段で深くなる）。
 */
export function SystemGroup({ steps, expandedMap, onToggleStep, t, defaultOpen = false, inset = false }: {
  steps: ToolCall[];
  expandedMap: Record<string, boolean>;
  onToggleStep: (id: string) => void;
  t: Dictionary;
  defaultOpen?: boolean;
  /** 段階の列の中（specs/042 R21）。線を引かず、ほかの行と同じ字下げにする */
  inset?: boolean;
}) {
  const [open, setOpen] = useState(defaultOpen);
  if (steps.length === 0) return null;
  // 畳んでいても、実行中・失敗・できなかったことの記録があると分かるようにする（R19）
  const notable = steps.find((s) => s.status === "running") ?? steps.find((s) => s.status === "error") ?? steps.find(needsAttention);
  // 段階の時間と行の時間が食い違って見えないよう、畳んだ中の時間の合計を出す（モデルの読み込みなど。R23）
  const ms = steps.reduce((a, s) => a + (s.durationMs || 0), 0);
  // 同じ名前は回数にまとめる（「予算の消費 ×2」）
  const names = [...steps.reduce((m, s) => m.set(s.label, (m.get(s.label) ?? 0) + 1), new Map<string, number>())]
    .map(([label, n]) => (n > 1 ? interpolate(t.chat.groupSummary, { tool: label, n: String(n) }) : label))
    .join("・");
  return (
    <div className={inset ? undefined : "border-t-[0.5px] border-divider"}>
      <button
        type="button"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        className={cn(
          "flex w-full items-center gap-2.5 border-0 bg-transparent text-left text-caption text-muted outline-none hover:text-fg-2 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent/50",
          inset ? "rounded-control px-2 py-[3px] hover:bg-surface" : "px-3.5 py-2 max-md:px-3",
        )}
      >
        {notable && !open ? (
          <LeadIcon step={notable} t={t} />
        ) : (
          <span className="grid h-4 w-4 place-items-center text-muted-2">
            <svg viewBox="0 0 16 16" width="11" height="11" aria-hidden>{TOOL_ICONS.system}</svg>
          </span>
        )}
        <span className="shrink-0 font-medium">{t.chat.systemGroup}</span>
        <span className="nums shrink-0 text-muted-2">{interpolate(t.chat.systemCount, { n: String(steps.length) })}</span>
        {/* 畳んでいる間は何をしたかを名前だけ並べる */}
        {!open && <span className="min-w-0 flex-1 truncate text-muted-2 max-md:hidden">{names}</span>}
        <span className="ml-auto flex items-center gap-2.5">
          {!open && ms > 0 && <StepTime steps={steps} ms={ms} className="text-mini text-muted-2" t={t}>{formatMs(ms)}</StepTime>}
          <Chevron open={open} />
        </span>
      </button>
      {open && (
        <div className={cn("animate-fade-up motion-reduce:animate-none", inset ? "pb-1 pl-2" : "px-3.5 pb-2 max-md:px-3")}>
          <div className="ml-[7px] flex flex-col gap-px border-l-[1.5px] border-divider pl-2">
            <SystemRows steps={steps} expandedMap={expandedMap} onToggleStep={onToggleStep} t={t} />
          </div>
        </div>
      )}
    </div>
  );
}

export function ToolSteps({ steps, variant, expandedMap, onToggleStep, systemOpen }: Props) {
  const { t } = useT();
  // 生の記録（log）は全部を時刻順に出す
  if (variant === "log") return <ToolStepLog steps={steps} dict={t} />;
  // 系統が導く流れのターンは、RunFlow が経路とステップを 1 つにして出す（specs/029 T37）。ここは古い回答と生の記録

  const system = steps.filter((s) => s.name === "system" && !s.parentId);
  const { roots, childrenOf } = groupSteps(steps.filter((s) => !system.includes(s)));

  if (variant === "timeline") {
    return (
      <div className="px-3.5 pb-3 pt-2 max-md:px-3">
        {roots.map((s, i) => (
          <div key={s.id}>
            <ToolStepTimeline step={s} expanded={!!expandedMap[s.id]} onToggle={() => onToggleStep(s.id)} isLast={i === roots.length - 1} t={t} hasChildren={childrenOf.has(s.id)} />
            {childrenOf.has(s.id) && expandedMap[s.id] && (
              <div className="mb-2 ml-[22px] animate-fade-up pl-1 motion-reduce:animate-none">
                <PurposeNote step={s} />
                <SubSteps steps={childrenOf.get(s.id)} expandedMap={expandedMap} onToggleStep={onToggleStep} t={t} />
              </div>
            )}
          </div>
        ))}
        <SystemGroup steps={system} expandedMap={expandedMap} onToggleStep={onToggleStep} t={t} defaultOpen={systemOpen} />
      </div>
    );
  }
  return (
    <div className="flex flex-col">
      {roots.map((s) => (
        <div key={s.id}>
          <ToolStepCard step={s} expanded={!!expandedMap[s.id]} onToggle={() => onToggleStep(s.id)} t={t} hasChildren={childrenOf.has(s.id)} />
          {childrenOf.has(s.id) && expandedMap[s.id] && (
            <div className="animate-fade-up border-b-[0.5px] border-divider bg-surface px-3.5 py-2 pl-10 motion-reduce:animate-none max-md:pl-6">
              <PurposeNote step={s} />
              <SubSteps steps={childrenOf.get(s.id)} expandedMap={expandedMap} onToggleStep={onToggleStep} t={t} />
            </div>
          )}
        </div>
      ))}
      <SystemGroup steps={system} expandedMap={expandedMap} onToggleStep={onToggleStep} t={t} defaultOpen={systemOpen} />
    </div>
  );
}
