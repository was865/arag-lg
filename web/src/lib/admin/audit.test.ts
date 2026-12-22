import { describe, expect, it } from "vitest";
import { actionLabel, describeTarget, groupByDay, resultLabel, toRangeQuery } from "@/lib/admin/audit";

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
