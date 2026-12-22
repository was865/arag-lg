"use client";

// SidebarRail: 畳んだサイドバーの道具の列。広い画面で畳んだときだけ出す。
// 「開く」「新規」「検索」のあとに、画面ごとのボタンを children で差し込む。
// 柱は残さず、ボタンの数だけの高さのカプセルにする（specs/052 R11。高さは railHeight で Sidebar が当てる）。

import type { ReactNode } from "react";

import { Icon, type IconName } from "@/components/icons";
import { cn } from "@/lib/utils";

const BUTTON = 32;
const GAP = 4;
const PAD = 8;

/** ボタン n 個を包むカプセルの高さ（px）。下の h-8・gap-1・py-2 と同じ値 */
export const railHeight = (n: number) => n * BUTTON + Math.max(0, n - 1) * GAP + PAD * 2;

/** 畳んだときの部品の出入り。元の中身が消え、枠がまとまる頃に出す。開くときはすぐ消す */
export const railFade = (shown: boolean) =>
  cn(
    "transition-opacity motion-reduce:transition-none! max-tablet:hidden",
    shown ? "delay-[120ms] duration-(--duration-mid)" : "opacity-0 duration-(--duration-fast)",
  );

export interface SidebarRailProps {
  /** 畳んでいるか。開いている間も描いたままにし、操作と読み上げからは外す */
  shown: boolean;
  /** 展开ボタン回调（折叠解除）。 */
  onExpand: () => void;
  /** 新建ボタン回调。 */
  onNew: () => void;
  /** 検索（⌘K）を開く。無ければボタンを出さない */
  onSearch?: () => void;
  searchLabel?: string;
  /** 展开ボタンの aria-label/title。 */
  expandLabel: string;
  /** 新建ボタンの aria-label/title。 */
  newLabel: string;
  /** 页面専属图标（SidebarRailButton 推奨）。 */
  children?: ReactNode;
}

/** 折叠态 icon rail（桌面 ≥769px）。移动端は抽屉が闭じるため非描画。 */
export function SidebarRail({ shown, onExpand, onNew, onSearch, searchLabel = "", expandLabel, newLabel, children }: SidebarRailProps) {
  return (
    <div inert={!shown} className={cn("absolute left-0 top-0 z-[1] flex w-[47px] flex-col items-center gap-1 py-2", railFade(shown))}>
      <SidebarRailButton icon="chevronRight" label={expandLabel} onClick={onExpand} />
      <SidebarRailButton icon="plus" label={newLabel} onClick={onNew} emphasis />
      {onSearch && <SidebarRailButton icon="search" label={searchLabel} onClick={onSearch} />}
      {children}
    </div>
  );
}

export interface SidebarRailButtonProps {
  icon: IconName;
  label: string;
  onClick: () => void;
  /** 选中态（accent 高亮）。 */
  active?: boolean;
  /** 強調表示（rest 時 text-fg）。primary なアクション（新建）用。 */
  emphasis?: boolean;
}

/** rail 内の统一スタイル icon 按钮。 */
export function SidebarRailButton({ icon, label, onClick, active = false, emphasis = false }: SidebarRailButtonProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      data-active={active ? "true" : "false"}
      className={cn(
        "grid h-8 w-8 place-items-center rounded-full border-0 bg-transparent outline-none transition-colors duration-(--duration-fast) focus-visible:ring-2 focus-visible:ring-accent/50",
        active
          ? "bg-accent-soft text-accent"
          : emphasis
            ? "text-fg hover:bg-divider"
            : "text-muted hover:bg-divider hover:text-fg",
      )}
    >
      <Icon name={icon} size={15} />
    </button>
  );
}
