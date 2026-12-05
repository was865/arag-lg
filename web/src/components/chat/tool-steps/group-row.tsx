"use client";
/**
 * 同じ社内システムの同じツールが続いた呼び出しを 1 行にまとめた表示（specs/042 R9）。
 * 行: 「ERP（資材・購買） get_stock ×8・P-1042〜P-4002」。開くと、結果をまとめた表 → 1 回ずつの呼び出し（さらに開くと SQL まで）→ 選んだモデルの応答（畳む）。
 */
import type { Dictionary } from "@/i18n/dictionary";
import { interpolate } from "@/i18n/interpolate";
import { groupArgs, groupMs, type StepRow } from "@/lib/chat/step-rows";
import { cn, formatMs } from "@/lib/utils";
import { SubStepRow } from "./index";
import { StatusIcon, TOOL_ICONS, sectionLabelCls } from "./shared";
import { recordFromOutput } from "./system-record";
import { DataTable } from "./table-result";

export type GroupRow = Extract<StepRow, { kind: "group" }>;

export function groupStatus(row: GroupRow) {
  if (row.steps.some((s) => s.status === "running")) return "running" as const;
  if (row.steps.some((s) => s.status === "error")) return "error" as const;
  return "done" as const;
}

/** 見出しの要約: 「get_stock ×8・P-1042〜P-4002」 */
export function groupSummary(row: GroupRow, t: Dictionary): string {
  const args = groupArgs(row.steps);
  const head = interpolate(t.chat.groupSummary, { tool: row.tool, n: String(row.steps.length) });
  return args ? `${head}・${args}` : head;
}

/** 開いた中身 */
export function GroupBody({ row, expandedMap, onToggleStep, t }: { row: GroupRow; expandedMap: Record<string, boolean>; onToggleStep: (id: string) => void; t: Dictionary }) {
  const records = row.steps.map((s) => recordFromOutput(s.output ?? {}));
  const cols = records[0]?.columns.join("|");
  // 列がそろっていれば、結果を 1 つの表にまとめる（8 回開かなくても突き合わせられる）
  const merged = cols && records.every((r) => r && r.columns.join("|") === cols) ? records : null;
  return (
    <div className="flex min-w-0 flex-col gap-3">
      {merged && (
        <section>
          <div className={sectionLabelCls}>{t.chat.callResultHeading}</div>
          <DataTable
            nowrap
            rows={[merged[0]!.columns, ...merged.flatMap((r) => r!.rows.map((x) => x.map((c) => (c == null ? "" : String(c)))))]}
          />
        </section>
      )}
      <section>
        <div className={sectionLabelCls}>{interpolate(t.chat.groupCalls, { n: String(row.steps.length) })}</div>
        <div className="flex flex-col gap-px">
          {row.steps.map((s) => (
            <SubStepRow key={s.id} step={s} expanded={!!expandedMap[s.id]} onToggle={() => onToggleStep(s.id)} t={t} bare />
          ))}
        </div>
      </section>
      {row.decides.length > 0 && (
        <details className="group/dec">
          <summary className="cursor-pointer list-none text-caption text-muted outline-none hover:text-fg-2 focus-visible:ring-2 focus-visible:ring-accent/50 [&::-webkit-details-marker]:hidden">
            <span className="mr-1 inline-block transition-transform group-open/dec:rotate-90">›</span>
            {interpolate(t.chat.groupDecides, { n: String(row.decides.length) })}
          </summary>
          <div className="mt-1 flex flex-col gap-px">
            {row.decides.map((d) => (
              <SubStepRow key={d.id} step={d} expanded={!!expandedMap[d.id]} onToggle={() => onToggleStep(d.id)} t={t} />
            ))}
          </div>
        </details>
      )}
    </div>
  );
}

/** カードの見方の 1 行（ToolStepCard と同じ並び） */
export function GroupCard({
  row,
  expanded,
  onToggle,
  expandedMap,
  onToggleStep,
  t,
}: {
  row: GroupRow;
  expanded: boolean;
  onToggle: () => void;
  expandedMap: Record<string, boolean>;
  onToggleStep: (id: string) => void;
  t: Dictionary;
}) {
  const decideMs = row.decides.reduce((a, d) => a + (d.durationMs || 0), 0);
  return (
    <div data-step={row.steps[0]!.id} data-group={row.steps.length} className="border-b-[0.5px] border-divider last:border-b-0">
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={expanded}
        title={`${row.server}__${row.tool}`}
        className={cn(
          "grid w-full cursor-pointer grid-cols-[16px_16px_auto_1fr_auto_auto_16px] items-center gap-2.5 border-0 px-3.5 py-[9px] text-left text-footnote text-fg hover:bg-surface",
          "max-md:grid-cols-[16px_16px_1fr_auto_16px] max-md:gap-2 max-md:px-3",
        )}
      >
        <StatusIcon status={groupStatus(row)} t={t} name="system_query" />
        <span className="grid place-items-center text-muted">
          <svg viewBox="0 0 16 16" width="13" height="13">
            {TOOL_ICONS.system_query}
          </svg>
        </span>
        <span className="truncate text-footnote font-semibold text-fg">{row.system}</span>
        <span className="min-w-0 truncate text-footnote text-muted max-md:hidden">{groupSummary(row, t)}</span>
        {decideMs > 0 ? (
          <span className="whitespace-nowrap font-mono text-mini tabular-nums text-muted-2 max-md:hidden">
            {interpolate(t.chat.decideNote, { ms: formatMs(decideMs) })}
          </span>
        ) : (
          <span aria-hidden className="max-md:hidden" />
        )}
        <span className="font-mono text-caption tabular-nums text-muted">{formatMs(groupMs(row.steps))}</span>
        <span className={cn("text-muted transition-transform", expanded && "rotate-180")}>
          <svg viewBox="0 0 16 16" width="11" height="11">
            <path d="M4 6l4 4 4-4" stroke="currentColor" strokeWidth="1.6" fill="none" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </span>
      </button>
      {expanded && (
        <div className="mb-3 ml-[45px] mr-3.5 border-l-[1.5px] border-divider pl-3.5 pt-0.5 max-md:ml-5">
          <div className="mb-2 text-caption text-muted md:hidden">{groupSummary(row, t)}</div>
          <GroupBody row={row} expandedMap={expandedMap} onToggleStep={onToggleStep} t={t} />
        </div>
      )}
    </div>
  );
}
