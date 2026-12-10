import { describe, expect, it } from "vitest";
import { computeOverflow } from "@/components/ui/use-overflow";

describe("computeOverflow", () => {
  it("はみ出しが無ければ両方 false", () => {
    expect(computeOverflow({ scrollLeft: 0, scrollWidth: 300, clientWidth: 300 })).toMatchObject({ left: false, right: false });
  });

  it("先頭ではみ出しがあれば right のみ true", () => {
    expect(computeOverflow({ scrollLeft: 0, scrollWidth: 500, clientWidth: 300 })).toMatchObject({ left: false, right: true });
  });

  it("中間までスクロールすると両側 true", () => {
    expect(computeOverflow({ scrollLeft: 100, scrollWidth: 500, clientWidth: 300 })).toMatchObject({ left: true, right: true });
  });

  it("末尾までスクロールすると left のみ true", () => {
    expect(computeOverflow({ scrollLeft: 200, scrollWidth: 500, clientWidth: 300 })).toMatchObject({ left: true, right: false });
  });

  it("1px 未満の端数は許容する", () => {
    expect(computeOverflow({ scrollLeft: 0.5, scrollWidth: 300.4, clientWidth: 300 })).toMatchObject({ left: false, right: false });
  });
  it("縦の続き", () => {
    const m = { scrollLeft: 0, scrollWidth: 200, clientWidth: 200, clientHeight: 300, scrollHeight: 500 };
    expect(computeOverflow({ ...m, scrollTop: 0 })).toEqual({ top: false, bottom: true, left: false, right: false });
    expect(computeOverflow({ ...m, scrollTop: 100 })).toMatchObject({ top: true, bottom: true });
    expect(computeOverflow({ ...m, scrollTop: 200 })).toMatchObject({ top: true, bottom: false });
  });
});

describe("watchOverflow", () => {
  // node の環境には DOM が無いので、観測の口を偽物にして確かめる
  function fakes() {
    const observed: unknown[] = [];
    let onMutate: ((records: { addedNodes: unknown[] }[]) => void) | null = null;
    class RO {
      observe(t: unknown) { observed.push(t); }
      disconnect() {}
    }
    class MO {
      constructor(cb: (records: { addedNodes: unknown[] }[]) => void) { onMutate = cb; }
      observe() {}
      disconnect() {}
    }
    return { observed, RO, MO, mutate: (nodes: unknown[]) => onMutate?.([{ addedNodes: nodes }]) };
  }
  function element(children: unknown[]) {
    return { children, addEventListener() {}, removeEventListener() {} };
  }

  it("後から足された子（流れてくる根拠のカード）も見て、測り直す", async () => {
    const { watchOverflow } = await import("@/components/ui/use-overflow");
    const f = fakes();
    const first = { id: 1, nodeType: 1 };
    let measured = 0;
    const el = element([first]);
    watchOverflow(el as unknown as HTMLElement, () => { measured += 1; }, { ResizeObserver: f.RO, MutationObserver: f.MO } as never);
    expect(f.observed).toEqual([el, first]);
    expect(measured).toBe(1);
    const card = { id: 2, nodeType: 1 };
    f.mutate([card, { nodeType: 3 }]);
    expect(f.observed).toEqual([el, first, card]);
    expect(measured).toBe(2);
  });
});
