import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { AgentActivity } from "@/components/chat/agent-activity";
import { SystemFields } from "@/components/chat/tool-steps/system-fields";
import { LocaleProvider } from "@/i18n/context";
import { ja } from "@/i18n/locales/ja";
import type { ToolCall } from "@/lib/types";

function r(node: React.ReactNode) {
  return renderToStaticMarkup(
    <LocaleProvider locale="ja" dict={ja}>
      {node}
    </LocaleProvider>,
  );
}

const loading: ToolCall = {
  id: "system-model-load-1",
  name: "system",
  label: "モデルの読み込み",
  status: "running",
  durationMs: 0,
  input: { kind: "model_load", model: "gemma4-12b" },
  output: null,
  summary: "モデルを読み込み中（gemma4-12b）",
};

describe("モデルの読み込み（specs/041 R10）", () => {
  it("読み込みを待つあいだ「モデルを読み込み中」と経過時間を出す", () => {
    const html = r(
      <AgentActivity steps={[loading]} variant="card" running expandedMap={{}} onToggleStep={() => {}} />,
    );
    expect(html).toContain("モデルを読み込み中（gemma4-12b）");
    expect(html).toContain("待ち 0 秒");
  });

  it("済んだ読み込みは待った時間と、前に載っていたモデルを読める名前で出す", () => {
    const html = r(
      <SystemFields
        data={{ kind: "model_load", state_before: "not_loaded", loaded_before: ["bge-m3", "qwen4-35b-a3b"], waited_ms: 4210 }}
        t={ja}
      />,
    );
    expect(html).toContain("読み込み前の状態");
    expect(html).toContain("未読み込み");
    expect(html).toContain("bge-m3, qwen4-35b-a3b");
    expect(html).toContain("待った時間（ms）");
  });

  it("応答のモデル名の食い違いは頼んだ名前と返った名前を出す", () => {
    const html = r(<SystemFields data={{ kind: "model_mismatch", requested: "gemma4-12b", served: "qwen4-35b-a3b" }} t={ja} />);
    expect(html).toContain("リクエストしたモデル");
    expect(html).toContain("応答したモデル");
    expect(html).toContain("qwen4-35b-a3b");
  });
});

describe("混雑の案内（specs/056 R8）", () => {
  const crowded: ToolCall = {
    id: "system-run-crowded",
    name: "system",
    label: "ほかの質問との重なり",
    status: "done",
    durationMs: 0,
    input: { kind: "run_crowded" },
    output: { others: 2 },
    summary: "同じモデルでほかに 2 件の質問に回答中",
  };
  const view = (p: { running: boolean; answering?: boolean }) =>
    r(<AgentActivity steps={[crowded]} variant="card" expandedMap={{}} onToggleStep={() => {}} {...p} />);

  it("回答が流れ始めるまで、ほかの質問の数と時間がかかることを出す", () => {
    expect(view({ running: true })).toContain("ほかに 2 件の質問に回答中のため、時間がかかることがあります");
  });

  it("回答が流れ始めた後と、済んだ回答には出さない", () => {
    expect(view({ running: true, answering: true })).not.toContain("時間がかかることがあります");
    expect(view({ running: false })).not.toContain("時間がかかることがあります");
  });
});
