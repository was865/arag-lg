/** 1 つの段階の見せ方（カード・時系列・ログ）。 */
import { cn, formatMs } from "@/lib/utils";
import type { ToolCall } from "@/lib/types";
import { interpolate } from "@/i18n/interpolate";
import type { Dictionary } from "@/i18n/dictionary";
import { AutoBadge, LOG_DETAIL_MAX, LeadIcon, StatusIcon, StepTime, hasInputData, inputSectionLabel, isBySystem, isExpandable, outputSectionLabel, sectionLabelCls, stepDurationLabel } from "./shared";
import { ToolInputBlock } from "./step-input";
import { ToolOutputBlock } from "./step-output";
import { SystemCallView } from "./system-call";
import { SubStepRow } from "./index";
import { rowText } from "@/lib/chat/step-rows";

/** 行の右の「判断 1.3s」。この動作（まとめた行なら複数）を選んだモデルの応答の時間（specs/042 R8） */
export function DecideNote({ decides, t }: { decides: ToolCall[]; t: Dictionary }) {
  const ms = decides.reduce((a, d) => a + (d.durationMs || 0), 0);
  if (!ms) return <span aria-hidden className="max-md:hidden" />;
  return (
    <span className="max-md:hidden" title={interpolate(t.chat.decideTitle, { summary: decides[0]!.summary })}>
      <StepTime steps={decides} ms={ms} className="text-mini text-muted-2" t={t}>
        {interpolate(t.chat.decideNote, { ms: formatMs(ms) })}
      </StepTime>
    </span>
  );
}

/** 開いた中の先頭: この動作を選んだモデルの応答（記録の 1 行。さらに開くと中身） */
export function DecideBlock({ decide, expandedMap, onToggleStep, t }: { decide: ToolCall; expandedMap: Record<string, boolean>; onToggleStep: (id: string) => void; t: Dictionary }) {
  return (
    <div>
      <div className={sectionLabelCls}>{t.chat.decideHeading}</div>
      <div className="-mx-2">
        <SubStepRow step={decide} expanded={!!expandedMap[decide.id]} onToggle={() => onToggleStep(decide.id)} t={t} />
      </div>
    </div>
  );
}

/** 動作の行の形: 印・名前・要約・判断・時間・開く印（specs/042 R18・R21） */
export const stepRowCls = (inset: boolean) =>
  cn(
    "grid w-full grid-cols-[16px_auto_1fr_auto_auto_16px] items-center gap-2.5 border-0 py-[9px] text-left text-footnote text-fg outline-none",
    "focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent/50 max-md:grid-cols-[16px_1fr_auto_16px]",
    inset ? "rounded-control px-2" : "px-3.5 max-md:px-3",
  );

/** 開いた中: 印の真下から線を引き、中身を名前の頭に合わせる（R21） */
export const stepBodyCls = (inset: boolean) =>
  cn("mb-3 border-l-[1.5px] border-divider pl-[17px] pt-0.5", inset ? "ml-[15px] mr-2" : "ml-[21px] mr-3.5 max-md:ml-[19px]");

/** 開いた中が行の並びのとき。行が自分の余白を持つので、その分を引いて時間と開く印を外の行と同じ線に揃える（R21） */
export const kidsBodyCls = "mb-2 ml-[15px] border-l-[1.5px] border-divider pl-[9px]";

export function ToolStepCard({
  step,
  expanded,
  onToggle,
  t,
  hasChildren = false,
  decide,
  expandedMap = {},
  onToggleStep = () => {},
  inset = false,
}: {
  step: ToolCall;
  expanded: boolean;
  onToggle: () => void;
  t: Dictionary;
  hasChildren?: boolean;
  /** この動作を選んだモデルの応答（行の右に「判断 1.3s」と添え、開くと中身。specs/042 R8） */
  decide?: ToolCall;
  expandedMap?: Record<string, boolean>;
  onToggleStep?: (id: string) => void;
  /** 段階の列の中（specs/042 R21）。列の側に余白があるので字下げを減らし、押せる所を角の丸い 1 枚にする */
  inset?: boolean;
}) {
  // 子（検索の明細など）を持つ段階は、開閉で子を出す。自分の入力・出力は子と同じ内容なので出さない
  const expandable = hasChildren || isExpandable(step) || !!decide;
  const { label, summary } = rowText(step);
  const showInput = !hasChildren && hasInputData(step.input);
  const showOutput = !hasChildren && step.output != null;
  return (
    <div className="border-b-[0.5px] border-divider last:border-b-0">
      <button
        type="button"
        onClick={expandable ? onToggle : undefined}
        aria-expanded={expandable ? expanded : undefined}
        // 内部の名前（understand・system_query など）は行に出さず、title で読めるようにする（specs/042 R10）
        title={step.rawName ?? step.name}
        className={cn(
          stepRowCls(inset),
          expandable ? "cursor-pointer hover:bg-surface" : "cursor-default",
          step.status === "running" && "bg-accent-soft",
        )}
      >
        <LeadIcon step={step} t={t} />
        <span className="inline-flex min-w-0 items-center gap-1.5 text-footnote font-semibold text-fg">
          <span className="truncate">{label}</span>
          {isBySystem(step) && <AutoBadge t={t} />}
        </span>
        <span className="min-w-0 truncate text-footnote text-muted max-md:hidden">{summary}</span>
        <DecideNote decides={decide ? [decide] : []} t={t} />
        <StepTime steps={[step]} ms={step.durationMs} className="text-caption text-muted" t={t}>{stepDurationLabel(step)}</StepTime>
        {expandable ? (
          <span className={cn("text-muted transition-transform", expanded && "rotate-180")}>
            <svg viewBox="0 0 16 16" width="11" height="11">
              <path d="M4 6l4 4 4-4" stroke="currentColor" strokeWidth="1.6" fill="none" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </span>
        ) : (
          <span aria-hidden className="block h-[11px] w-[11px]" />
        )}
      </button>
      {expandable && expanded && !hasChildren && (
        // 開いた中は面を重ねず、左の細い線と字下げで階層を示す（specs/042 R10）
        <div className={cn("flex flex-col gap-2.5", stepBodyCls(inset))}>
          {/* 狭い画面では行に出ない要約をここで */}
          {summary && <div className="text-caption text-muted md:hidden">{summary}</div>}
          {decide && <DecideBlock decide={decide} expandedMap={expandedMap} onToggleStep={onToggleStep} t={t} />}
          {/* 社内システムの呼び出しは、入力と出力をまとめて技術的な中身まで見せる（specs/036） */}
          {step.name === "system_query" ? <SystemCallView step={step} t={t} /> : <>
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
          </>}
        </div>
      )}
    </div>
  );
}

export function ToolStepTimeline({ step, expanded, onToggle, isLast, t, hasChildren = false }: { step: ToolCall; expanded: boolean; onToggle: () => void; isLast: boolean; t: Dictionary; hasChildren?: boolean }) {
  const expandable = hasChildren || isExpandable(step);
  const showInput = !hasChildren && hasInputData(step.input);
  const showOutput = !hasChildren && step.output != null;
  return (
    <div className="grid grid-cols-[22px_1fr]">
      <div className="grid grid-rows-[auto_1fr] items-start justify-items-center pt-0.5">
        <div className="grid h-[22px] w-[22px] place-items-center bg-surface-2">
          <StatusIcon status={step.status} t={t} name={step.name} />
        </div>
        {!isLast && <div className="min-h-4 w-[1.5px] flex-1 bg-divider-strong" />}
      </div>
      <div className="min-w-0 pb-3 pl-1">
        <button
          type="button"
          onClick={expandable ? onToggle : undefined}
          aria-expanded={expandable ? expanded : undefined}
          className={cn(
            "flex w-full items-center gap-2.5 border-0 bg-transparent py-0.5 text-left text-fg",
            expandable ? "cursor-pointer" : "cursor-default",
          )}
        >
          <span className="font-mono text-caption font-semibold text-fg">{step.name}</span>
          {isBySystem(step) && <AutoBadge t={t} />}
          <span className="min-w-0 flex-1 truncate text-footnote text-muted">{step.summary}</span>
          <StepTime steps={[step]} ms={step.durationMs} className="text-caption text-muted" t={t}>{stepDurationLabel(step)}</StepTime>
        </button>
        {expandable && expanded && !hasChildren && (
          <div className="flex flex-col gap-2 pt-2">
            {step.name === "system_query" ? <SystemCallView step={step} t={t} /> : <>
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
            </>}
          </div>
        )}
      </div>
    </div>
  );
}

export function ToolStepLog({ steps, dict }: { steps: ToolCall[]; dict: Dictionary }) {
  const lines: { t: number; name: string; msg: string; kind: string }[] = [];
  let t = 0;
  steps.forEach((s) => {
    const start = t;
    const logName = (s.parentId ? "› " : "") + s.name;
    lines.push({ t: start, name: logName, msg: "started", kind: "start" });
    const keys = Object.keys(s.input);
    if (keys.length) {
      const k = keys[0];
      const v = s.input[k];
      lines.push({ t: start, name: logName, msg: `${k}: ${typeof v === "string" ? `"${v}"` : JSON.stringify(v)}`, kind: "param" });
    }
    if (s.status === "done") {
      lines.push({ t: start + s.durationMs, name: logName, msg: `done in ${formatMs(s.durationMs)} · ${s.summary}`, kind: "done" });
      const out = (s.output ?? {}) as Record<string, unknown>;
      const dt = start + s.durationMs;
      if ((s.name === "vector_search" || s.name === "bm25_search") && Array.isArray(out.hits)) {
        const hits = out.hits as { title: string; heading: string; score: number }[];
        hits.slice(0, LOG_DETAIL_MAX).forEach((h) =>
          lines.push({ t: dt, name: "", msg: `${h.score.toFixed(2)}  ${h.title}${h.heading ? ` — ${h.heading}` : ""}`, kind: "detail" }));
        if (hits.length > LOG_DETAIL_MAX)
          lines.push({ t: dt, name: "", msg: interpolate(dict.chat.moreItems, { n: hits.length - LOG_DETAIL_MAX }), kind: "detail" });
      } else if (s.name === "rerank" && Array.isArray(out.selected)) {
        const sel = out.selected as { score: number; title: string }[];
        sel.slice(0, LOG_DETAIL_MAX).forEach((h) =>
          lines.push({ t: dt, name: "", msg: `${h.score.toFixed(2)}  ${h.title}`, kind: "detail" }));
        if (sel.length > LOG_DETAIL_MAX)
          lines.push({ t: dt, name: "", msg: interpolate(dict.chat.moreItems, { n: sel.length - LOG_DETAIL_MAX }), kind: "detail" });
      }
      t = start + s.durationMs;
    } else if (s.status === "running") {
      lines.push({ t: start + (s.durationMs || 0), name: logName, msg: "streaming…", kind: "running" });
    }
  });
  const fmtT = (ms: number) => `+${Math.floor(ms / 1000).toString().padStart(2, "0")}.${(ms % 1000).toString().padStart(3, "0").slice(0, 3)}`;

  return (
    <div className="max-h-80 overflow-y-auto bg-code-bg px-4 pb-3.5 pt-2.5 font-mono text-caption leading-[1.65] text-fg-2 max-md:max-h-[260px] max-md:px-3 max-md:text-mini">
      {lines.map((l, i) => (
        <div key={i} className="flex gap-3 py-px">
          <span className="shrink-0 text-muted-2">{fmtT(l.t)}</span>
          <span className={cn("min-w-[110px] shrink-0 max-md:min-w-[90px]", l.kind === "done" ? "text-accent" : "text-accent")}>{l.name}</span>
          <span
            className={cn(
              "min-w-0 flex-1 break-words",
              l.kind === "done" ? "text-fg" : l.kind === "param" ? "text-muted" : l.kind === "running" ? "text-accent" : l.kind === "detail" ? "text-muted-2" : "text-fg-2",
            )}
          >
            {l.msg}
          </span>
        </div>
      ))}
    </div>
  );
}
