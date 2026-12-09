import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { REVEAL_MS, revealScheme } from "./scheme-reveal";

// テストは node で動くので、使う分だけの document / window を置く
const W = 1000;
const H = 600;
let animate: ReturnType<typeof vi.fn>;
let doc: { startViewTransition?: unknown; documentElement: { animate: unknown } };

const button = () => ({ getBoundingClientRect: () => ({ left: 100, top: 10, width: 40, height: 40 }) }) as unknown as Element;
const setReduced = (reduced: boolean) =>
  vi.stubGlobal("window", { innerWidth: W, innerHeight: H, matchMedia: (query: string) => ({ matches: reduced && query.includes("reduce") }) });

beforeEach(() => {
  animate = vi.fn();
  doc = { documentElement: { animate } };
  vi.stubGlobal("document", doc);
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe("revealScheme", () => {
  it("View Transitions が無いときはすぐ切り替える", () => {
    setReduced(false);
    const apply = vi.fn();
    expect(revealScheme(button(), apply)).toBe(false);
    expect(apply).toHaveBeenCalledOnce();
  });

  it("動きを減らす設定では円を使わない", () => {
    setReduced(true);
    const start = vi.fn();
    doc.startViewTransition = start;
    const apply = vi.fn();
    expect(revealScheme(button(), apply)).toBe(false);
    expect(apply).toHaveBeenCalledOnce();
    expect(start).not.toHaveBeenCalled();
  });

  it("押した位置が無いときはすぐ切り替える", () => {
    setReduced(false);
    const start = vi.fn();
    doc.startViewTransition = start;
    const apply = vi.fn();
    expect(revealScheme(null, apply)).toBe(false);
    expect(apply).toHaveBeenCalledOnce();
    expect(start).not.toHaveBeenCalled();
  });

  it("新しい画面をボタンの中心から遠い角まで広がる円で見せる", async () => {
    setReduced(false);
    doc.startViewTransition = (update: () => void) => {
      update();
      return { ready: Promise.resolve() };
    };
    const apply = vi.fn();
    expect(revealScheme(button(), apply)).toBe(true);
    expect(apply).toHaveBeenCalledOnce();
    await Promise.resolve();
    await Promise.resolve();
    expect(animate).toHaveBeenCalledOnce();
    const [frames, options] = animate.mock.calls[0] as [{ clipPath: string[] }, KeyframeAnimationOptions];
    const radius = Math.hypot(W - 120, H - 30);
    expect(frames.clipPath).toEqual(["circle(0px at 120px 30px)", `circle(${radius}px at 120px 30px)`]);
    expect(options).toMatchObject({ duration: REVEAL_MS, pseudoElement: "::view-transition-new(root)" });
  });
});
