/**
 * 「詳細」の 1 段階のステップを、見せる行に組み直す（specs/042 R8・R9）。記録そのものは変えない。
 * - モデルの応答（system・model_call）は、それが選んだ動作の行に添える（decide）。続く動作が無いもの（回答を書いた）は行のまま。
 * - ほかのシステムの処理（予算・数字の照合など）は段階の末尾の 1 組にまとめる。システムの処理だけの段階はそのまま並べる。
 * - 同じ社内システムの同じツールが続くときは 1 行にまとめる（間のモデルの応答も束ねる）。
 */
import type { ToolCall } from "@/lib/types";

export type StepRow =
  | { kind: "step"; step: ToolCall; decide?: ToolCall }
  | { kind: "group"; server: string; tool: string; system: string; steps: ToolCall[]; decides: ToolCall[] }
  | { kind: "system"; steps: ToolCall[] };

export const isDecide = (s: ToolCall) => s.name === "system" && s.input?.kind === "model_call";

const str = (v: unknown): string | null => (typeof v === "string" && v ? v : null);

/** 社内システムの呼び出しの「サーバ・ツール」。社内システムでなければ null */
export function callTarget(s: ToolCall): { server: string; tool: string; system: string } | null {
  if (s.name !== "system_query") return null;
  const o = s.output ?? {};
  const [srv, tl] = (s.rawName ?? "").split("__");
  const server = str(o.server) ?? srv;
  const tool = str(o.tool) ?? tl;
  if (!server || !tool) return null;
  return { server, tool, system: str(o.system) ?? s.label.replace(/^社内システム[:：]\s*/, "") };
}

const keyOf = (s: ToolCall) => {
  const t = callTarget(s);
  return t ? `${t.server}__${t.tool}` : null;
};

export function compactRows(list: ToolCall[]): StepRow[] {
  if (!list.some((s) => s.name !== "system")) return list.map((step) => ({ kind: "step", step }));
  const rows: StepRow[] = [];
  const misc: ToolCall[] = [];
  let pending: ToolCall | null = null;
  for (const s of list) {
    if (isDecide(s)) {
      if (pending) rows.push({ kind: "step", step: pending });
      pending = s;
      continue;
    }
    if (s.name === "system") {
      misc.push(s);
      continue;
    }
    const key = keyOf(s);
    const last = rows.at(-1);
    if (key && last?.kind === "group" && `${last.server}__${last.tool}` === key) {
      last.steps.push(s);
      if (pending) last.decides.push(pending);
      pending = null;
      continue;
    }
    if (key && last?.kind === "step" && keyOf(last.step) === key) {
      const t = callTarget(s)!;
      rows[rows.length - 1] = {
        kind: "group",
        ...t,
        steps: [last.step, s],
        decides: [last.decide, pending].filter((d): d is ToolCall => !!d),
      };
      pending = null;
      continue;
    }
    rows.push(pending ? { kind: "step", step: s, decide: pending } : { kind: "step", step: s });
    pending = null;
  }
  if (pending) rows.push({ kind: "step", step: pending });
  if (misc.length) rows.push({ kind: "system", steps: misc });
  return rows;
}

/** 呼び出しの引数の値（空は除く） */
function argValues(s: ToolCall): string[] {
  const o = s.output ?? {};
  const args = (o.args && typeof o.args === "object" ? o.args : s.input) as Record<string, unknown>;
  return Object.values(args)
    .filter((v) => v !== "" && v != null && !(Array.isArray(v) && v.length === 0))
    .map((v) => (typeof v === "string" ? v : JSON.stringify(v)));
}

function rowCount(s: ToolCall): number | null {
  const o = s.output ?? {};
  if (typeof o.total === "number") return o.total;
  return Array.isArray(o.rows) ? o.rows.length : null;
}

/** 社内システムの 1 回の呼び出しの要約: 「get_stock P-1042・1 行」。時間は右の列にだけ出す（R11） */
export function systemCallSummary(s: ToolCall): string {
  const t = callTarget(s);
  if (!t) return s.summary;
  const head = [t.tool, ...argValues(s)].join(" ");
  const n = rowCount(s);
  return n == null ? head : `${head}・${n} 行`;
}

/** まとめた行の引数: 3 つまでは並べ、多いときは「最初〜最後」 */
export function groupArgs(steps: ToolCall[]): string {
  const vals = steps.map((s) => argValues(s)[0]).filter((v): v is string => !!v);
  const uniq = [...new Set(vals)];
  if (uniq.length <= 3) return uniq.join("・");
  return `${uniq[0]}〜${uniq[uniq.length - 1]}`;
}

/** まとめた行の時間（呼び出しの時間の合計） */
export const groupMs = (steps: ToolCall[]) => steps.reduce((a, s) => a + (s.durationMs || 0), 0);

/** 行の名前と要約。社内システムの呼び出しは「ERP（資材・購買）」「get_stock P-1042・1 行」（specs/042 R9・R11） */
export function rowText(step: ToolCall): { label: string; summary: string } {
  const target = callTarget(step);
  if (target) return { label: target.system, summary: systemCallSummary(step) };
  return { label: step.label || step.name, summary: step.summary };
}
