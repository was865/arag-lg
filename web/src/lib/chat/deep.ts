/** 深く調べる（specs/039）の実行中の様子: 今の計画・予算の使った割合・子の調査・順番。記録（ステップ）から組み立てる純関数。 */
import type { ToolCall, Turn } from "@/lib/types";

export interface PlanItem {
  text: string;
  status: "todo" | "doing" | "done" | "dropped";
  /** やめた理由など（specs/039 R29） */
  note?: string;
}

export interface DeepBudgetView {
  limit: Record<string, number>;
  used: Record<string, number>;
  /** 3 つのうち最も進んだ割合（0〜1） */
  fraction: number;
  /** 予算が尽き、まとめに入った */
  final: boolean;
  /** 従量のモデル（トークンの予算がある）か。ローカルなら時間で見せる（specs/039 R28） */
  metered: boolean;
  /** 時間の上限（秒） */
  seconds: number;
}

export interface DeepProgress {
  queue?: number;
  plan: PlanItem[];
  budget: DeepBudgetView | null;
  /** 動いている子の調査の数 */
  delegates: number;
  /** 済みにならないまま回答した項目（plan_unfinished の記録。specs/039 R22） */
  unfinished: string[];
  /** 社内システムが拒んだ・伏せた・応答しなかったもの（「システム: 理由」。specs/039 R30）。計画の書き方に依らず記録から出す */
  unseen?: string[];
  /** 調べ始めた時刻（epoch ms。送った時刻＋枠を待った秒）。経過の時間に使う */
  startedAt?: number;
}

const STATUSES = new Set(["todo", "doing", "done", "dropped"]);

function planOf(step: ToolCall): PlanItem[] | null {
  const plan = step.output?.plan;
  if (!Array.isArray(plan)) return null;
  return plan
    .filter((x): x is { text: string; status?: string; note?: unknown } => !!x && typeof x === "object" && typeof (x as { text?: unknown }).text === "string")
    .map((x) => ({
      text: x.text,
      status: (STATUSES.has(String(x.status)) ? x.status : "todo") as PlanItem["status"],
      ...(typeof x.note === "string" && x.note ? { note: x.note } : {}),
    }));
}

function nums(v: unknown): Record<string, number> | null {
  if (!v || typeof v !== "object") return null;
  const out: Record<string, number> = {};
  for (const [k, x] of Object.entries(v as Record<string, unknown>)) if (typeof x === "number") out[k] = x;
  return out;
}

function budgetOf(step: ToolCall): DeepBudgetView | null {
  const kind = step.input?.kind;
  if (step.name !== "system") return null;
  // 始まりの記録（deep_queued）は上限だけを持つ。画面は始めから「経過 / 最大」を出せる
  if (kind === "deep_queued") {
    const limit = nums(step.output?.limit);
    return limit ? { limit, used: {}, fraction: 0, final: false, metered: "tokens" in limit, seconds: limit.seconds ?? 0 } : null;
  }
  if (kind !== "budget_status" && kind !== "budget_final") return null;
  const limit = nums(step.input.limit);
  const used = nums(step.input.used);
  if (!limit || !used) return null;
  const fraction = Math.min(1, Math.max(0, ...Object.keys(limit).map((k) => (limit[k] ? (used[k] ?? 0) / limit[k] : 0))));
  return {
    limit,
    used,
    fraction: kind === "budget_final" ? Math.max(fraction, 0.85) : fraction,
    final: kind === "budget_final",
    metered: "tokens" in limit,
    seconds: limit.seconds ?? 0,
  };
}

const UNSEEN_KINDS = new Set(["mcp_denied", "mcp_timeout", "mcp_unavailable"]);

/** 社内システムの拒否・伏せ・不通の記録を 1 行にする（specs/039 R30）。 */
function unseenOf(step: ToolCall): string | null {
  const kind = step.input?.kind;
  if (step.name !== "system" || !UNSEEN_KINDS.has(String(kind))) return null;
  const sys = String(step.input?.system || step.input?.server || "社内システム");
  const tool = String(step.input?.tool || "");
  const out = step.output ?? {};
  if (Array.isArray(out.restricted) && out.restricted.length) return `${sys}: ${out.restricted.join("・")}は権限が無く伏せられた`;
  if (kind === "mcp_denied") {
    // サーバの文の最初の一文（「作業指示は保全課・製造課の人だけが見られます」）
    const first = String(out.message || "見る権限が無い").split("。")[0];
    return `${sys}: ${first}`;
  }
  return `${sys}: ${tool} は${kind === "mcp_timeout" ? "時間切れで" : "応答が無く"}確かめられなかった`;
}

function startOf(turn: Turn): number | undefined {
  const q = turn.steps.find((s) => s.name === "system" && s.input?.kind === "deep_queued");
  const at = turn.createdAt ? Date.parse(turn.createdAt) : NaN;
  if (Number.isNaN(at)) return undefined;
  const waited = typeof q?.output?.waited_sec === "number" ? q.output.waited_sec : 0;
  return at + waited * 1000;
}

export function isDeepTurn(turn: Turn): boolean {
  return turn.mode === "deep" || turn.queuePosition != null || turn.steps.some((s) => s.node === "explore");
}

/** 深く調べるターンの今の様子。深く調べるターンでなければ null。子の調査の中の計画（親の付いたステップ）は数えない。 */
export function deepProgress(turn: Turn): DeepProgress | null {
  if (!isDeepTurn(turn)) return null;
  let plan: PlanItem[] = [];
  let budget: DeepBudgetView | null = null;
  let delegates = 0;
  let unfinished: string[] = [];
  const unseen: string[] = [];
  for (const s of turn.steps) {
    if (s.parentId) continue;
    // 計画: 最後の update_plan か、回答の後に閉じた計画（plan_close、specs/039 R26）
    if (s.name === "update_plan" || (s.name === "system" && s.input?.kind === "plan_close")) plan = planOf(s) ?? plan;
    budget = budgetOf(s) ?? budget;
    const u = unseenOf(s);
    if (u && !unseen.includes(u)) unseen.push(u);
    if (s.name === "delegate" && s.status === "running") delegates += 1;
    if (s.name === "system" && s.input?.kind === "plan_unfinished" && Array.isArray(s.output?.left)) {
      unfinished = (s.output.left as unknown[]).filter((x): x is string => typeof x === "string");
    }
  }
  return { queue: turn.queuePosition, plan, budget, delegates, unfinished, unseen, startedAt: startOf(turn) };
}
