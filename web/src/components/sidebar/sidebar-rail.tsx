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
  /** 開くボタンを押したとき（畳んだ状態を解く）。 */
  onExpand: () => void;
  /** 新規作成ボタンを押したとき。 */
  onNew: () => void;
  /** 検索（⌘K）を開く。無ければボタンを出さない */
  onSearch?: () => void;
  searchLabel?: string;
  /** 開くボタンの aria-label・title。 */
  expandLabel: string;
  /** 新規作成ボタンの aria-label・title。 */
  newLabel: string;
  /** 画面ごとのアイコン（SidebarRailButton を使う）。 */
  children?: ReactNode;
}

/** 畳んだときのボタンの列（769px 以上）。狭い画面では引き出しごと閉じるので出さない。 */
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
  /** 選択中か（accent の色で示す）。 */
  active?: boolean;
  /** 強調するか（ふだんから text-fg）。主な操作（新規作成）に使う。 */
  emphasis?: boolean;
}

/** アイコンの列で共通に使うボタン。 */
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
