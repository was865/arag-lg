"use client";

/**
 * サイドバーの開閉の状態。会話の画面から切り離して持つ（specs/052 R12）。
 * 会話の画面が持つと、開閉のたびに全部の回答（Markdown）を描き直し、動き出しが遅れる。
 * ここに置けば、描き直すのは状態を読む部品（外枠・サイドバー・会話の列）だけで、会話の画面は操作（useSidebarActions）だけを使う。
 */
import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";

interface SidebarActions {
  setCollapsed: (v: boolean) => void;
  toggle: () => void;
  /** 今畳んでいるか（イベントの中で読む。描画には useSidebarCollapsed を使う） */
  isCollapsed: () => boolean;
}

const Collapsed = createContext(false);
const Actions = createContext<SidebarActions | null>(null);

export const useSidebarCollapsed = () => useContext(Collapsed);

export function useSidebarActions(): SidebarActions {
  const actions = useContext(Actions);
  if (!actions) throw new Error("SidebarStateProvider の中で使う");
  return actions;
}

export function SidebarStateProvider({ isMobile, children }: { isMobile: boolean; children: ReactNode }) {
  const [collapsed, setCollapsed] = useState(false);
  const latest = useRef(collapsed);
  useEffect(() => {
    latest.current = collapsed;
  }, [collapsed]);

  // モバイルに切り替わったらサイドバーを閉じる
  const [wasMobile, setWasMobile] = useState(isMobile);
  if (wasMobile !== isMobile) {
    setWasMobile(isMobile);
    if (isMobile) setCollapsed(true);
  }

  const actions = useMemo<SidebarActions>(
    () => ({ setCollapsed, toggle: () => setCollapsed((c) => !c), isCollapsed: () => latest.current }),
    [],
  );
  return (
    <Actions value={actions}>
      <Collapsed value={collapsed}>{children}</Collapsed>
    </Actions>
  );
}
