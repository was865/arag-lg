/** システムの処理（name="system"）の入力・出力の表示。 */
import type { Dictionary } from "@/i18n/dictionary";
import { changeViews } from "@/lib/chat/system-changes";
import { KeyValueGrid, sectionLabelCls } from "./shared";
import { recordFromOutput, SystemRecordView } from "./system-record";
import { ChangeList } from "./system-record-live";

/** システムの処理の入力・出力。短い値は表に、長い文章（整形の前後・要約など）は読める箱に出す。 */
export function SystemFields({ data, t }: { data: Record<string, unknown>; t: Dictionary }) {
  const rows: { k: string; v: React.ReactNode }[] = [];
  const texts: [string, string][] = [];
  // 「最新にする」（mcp_refresh、specs/033 R17）: 取り直した表と変わった値
  const rec = data.record && typeof data.record === "object" ? recordFromOutput(data.record as Record<string, unknown>) : null;
  const changes = Array.isArray(data.changes) ? changeViews(data.changes) : null;
  // 深く調べるの予算（budget_status・budget_final、specs/039 R16）: 使った量と上限を 1 行に
  const budget = budgetText(data.limit, data.used, t);
  if (budget) rows.push({ k: systemFieldLabel("budget", t), v: budget });
  for (const [k, v] of Object.entries(data)) {
    if (k === "kind" || v === null || v === undefined) continue;
    if (budget && (k === "limit" || k === "used")) continue;
    if ((k === "record" && rec) || (k === "changes" && changes)) continue;
    // 閉じた後の計画（plan_close の出力、specs/039 R26）は回答の上の計画のカードに出す。ここでは済みにした項目だけを見せる
    if (k === "plan" && Array.isArray(v)) continue;
    if (typeof v === "string" && (v.length > 60 || v.includes("\n"))) texts.push([k, v]);
    else rows.push({ k: systemFieldLabel(k, t), v: systemValueLabel(k, v, t) });
  }
  return (
    <div className="space-y-2">
      {rows.length > 0 && <KeyValueGrid rows={rows} />}
      {changes && changes.length > 0 && (
        <div>
          <div className={sectionLabelCls}>{systemFieldLabel("changes", t)}</div>
          <ChangeList changes={changes} t={t} />
        </div>
      )}
      {rec && (
        <div>
          <div className={sectionLabelCls}>{systemFieldLabel("record", t)}</div>
          <SystemRecordView record={rec} t={t} />
        </div>
      )}
      {texts.map(([k, v]) => (
        <div key={k}>
          <div className={sectionLabelCls}>{systemFieldLabel(k, t)}</div>
          <div className="max-h-64 overflow-y-auto whitespace-pre-wrap break-words rounded-control border-[0.5px] border-divider bg-code-bg px-3 py-2.5 text-footnote leading-[1.55] text-fg-2">
            {v.trim()}
          </div>
        </div>
      ))}
    </div>
  );
}

/** システムの処理の短い値。配列は「, 」でつなぎ、内訳から確かめた数字（number_check の derived）は式にする。 */
export function systemFieldValue(
  v: unknown,
  reasons: Record<string, string> = {},
  prune: { removed: string; kept: string; values: string; ignored?: string } = {
    removed: "-",
    kept: "+",
    values: "=",
  },
): string {
  if (v && typeof v === "object" && !Array.isArray(v)) {
    // 社内システムの引数など（{"part": "SK-300"}）
    const kv = Object.entries(v as Record<string, unknown>).filter(([, x]) => x !== "" && x != null);
    return kv.length ? kv.map(([k, x]) => `${k}=${String(x)}`).join("・") : "—";
  }
  if (!Array.isArray(v)) return String(v);
  if (!v.length) return "—";
  return v
    .map((x) => {
      if (x && typeof x === "object" && "value" in x && Array.isArray((x as { from?: unknown }).from)) {
        const d = x as { value: unknown; op?: unknown; from: unknown[] };
        return `${String(d.value)} = ${d.from.map(String).join(d.op === "diff" ? " − " : " + ")}`;
      }
      if (x && typeof x === "object" && "sentence" in x && Array.isArray((x as { removed?: unknown }).removed)) {
        // 引用の刈り込み（specs/026 T31）: 文の冒頭・外した番号・残した番号・その文の値
        // 番号は検索で振った番号（保存のときに振り直される）なので、資料の名前があれば添える
        const d = x as {
          sentence: unknown;
          removed: unknown[];
          kept?: unknown[];
          values?: unknown[];
          ignored?: unknown[];
          documents?: Record<string, unknown>;
        };
        const docs = d.documents;
        const marks = (ns: unknown[] | undefined) =>
          docs
            ? (ns ?? []).map((n) => `[${String(n)}] ${String(docs[String(n)] ?? "")}`.trim()).join("、")
            : (ns ?? []).map((n) => `[${String(n)}]`).join("");
        // 質問に出た値は判断に使わない（specs/026 T34）
        const ignored = d.ignored?.length ? `／${prune.ignored ?? "?"}: ${d.ignored.map(String).join("・")}` : "";
        return `「${String(d.sentence)}」${prune.removed} ${marks(d.removed)}・${prune.kept} ${marks(d.kept)}（${prune.values}: ${(d.values ?? []).map(String).join("・")}${ignored}）`;
      }
      if (x && typeof x === "object" && "line" in x && Array.isArray((x as { documents?: unknown }).documents)) {
        // 質問に無い補足の削除（specs/041 R18b）: 消した行と、その行が引いた資料
        const d = x as { line: unknown; documents: unknown[] };
        return `「${String(d.line)}」（${d.documents.map(String).join("、")}）`;
      }
      if (x && typeof x === "object" && "question" in x && "reason" in x) {
        // 落とした候補（続けて聞く）。理由は読める名前にし、根拠の語句があれば添える（specs/028 T23）
        const d = x as { question: unknown; reason: unknown; evidence?: unknown };
        const reason = reasons[String(d.reason)] ?? String(d.reason);
        return `${String(d.question)}（${reason}${typeof d.evidence === "string" ? `: 「${d.evidence}」` : ""}）`;
      }
      if (x && typeof x === "object" && "question" in x && "evidence" in x) {
        // 残した候補と根拠の語句
        const d = x as { question: unknown; evidence: unknown };
        return `${String(d.question)}（「${String(d.evidence)}」）`;
      }
      return String(x);
    })
    .join(", ");
}

/** 決まった値（空の生成の結果・未了の確認の種類）は読める名前にする。それ以外は systemFieldValue のまま。 */
export function systemValueLabel(key: string, v: unknown, t: Dictionary): string {
  const names = (t.chat.systemValues as Record<string, Record<string, string>>)[key];
  if (names && Array.isArray(v) && v.every((x) => typeof x === "string")) {
    return v.length ? v.map((x) => names[x] ?? x).join("・") : "—";
  }
  if (typeof v === "boolean" && names?.[String(v)]) return names[String(v)];
  // 予算の消費の割合（0.25 → 25%）
  if (key === "mark" && typeof v === "number") return `${Math.round(v * 100)}%`;
  return typeof v === "string" && names?.[v] ? names[v] : systemFieldValue(v, t.chat.droppedReasons, t.chat.pruneLabels);
}

export function systemFieldLabel(key: string, t: Dictionary): string {
  return (t.chat.systemFields as Record<string, string>)[key] ?? key;
}

/** 予算の使った量と上限（"トークン 52,000 / 200,000・時間（秒） 120 / 600・…"）。 */
export function budgetText(limit: unknown, used: unknown, t: Dictionary): string | null {
  if (!limit || !used || typeof limit !== "object" || typeof used !== "object") return null;
  const l = limit as Record<string, unknown>;
  const u = used as Record<string, unknown>;
  const n = (v: unknown) => (typeof v === "number" ? v.toLocaleString("ja-JP") : String(v ?? "—"));
  return ["tokens", "seconds", "calls"]
    .filter((k) => k in l)
    .map((k) => `${t.chat.budgetParts[k] ?? k} ${n(u[k])} / ${n(l[k])}`)
    .join("・");
}
