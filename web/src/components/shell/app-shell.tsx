"use client";

// AppShell: 会話の画面の外枠（配置だけを受け持ち、業務の状態は持たない）。
// 持つもの: 画面幅で列が変わる grid の根（sidebar | main | 任意の rightPanel）、右パネルの出入りの動き、狭い画面の引き出しの背景幕（backdrop）。
// 持たないもの: 折りたたみ・右パネルの開閉・画面幅の判定などの状態。すべて呼び出し側（chat-app.tsx）が props で渡す。
// ダイアログなど画面全体に重ねるものはここに入れず、呼び出し側が AppShell の隣に描く。

import type { ReactNode } from "react";
import { AnimatePresence, m } from "motion/react";
import { DURATION, EASE } from "@/lib/motion";

import { cn } from "@/lib/utils";

export interface AppShellProps {
  /** 左のサイドバー。狭い画面での引き出しの動きは Sidebar 自身が受け持つ。 */
  sidebar: ReactNode;
  /** 中央の列（ヘッダー + 本文 + 入力欄）。 */
  children: ReactNode;
  /** 右パネル（出典など）。呼び出し側が、開いているときだけ要素を渡す。 */
  rightPanel?: ReactNode;
  /** サイドバーを折りたたんでいるか（data-sb に出す。幅は Sidebar 自身が変える）。 */
  sidebarCollapsed: boolean;
  /** 右パネルを開いているか（data-rp に出し、広い画面で第三列を空ける）。 */
  rightPanelShown: boolean;
  /** 右パネルの幅（px。--rp-width に入れる）。 */
  panelWidth: number;
  /** 表示の密度を詰めるか（基準の文字を text-body にする）。 */
  compact: boolean;
  /** 背景幕を見せるか（狭い画面で引き出しや右パネルが開いているとき）。 */
  backdropVisible: boolean;
  /** 背景幕を押したとき（呼び出し側がサイドバーと右パネルを閉じる）。 */
  onBackdropClick: () => void;
}

/**
 * 外枠（表示だけ）。grid の列:
 *   - 狭い画面: 1 列（サイドバーと右パネルは fixed で上に重ねる）
 *   - tablet 以上: [サイドバー auto | 中央 1fr]。wide で右パネルが開いているときだけ、第三列 var(--rp-width) を足す
 *   - サイドバーの幅（260 ⇄ 48）は Sidebar 自身が持って動かす。第三列は場所を空けるだけで、パネルは右端に重ねて滑らせる
 *     （列の幅はすぐ変わるので、本文の折り返しは 1 度しか変わらない。specs/025 R55・R56）
 */
export function AppShell({
  sidebar,
  children,
  rightPanel,
  sidebarCollapsed,
  rightPanelShown,
  panelWidth,
  compact,
  backdropVisible,
  onBackdropClick,
}: AppShellProps) {
  return (
    <div
      className={cn(
        // isolate で重なりの単位を作り、首ページの漂う光（-z-10 の canvas）をこの地のすぐ上に挟む。
        // 光は半透明のサイドバー越しにも見える（specs/025 R44）
        "group/shell relative isolate grid h-dvh overflow-hidden bg-bg text-callout",
        // 淡い色はサイドバーの後ろに置くもの。畳んだら読む所に出てしまうので、一緒に消す
        "before:pointer-events-none before:absolute before:inset-0 before:-z-10 before:bg-wash before:transition-opacity before:duration-(--duration-glide) data-[sb=collapsed]:before:opacity-0",
        compact && "text-body",
        "grid-cols-[1fr]",
        "tablet:grid-cols-[auto_minmax(0,1fr)] wide:data-[rp=open]:grid-cols-[auto_minmax(0,1fr)_var(--rp-width)]",
      )}
      data-sb={sidebarCollapsed ? "collapsed" : "open"}
      data-rp={rightPanelShown ? "open" : "closed"}
      style={{ ["--rp-width" as string]: `${panelWidth}px` }}
    >
      {sidebar}

      {children}

      <AnimatePresence>
        {rightPanel && (
          <m.div
            key="right-panel"
            initial={{ x: "100%" }}
            animate={{ x: 0, transition: { duration: DURATION.slow, ease: EASE.out } }}
            exit={{ x: "100%", transition: { duration: DURATION.mid, ease: EASE.in } }}
            className="absolute inset-y-0 right-0 z-20 grid w-(--rp-width) grid-cols-[minmax(0,1fr)] max-wide:fixed max-wide:z-[60] max-wide:w-[min(440px,50vw)] max-wide:shadow-[-8px_0_32px_rgba(0,0,0,0.16)] max-md:w-[min(440px,92vw)]"
          >
            {rightPanel}
          </m.div>
        )}
      </AnimatePresence>

      {/* Drawer backdrop (mobile + tablet) */}
      <div
        className="hidden fixed inset-0 z-[55] bg-[rgba(15,13,10,0.42)] opacity-0 transition-opacity duration-(--duration-mid) [pointer-events:none] data-[visible=true]:opacity-100 data-[visible=true]:[pointer-events:auto] max-wide:block"
        data-visible={backdropVisible ? "true" : "false"}
        onClick={onBackdropClick}
        aria-hidden
      />
    </div>
  );
}
