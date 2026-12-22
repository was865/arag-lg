/** 管理コンソールの概要（specs/051 R6〜R9）。状態から「対応が必要なこと」を作る純関数。 */
import { formatRate } from "@/lib/admin/analytics";
import type { AdminSectionKey } from "@/lib/admin/nav";

interface LlmState {
  encryption_ready: boolean;
  models: { label: string; enabled: boolean; available: boolean }[];
}
interface McpState {
  identity_ready: boolean;
  servers: { name: string; label: string; enabled: boolean; auth_kind: string; pending_review: number }[];
}
export interface LiveSystem {
  name: string;
  label: string;
  state: "ok" | "slow" | "down";
}

/** 値は undefined＝読み込み中、null＝取れなかった。 */
export interface AdminStatus {
  openFeedback: number | null | undefined;
  llm: LlmState | null | undefined;
  mcp: McpState | null | undefined;
  systems: LiveSystem[] | null | undefined;
}

export interface AttentionItem {
  key: string;
  section: AdminSectionKey;
  /** 左の欄の件数に足す数 */
  count: number;
  text: string;
  /** 名前・直し方など */
  detail?: string;
  href: string;
}

const names = (xs: { label: string }[]) => xs.map((x) => x.label).join("、");

/** 重いもの（質問に答えられなくなるもの）から順に並べる。 */
export function attentionItems({ openFeedback, llm, mcp, systems }: AdminStatus): AttentionItem[] {
  const out: AttentionItem[] = [];
  const conn = (key: string, count: number, text: string, href: string, detail?: string) =>
    out.push({ key, section: "connections", count, text, detail, href });

  if (llm) {
    const on = llm.models.filter((m) => m.enabled);
    const broken = on.filter((m) => !m.available);
    if (broken.length === on.length) conn("no-model", 1, "会話に使えるモデルがありません", "/admin/models", "接続を直すか、モデルを追加してください");
    else if (broken.length) conn("models-unusable", broken.length, `モデル ${broken.length} 件が使えません`, "/admin/models", names(broken));
    if (!llm.encryption_ready) conn("secret-key", 1, "API キーを登録できません", "/admin/models", "暗号化の鍵 ARAG_SECRET_KEY がありません");
  }
  if (mcp && !mcp.identity_ready && mcp.servers.some((s) => s.enabled && s.auth_kind === "identity")) {
    conn("identity-key", 1, "利用者の身元を社内システムに渡せません", "/admin/systems", "署名の鍵 ARAG_MCP_IDENTITY_KEY がありません");
  }
  const down = (systems ?? []).filter((s) => s.state === "down");
  if (down.length) conn("systems-down", down.length, `社内システム ${down.length} 件が停止しています`, "/admin/systems", names(down));

  if (openFeedback) {
    out.push({
      key: "feedback",
      section: "feedback",
      count: openFeedback,
      text: `「良くない」の報告が ${openFeedback} 件、未対応です`,
      href: "/admin/feedback",
    });
  }
  const waiting = (mcp?.servers ?? []).filter((s) => s.pending_review > 0);
  const tools = waiting.reduce((n, s) => n + s.pending_review, 0);
  if (tools) conn("tools-pending", tools, `ツール ${tools} 個が審査待ちです`, "/admin/systems/tools?status=pending", names(waiting));

  const slow = (systems ?? []).filter((s) => s.state === "slow");
  if (slow.length) conn("systems-slow", slow.length, `社内システム ${slow.length} 件の応答が遅くなっています`, "/admin/systems", names(slow));
  return out;
}

const SOURCE_LABEL: Record<keyof AdminStatus, string> = {
  openFeedback: "フィードバック",
  llm: "モデル",
  mcp: "社内システムの登録",
  systems: "社内システムの接続",
};

/** 取れなかった状態の名前（「問題なし」と言い切らないため）。 */
export function unknownSources(s: AdminStatus): string[] {
  return (Object.keys(SOURCE_LABEL) as (keyof AdminStatus)[]).filter((k) => s[k] === null).map((k) => SOURCE_LABEL[k]);
}

/** まだ読み込み中のものがあるか。 */
export const statusLoading = (s: AdminStatus) => Object.values(s).some((v) => v === undefined);

export function sectionCounts(items: AttentionItem[]): Partial<Record<AdminSectionKey, number>> {
  const out: Partial<Record<AdminSectionKey, number>> = {};
  for (const i of items) out[i.section] = (out[i.section] ?? 0) + i.count;
  return out;
}

/** 期間の質問の数と回答できた割合を言う。句ごとに返し、大きな文字で出しても数と単位の間で折り返さないようにする。 */
export function usageSentence(days: number, t: { questions: number; answered_rate: number | null }): string[] {
  if (t.questions === 0) return [`この ${days} 日の質問はまだありません。`];
  const head = `この ${days} 日の質問は ${t.questions.toLocaleString("en-US")} 件。`;
  return t.answered_rate == null ? [head] : [head, `${formatRate(t.answered_rate)} に回答しました。`];
}
