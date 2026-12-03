/** 深く調べる（specs/039 R16）の段階の表示: 計画・予算・子の調査・道具の入力と結果。 */
import type { Dictionary } from "@/i18n/dictionary";
import type { ToolCall } from "@/lib/types";
import { cn } from "@/lib/utils";
import { KeyValueGrid, boxCls, sectionLabelCls } from "./shared";
import { systemFieldLabel, systemFieldValue } from "./system-fields";

export const EXPLORE_TOOLS = new Set(["update_plan", "read_note", "delegate", "compare_documents", "grep_sections"]);

interface PlanItem {
  id?: unknown;
  text: string;
  status: string;
}

function planItems(v: unknown): PlanItem[] | null {
  if (!Array.isArray(v)) return null;
  return v
    .filter((x): x is Record<string, unknown> => !!x && typeof x === "object" && typeof (x as { text?: unknown }).text === "string")
    .map((x) => ({ id: x.id, text: String(x.text), status: String(x.status ?? "todo") }));
}

const STATUS_CLS: Record<string, string> = {
  done: "text-muted line-through decoration-divider",
  dropped: "text-muted-2 line-through",
  doing: "text-fg font-medium",
  todo: "text-fg-2",
};

/** 計画の項目（状態つき）。 */
export function PlanList({ items, t }: { items: PlanItem[]; t: Dictionary }) {
  if (!items.length) return <div className={cn(boxCls, "text-muted")}>{t.chat.planEmpty}</div>;
  return (
    <ol className="space-y-1 rounded-control border-[0.5px] border-divider bg-code-bg px-3 py-2.5 text-footnote leading-[1.5]">
      {items.map((it, i) => (
        <li key={i} className="flex gap-2">
          <span className="w-12 shrink-0 text-caption text-muted-2">{t.chat.planStatus[it.status] ?? it.status}</span>
          <span className={STATUS_CLS[it.status] ?? "text-fg-2"}>{it.text}</span>
        </li>
      ))}
    </ol>
  );
}

export function ExploreInput({ step, t }: { step: ToolCall; t: Dictionary }) {
  const rows = Object.entries(step.input)
    .filter(([, v]) => v !== "" && v != null && !(Array.isArray(v) && !v.length))
    .map(([k, v]) => ({
      k: t.chat.exploreArgs[k] ?? k,
      v: k === "items" && Array.isArray(v) ? String(v.length) : k === "budget_share" && typeof v === "number" ? `${Math.round(v * 100)}%` : systemFieldValue(v),
    }));
  return rows.length ? <KeyValueGrid rows={rows} /> : null;
}

export function ExploreOutput({ step, t }: { step: ToolCall; t: Dictionary }) {
  const out = step.output ?? {};
  const result = typeof out.result === "string" ? out.result : null;
  const plan = planItems(out.plan);
  const diff = out.diff && typeof out.diff === "object" ? (out.diff as Record<string, unknown>) : null;
  const diffRows = diff
    ? Object.entries(diff)
        .filter(([, v]) => Array.isArray(v) && v.length)
        .map(([k, v]) => ({ k: systemFieldLabel(k, t), v: (v as unknown[]).map(String).join("、") }))
    : [];
  const meta = (["sources", "child_calls", "child_tokens"] as const)
    .filter((k) => out[k] != null)
    .map((k) => ({
      k: systemFieldLabel(k, t),
      v: k === "sources" && Array.isArray(out[k]) ? (out[k] as unknown[]).map((x) => `[${String(x)}]`).join("") || "—" : systemFieldValue(out[k]),
    }));
  return (
    <div className="space-y-2">
      {plan && <PlanList items={plan} t={t} />}
      {diffRows.length > 0 && <KeyValueGrid rows={diffRows} />}
      {meta.length > 0 && <KeyValueGrid rows={meta} />}
      {result !== null && !plan && (
        <div>
          <div className={sectionLabelCls}>{systemFieldLabel("result", t)}</div>
          <div className={cn(boxCls, "max-h-64 overflow-y-auto whitespace-pre-wrap break-words")}>{result}</div>
        </div>
      )}
    </div>
  );
}
