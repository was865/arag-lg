import { describe, expect, it } from "vitest";
import { applyEvent, explainFallback, isTerminal, liveCitations, newTurn, toSource, toToolCall, turnFromMessage, type ApiStep, type RunEvent } from "./turn";

const step = (over: Partial<ApiStep>): ApiStep => ({
  id: "c1",
  name: "search",
  label: "資料を検索",
  status: "running",
  duration_ms: 0,
  input: { query: "MX-17" },
  output: null,
  parent_id: null,
  summary: "検索しています",
  ...over,
});

const source = {
  id: "d1",
  title: "規程.pdf",
  score: 0.8,
  sections: [{ id: "x1", n: 1, heading: "3 章", body: "即時停止", block_type: "text", page: 4, figures: [] }],
};

function play(events: RunEvent[]) {
  return events.reduce(applyEvent, newTurn("MX-17 は？"));
}

describe("applyEvent", () => {
  it("ストリームを Turn に写す", () => {
    const t = play([
      { type: "run.started", run_id: "r1", thread_id: "t1", message_id: "m1", model_id: "qwen" },
      { type: "step", step: step({}) },
      { type: "step", step: step({ id: "c1:search", name: "retrieve", parent_id: "c1", input: { query: "MX-17", mode: "hybrid" } }) },
      { type: "step", step: step({ status: "done", duration_ms: 120, summary: "資料 1 件" }) },
      { type: "sources", sources: [source], citation_map: { "1": { source_id: "d1", section_id: "x1" } } },
      { type: "answer.delta", text: "停止" },
      { type: "answer.delta", text: "する[1]" },
    ]);
    expect(t.runId).toBe("r1");
    expect(t.messageId).toBe("m1");
    expect(t.steps.map((s) => [s.id, s.name, s.status])).toEqual([
      ["c1", "retrieve", "done"],
      ["c1:search", "vector_search", "running"],
    ]);
    expect(t.steps[0].durationMs).toBe(120);
    expect(t.answer).toBe("停止する[1]");
    expect(t.citationMap).toEqual({ 1: { sourceId: "d1", sectionId: "x1" } });
    expect(t.sources[0].sections[0]).toMatchObject({ heading: "3 章", page: 4, blockType: "text" });
    expect(t.streaming).toBe(true);
  });

  it("完了で本文・トークン・時間を確定し、残ったステップを閉じる", () => {
    const t = play([
      { type: "step", step: step({}) },
      { type: "answer.delta", text: "途中" },
      {
        type: "run.completed",
        message_id: "m1",
        answer: "最終の回答[1]",
        tokens_in: 100,
        tokens_out: 20,
        duration_ms: 1500,
        no_answer_reason: null,
        citation_map: { "1": { source_id: "d1", section_id: "x1" } },
        sources: [source],
        suggestions: ["続きの質問は？"], followups_pending: false, deep_offer: null,
      },
    ]);
    expect(t).toMatchObject({ answer: "最終の回答[1]", tokens: 120, durationMs: 1500, status: "done", streaming: false });
    expect(t.suggestions).toEqual(["続きの質問は？"]);
    expect(t.steps[0].status).toBe("error");
  });

  it("候補は完了の後の followups で届き、そのときストリームを閉じる（specs/028 T24）", () => {
    const completed: RunEvent = {
      type: "run.completed",
      message_id: "m1",
      answer: "回答[1]",
      tokens_in: 1,
      tokens_out: 1,
      duration_ms: 900,
      no_answer_reason: null,
      citation_map: {},
      sources: [],
      suggestions: [],
      followups_pending: true, deep_offer: null,
    };
    const done = play([completed]);
    // 完了の時点で回答は確定し、入力欄と操作は使える（実行中の扱いにしない）
    expect(done).toMatchObject({ status: "done", streaming: false, suggestions: [], followupsPending: true });
    expect(isTerminal(completed)).toBe(false);
    const fu: RunEvent = { type: "followups", message_id: "m1", suggestions: ["次は？"] };
    expect(applyEvent(done, fu)).toMatchObject({ suggestions: ["次は？"], followupsPending: false });
    // 作らない完了（利用者の設定でオフなど）は待たない
    expect(play([{ ...completed, followups_pending: false }]).followupsPending).toBe(false);
    expect(isTerminal(fu)).toBe(true);
    expect(isTerminal({ ...completed, followups_pending: false })).toBe(true);
  });

  it("書き直しで本文を空にする", () => {
    const t = play([
      { type: "answer.delta", text: "古い" },
      { type: "answer.reset" },
      { type: "answer.delta", text: "新しい" },
    ]);
    expect(t.answer).toBe("新しい");
  });

  it("失敗・取消を状態にする", () => {
    expect(play([{ type: "run.failed", code: "generation_failed", message: "失敗しました" }])).toMatchObject({
      status: "error",
      error: "失敗しました",
      streaming: false,
    });
    expect(play([{ type: "run.cancelled", message_id: "m1" }]).status).toBe("cancelled");
    expect(isTerminal({ type: "run.cancelled", message_id: "m1" })).toBe(true);
    expect(isTerminal({ type: "answer.reset" })).toBe(false);
  });

  it("同じステップを何度当てても 1 つ", () => {
    const ev: RunEvent = { type: "step", step: step({}) };
    expect(play([ev, ev, ev]).steps).toHaveLength(1);
  });
});

describe("toToolCall", () => {
  it("文書ツールは fetch_document、キーワードは語を query にする", () => {
    expect(toToolCall(step({ name: "read_section", input: { section: "[2]" } }))).toMatchObject({
      name: "fetch_document",
      input: { document: "[2]" },
    });
    expect(toToolCall(step({ name: "keyword_search", input: { terms: ["MX-17", "部品"] } })).input.query).toBe("MX-17 部品");
    expect(toToolCall(step({ name: "retrieve", input: { mode: "keyword" } })).name).toBe("bm25_search");
    expect(toToolCall(step({ name: "retrieve", parent_id: "c1:h", input: { mode: "hybrid" } })).parentId).toBe("c1");
  });
});

describe("turnFromMessage", () => {
  it("保存済みメッセージを Turn にする", () => {
    const t = turnFromMessage({
      id: "m1",
      ordinal: 1,
      query: "質問",
      answer: "回答[1]",
      status: "completed",
      model_id: "qwen",
      tokens_in: 10,
      tokens_out: 5,
      duration_ms: 900,
      steps: [step({ status: "done" })],
      sources: [source],
      citation_map: { "1": { source_id: "d1", section_id: "x1" } },
      no_answer_reason: null,
      created_at: "2026-11-09T00:00:00Z",
      suggestions: ["次は？"],
      mode: "guided",
      feedback: { rating: "down", reason_tags: ["wrong"], comment: null },
    });
    expect(t).toMatchObject({ status: "done", tokens: 15, messageId: "m1", streaming: false });
    expect(t.feedback).toEqual({ rating: "down", reasonTags: ["wrong"], comment: null });
    expect(t.citationMap[1].sectionId).toBe("x1");
    expect(t.suggestions).toEqual(["次は？"]);
  });
  it("画像つきメッセージは API の画像 URL を持つ（specs/017 R6）", () => {
    const base = {
      id: "m2", ordinal: 1, query: "この図は？", answer: "", status: "completed", model_id: null,
      tokens_in: 0, tokens_out: 0, duration_ms: 0, steps: [], sources: [], citation_map: {},
      no_answer_reason: null, created_at: "2026-11-09T00:00:00Z", feedback: null, suggestions: [], mode: "guided",
    } satisfies Omit<Parameters<typeof turnFromMessage>[0], "image">;
    const t = turnFromMessage({ ...base, image: { width: 640, height: 480, description: "棒グラフ" } }, "th1");
    expect(t.image).toEqual({ url: "/api/v1/threads/th1/messages/m2/image", width: 640, height: 480, description: "棒グラフ" });
    expect(turnFromMessage({ ...base, image: null }, "th1").image).toBeUndefined();
  });
});


describe("liveCitations（生成中の番号）", () => {
  const map = {
    1: { sourceId: "d1", sectionId: "a" },
    2: { sourceId: "d1", sectionId: "b" },
    5: { sourceId: "d2", sectionId: "c" },
  };

  it("サーバの確定時と同じく、回答に出た順に 1 から振る", () => {
    const r = liveCitations("停止[5]。点検は[2]と[5][5]。", map);
    expect(r.answer).toBe("停止[1]。点検は[2]と[1]。");
    expect(r.citationMap).toEqual({ 1: map[5], 2: map[2] });
  });

  it("まだ出典の無い番号・書きかけの記号は出さない", () => {
    expect(liveCitations("A[9]B[1", map).answer).toBe("AB");
    expect(liveCitations("A[n1]と【2】", map).answer).toBe("A[1]と[2]");
    expect(liveCitations('必要です（資料 n="1"）。資料 n="2" に記載', map).answer).toBe("必要です[1]。[2] に記載");
    expect(liveCitations('必要です（資料 n="', map).answer).toBe("必要です");
  });

  it("Markdown のリンクは触らない", () => {
    expect(liveCitations("[資料](http://x)[1]", map).answer).toBe("[資料](http://x)[1]");
  });

  it("生成中の Turn は振り直した番号で出し、完了時はサーバの値に置き換える", () => {
    const d2 = { ...source, id: "d2", sections: [{ ...source.sections[0], id: "c", n: 5 }] };
    const t = play([
      {
        type: "sources",
        sources: [source, d2],
        citation_map: { "1": { source_id: "d1", section_id: "x1" }, "5": { source_id: "d2", section_id: "c" } },
      },
      { type: "answer.delta", text: "停止する[5" },
      { type: "answer.delta", text: "]。根拠[1]" },
    ]);
    expect(t.answer).toBe("停止する[1]。根拠[2]");
    expect(t.citationMap).toEqual({ 1: { sourceId: "d2", sectionId: "c" }, 2: { sourceId: "d1", sectionId: "x1" } });
    const done = applyEvent(t, {
      type: "run.completed",
      message_id: "m1",
      answer: "停止する[1]。根拠[2]",
      tokens_in: 1,
      tokens_out: 1,
      duration_ms: 1,
      no_answer_reason: null,
      sources: [],
      citation_map: { "1": { source_id: "d2", section_id: "c" }, "2": { source_id: "d1", section_id: "x1" } },
      suggestions: [], followups_pending: false, deep_offer: null,
    });
    expect(done.answer).toBe("停止する[1]。根拠[2]");
    expect(done.rawAnswer).toBeUndefined();
  });
});

describe("explainFallback", () => {
  // 保存済みの回答（旧版の要約）: キーワード 0 件 → 意味検索 6 件
  const old = [
    step({ id: "k", name: "keyword_search", label: "キーワード検索", status: "done", summary: "資料 6 件" }),
    step({ id: "k:search", parent_id: "k", name: "retrieve", label: "検索", status: "done", input: { mode: "keyword", query: "MX-17 異常時の対応" }, output: { hits: [] }, summary: "0 件（最高スコア 0.00）" }),
    step({ id: "k:h:search", parent_id: "k:h", name: "retrieve", label: "検索", status: "done", input: { mode: "hybrid", query: "MX-17 異常時の対応" }, output: { hits: [{ title: "a", heading: "", score: 0.9 }] }, summary: "6 件（最高スコア 0.89）" }),
  ].map(toToolCall);

  it("切り替えたことを親・子の要約とラベルで示す", () => {
    const [top, kw, sem] = explainFallback(old);
    expect(top!.summary).toBe("完全一致 0 件 → セマンティック検索で資料 6 件");
    expect(kw!.summary).toBe("0 件（すべての語を含む箇所なし）");
    expect(kw!.output?.fallback).toBe(true);
    expect(sem!.label).toBe("セマンティック検索で補完");
  });

  it("何度当てても同じ・切り替えが無ければ触らない", () => {
    const once = explainFallback(old);
    expect(explainFallback(once)).toEqual(once);
    const alone = old.slice(0, 2);
    expect(explainFallback(alone)).toBe(alone);
  });
});

describe("差し戻しのあいだの下書き（staleAnswer、specs/026 T27）", () => {
  const completed: RunEvent = {
    type: "run.completed",
    message_id: "m1",
    answer: "書き直した回答",
    tokens_in: 1,
    tokens_out: 1,
    duration_ms: 1,
    no_answer_reason: null,
    citation_map: {},
    sources: [],
    suggestions: [], followups_pending: false, deep_offer: null,
  };

  it("reset でそれまでの回答を staleAnswer に残し、answer は空にする", () => {
    const t = play([{ type: "answer.delta", text: "下書き" }, { type: "answer.reset" }]);
    expect(t.answer).toBe("");
    expect(t.staleAnswer).toBe("下書き");
  });

  it("次の delta で staleAnswer を消す", () => {
    const t = play([{ type: "answer.delta", text: "下書き" }, { type: "answer.reset" }, { type: "answer.delta", text: "新" }]);
    expect(t.answer).toBe("新");
    expect(t.staleAnswer).toBeUndefined();
  });

  it("空の回答の reset では staleAnswer に入れない", () => {
    expect(play([{ type: "answer.reset" }]).staleAnswer).toBeUndefined();
    expect(play([{ type: "answer.delta", text: "  " }, { type: "answer.reset" }]).staleAnswer).toBeUndefined();
  });

  it("完了・失敗・取消で staleAnswer を消す", () => {
    const base: RunEvent[] = [{ type: "answer.delta", text: "下書き" }, { type: "answer.reset" }];
    expect(play([...base, completed]).staleAnswer).toBeUndefined();
    expect(play([...base, { type: "run.failed", code: "x", message: "失敗" } as RunEvent]).staleAnswer).toBeUndefined();
    expect(play([...base, { type: "run.cancelled" } as RunEvent]).staleAnswer).toBeUndefined();
  });
});

describe("toSource", () => {
  it("古い記録の社内システムの見出しから取得の時点を外す（時点は取得の行と回答のときの値で出す）", () => {
    const basis = "保全システム の現在の値（2026-11-18 14:52 取得）";
    const src = toSource({
      id: "s",
      kind: "system",
      title: "保全システム",
      score: null,
      sections: [
        {
          n: 1,
          id: "x",
          heading: `設備（list_equipment）・${basis}`,
          body: "",
          block_type: "table",
          page: null,
          record: { system: "保全システム", server: "cmms", tool: "list_equipment", title: "設備", args: {}, fetched_at: "", basis, columns: [], rows: [], total: 0, truncated: false, restricted: [], note: null },
        },
      ],
    } as unknown as Parameters<typeof toSource>[0]);
    expect(src.sections[0].heading).toBe("設備（list_equipment）");
  });
});
