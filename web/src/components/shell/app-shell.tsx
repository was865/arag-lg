"use client";

// AppShell：知识助手（chat）与业务智能体（agent）共用的外壳框架（纯布局，无业务状态）。
// 拥有：响应式 grid 根（sidebar | main | 可选 rightPanel）+ 移动/平板抽屉遮罩（backdrop）。
// 不拥有：折叠/右面板/媒体查询等状态——全部由容器层受控传入，保证迁移行为零变化。
// 模态等 fixed 浮层不放进 AppShell，由容器层作为 AppShell 的兄弟节点渲染（fixed 定位与 DOM 位置无关）。

import type { ReactNode } from "react";
import { AnimatePresence, m } from "motion/react";
import { DURATION, EASE } from "@/lib/motion";

import { cn } from "@/lib/utils";

export interface AppShellProps {
  /** 左侧栏插槽（chat 的 Sidebar / agent 的 AgentSidebar）。移动端由各自侧栏内部的抽屉 class 负责。 */
  sidebar: ReactNode;
  /** 主列插槽（header + body + composer）。 */
  children: ReactNode;
  /** 右侧面板插槽（chat=引用面板 / agent=知识库面板）。仅在 rightPanelShown 时由容器层传入元素。 */
  rightPanel?: ReactNode;
  /** 侧栏是否折叠（驱动 data-sb 与 grid 列宽 260↔48）。 */
  sidebarCollapsed: boolean;
  /** 右面板是否展示（驱动 data-rp 与第三列）。 */
  rightPanelShown: boolean;
  /** 右面板宽度（写入 --rp-width）。 */
  panelWidth: number;
  /** 紧凑密度（整体字号 13px）。 */
  compact: boolean;
  /** 抽屉遮罩是否可见（移动/平板）。 */
  backdropVisible: boolean;
  /** 点击遮罩触发（容器层据此关闭侧栏抽屉 / 右面板）。 */
  onBackdropClick: () => void;
}

/**
 * 外壳框架（纯展示）。grid 列模板与 chat 历史实现逐字一致，迁移须保行为：
 *   - 移动端：单列（侧栏/右面板为 fixed 覆盖层，由各自组件内部负责）
 *   - tablet/wide：[侧栏 auto | 主列 1fr]，wide 且右面板开时追加第三列 var(--rp-width)
 *   - 侧栏の幅（260 ⇄ 48）は Sidebar 自身が持って動かす。第三列は場所を空けるだけで、面板は右端に重ねて滑らせる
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
