import { describe, expect, it } from "vitest";
import { actionLabel, describeTarget, groupByDay, purgeLines, resultLabel, toRangeQuery } from "@/lib/admin/audit";

describe("actionLabel", () => {
  it("既知の操作は日本語、未知はそのまま", () => {
    expect(actionLabel("document.delete")).toBe("文書をごみ箱へ");
    expect(actionLabel("member.ban")).toBe("メンバーを停止");
    expect(actionLabel("x.y")).toBe("x.y");
    // 技術者への報告（specs/028 R15）
    expect(actionLabel("feedback.resolve")).toBe("報告を対応済みに");
    expect(actionLabel("feedback.reopen")).toBe("報告を未対応に戻す");
  });
});

describe("describeTarget", () => {
  it("改訂の登録は、前の版と改訂版の名前を出す", () => {
    const detail = { filename: "手順書_第3版.docx", previous_id: "d2", previous: "手順書_第2版.docx" };
    expect(describeTarget({ resource_type: "document", resource_id: "d3", detail })).toBe("手順書_第2版.docx → 手順書_第3版.docx");
    expect(actionLabel("document.revise")).toBe("改訂版として登録");
  });
  it("詳細のメール・公開範囲・役割を添える", () => {
    expect(describeTarget({ resource_type: "user", resource_id: "u1", detail: { email: "a@x", from: "member", to: "admin" } })).toBe(
      "a@x（メンバー → 管理者）",
    );
    expect(describeTarget({ resource_type: "thread", resource_id: "t1", detail: { visibility: "public" } })).toBe(
      "thread t1（リンクを知っている人）",
    );
    expect(describeTarget({ resource_type: null, resource_id: null, detail: null })).toBe("—");
  });
  it("共有リストと部門の変更は名前と役割で書く（specs/024）", () => {
    expect(
      describeTarget({
        resource_type: "kb",
        resource_id: "k1",
        detail: { label: "保全マニュアル", subject_type: "department", subject_id: "d1", from: null, to: "editor" },
      }),
    ).toBe("保全マニュアル（部門: なし → 編集）");
    expect(
      describeTarget({ resource_type: "department", resource_id: "d1", detail: { label: "製造部", user_id: "u1", role: "manager" } }),
    ).toBe("製造部（部門管理者）");
  });
});

describe("toRangeQuery", () => {
  it("日付（その日の 0 時〜翌日 0 時、ローカル時刻）を ISO にする", () => {
    const q = toRangeQuery("2026-11-01", "2026-11-09");
    expect(new Date(q.from!).getDate()).toBe(1);
    expect(new Date(q.to!).getDate()).toBe(10);
    expect(toRangeQuery("", "")).toEqual({ from: undefined, to: undefined });
  });
});

describe("LLM の操作", () => {
  it("名前とキーの入れ替えを示し、キーそのものは出さない", () => {
    expect(actionLabel("llm.credential.update")).toBe("LLM の接続を変更");
    expect(
      describeTarget({
        resource_type: "llm_credential",
        resource_id: "c1",
        detail: { label: "DeepSeek 本番", changed: [], key_rotated: true },
      }),
    ).toBe("DeepSeek 本番（キーを入れ替え）");
  });
});

describe("監査ログの日ごとの区切りと結果（specs/051 R13）", () => {
  it("並びを保ったまま、現地の日付が変わる所で区切る", () => {
    const at = (d: number, h: number) => ({ ts: new Date(2026, 11, d, h).toISOString() });
    const groups = groupByDay([at(22, 12), at(22, 1), at(10, 23)]);
    expect(groups.map((g) => [g.label, g.rows.length])).toEqual([
      ["2026年12月22日（火）", 2],
      ["2026年12月10日（木）", 1],
    ]);
  });
  it("結果を日本語にし、知らない値はそのまま出す", () => {
    expect(["ok", "denied", "error", "partial"].map(resultLabel)).toEqual(["成功", "拒否", "失敗", "partial"]);
  });
});

describe("期限切れの完全削除（specs/011 R6〜R8）", () => {
  const detail = {
    kbs: 1,
    folders: 2,
    documents: 4,
    contents: 3,
    items: [
      { kb: "旧規程", kb_deleted: true, documents: 3, files: ["a.pdf", "b.pdf"] },
      { kb: "人事", kb_deleted: false, documents: 1, files: ["評価表.xlsx"] },
      { kb: "空の箱", kb_deleted: true, documents: 0, files: [] },
    ],
  };
  const row = (d: Record<string, unknown> | null) => ({ resource_type: null, resource_id: null, action: "gc.purge", detail: d });
  it("一覧の対象は、名前と件数にする", () => {
    expect(describeTarget(row(detail))).toBe("旧規程・人事・空の箱（ナレッジベース 1 件、フォルダ 2 件、文書 4 件）");
    expect(describeTarget(row({ kbs: 1, folders: 0, contents: 1, documents: 1 }))).toBe("ナレッジベース 1 件、文書 1 件");
    expect(describeTarget(row({ kbs: 0, folders: 0, contents: 2, documents: 0 }))).toBe("使われていない内容 2 件");
  });
  it("詳細は、ナレッジベースごとに消したファイルを書く。上限を超えた分は件数で補う", () => {
    expect(purgeLines(detail)).toEqual([
      "ナレッジベース「旧規程」を中の文書ごと削除: a.pdf、b.pdf、ほか 1 件",
      "「人事」の文書: 評価表.xlsx",
      "ナレッジベース「空の箱」を削除（文書なし）",
      "フォルダ 2 件",
    ]);
  });
  it("名前の無い古い記録は、そのことを書く", () => {
    expect(purgeLines({ kbs: 1, folders: 0, contents: 1, documents: 1 })).toEqual([
      "ナレッジベース 1 件、文書 1 件（この記録には名前が残っていません）",
    ]);
    expect(purgeLines({ kbs: 0, folders: 0, contents: 2, documents: 0, items: [] })).toEqual(["使われていない内容 2 件"]);
  });
});
