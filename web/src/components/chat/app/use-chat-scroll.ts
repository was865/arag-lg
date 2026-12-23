"use client";

/** 会話のスクロール。生成中は下に追従し、利用者が上へ送ったらすぐ止めて「最新へ」を出す（specs/025 R57）。 */
import { useCallback, useEffect, useRef, useState } from "react";
import { followAfterScroll } from "@/lib/chat/follow-scroll";

/** 下端からこれより離れたら「最新へ」を出す */
const AWAY = 120;

const smooth = (): ScrollBehavior =>
  window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth";

export function useChatScroll(turns: unknown, running: boolean) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const following = useRef(true);
  const lastTop = useRef(0);
  /** 送信した直後の 1 回だけ、新しい質問まで滑らかに送る */
  const glide = useRef(false);
  const [awayFromBottom, setAwayFromBottom] = useState(false);
  // 会話を少しでも下へ送ったか（上部バーの区切り線は、送ったときだけ出す）
  const [scrolled, setScrolled] = useState(false);

  /**
   * 追従していない間は、今見えている所までの高さを中身に残す。確認での書き直しは最初の 1 文字で長い下書きを
   * 置き換えるので、残さないと中身が縮み、上で読んでいる人の位置が飛ぶ（specs/025 R57）。追従に戻ったら外す。
   */
  const hold = (el: HTMLElement) => {
    const content = el.firstElementChild as HTMLElement | null;
    if (!content) return;
    if (following.current) content.style.minHeight = "";
    else if (running || content.style.minHeight) content.style.minHeight = `${Math.ceil(el.scrollTop + el.clientHeight)}px`;
  };

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    hold(el);
    if (following.current) {
      el.scrollTo({ top: el.scrollHeight, behavior: glide.current ? smooth() : "auto" });
      glide.current = false;
    } else {
      // 追従していない間に回答が伸びると scroll は起きないので、ここでも見る
      setAwayFromBottom(el.scrollHeight - el.scrollTop - el.clientHeight >= AWAY);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- 中身が変わったときだけ動かす
  }, [turns]);

  /**
   * 会話の上に浮く入力欄。高さを測って、末尾が隠れないだけの余白（--dock-h）を取る。
   * 伸びたとき（複数行・添付）も、追従している間は末尾を見せ続ける（specs/052 R5）。
   */
  const dockRef = useCallback((dock: HTMLElement | null) => {
    if (!dock) return;
    const ro = new ResizeObserver(() => {
      const el = scrollRef.current;
      if (!el) return;
      el.style.setProperty("--dock-h", `${dock.offsetHeight}px`);
      if (following.current) el.scrollTop = el.scrollHeight;
    });
    ro.observe(dock);
    return () => ro.disconnect();
  }, []);

  const onScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    const top = el.scrollTop;
    const distance = el.scrollHeight - top - el.clientHeight;
    following.current = followAfterScroll({ following: following.current, top, lastTop: lastTop.current, distance });
    lastTop.current = top;
    hold(el);
    setAwayFromBottom(!following.current && distance >= AWAY);
    setScrolled(top > 4);
  };

  const jumpToLatest = () => {
    const el = scrollRef.current;
    if (!el) return;
    following.current = true;
    setAwayFromBottom(false);
    hold(el);
    el.scrollTo({ top: el.scrollHeight, behavior: smooth() });
  };

  /** 次の描画から下に追従させる（送信したとき） */
  const stick = () => {
    following.current = true;
    glide.current = true;
  };

  /** スレッドを切り替えたとき */
  const reset = () => {
    following.current = true;
    lastTop.current = 0;
    setAwayFromBottom(false);
    setScrolled(false);
  };

  return { scrollRef, dockRef, onScroll, awayFromBottom, scrolled, jumpToLatest, stick, reset };
}
