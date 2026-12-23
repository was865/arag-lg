"use client";

// SidebarRail: サイドバーを折りたたんだときの、幅 48px のアイコンの列。
// 上に「開く」「新規作成」を固定し、その下に画面ごとのアイコン（ライブラリ・ごみ箱）を children で差し込む。
// 広い画面で折りたたんだときだけ見える。

import type { ReactNode } from "react";

import { Icon, type IconName } from "@/components/icons";
import { cn } from "@/lib/utils";

export interface SidebarRailProps {
  /** 開くボタンを押したとき（折りたたみを解く）。 */
  onExpand: () => void;
  /** 新規作成ボタンを押したとき。 */
  onNew: () => void;
  /** 開くボタンの aria-label・title。 */
  expandLabel: string;
  /** 新規作成ボタンの aria-label・title。 */
  newLabel: string;
  /** 画面ごとのアイコン（SidebarRailButton を使う）。 */
  children?: ReactNode;
}

/** 折りたたんだときのアイコンの列（769px 以上）。狭い画面では引き出しごと閉じるので出さない。 */
export function SidebarRail({ onExpand, onNew, expandLabel, newLabel, children }: SidebarRailProps) {
  return (
    <div className="absolute inset-y-0 left-0 z-[1] flex w-[48px] animate-fade-in flex-col items-center gap-2 py-3 motion-reduce:animate-none max-tablet:hidden">
      <SidebarRailButton icon="chevronRight" label={expandLabel} onClick={onExpand} />
      <SidebarRailButton icon="plus" label={newLabel} onClick={onNew} emphasis />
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
        "grid h-8 w-8 place-items-center rounded-control border-0 bg-transparent outline-none transition-colors duration-(--duration-fast) focus-visible:ring-2 focus-visible:ring-accent/50",
        active
          ? "bg-accent-soft text-accent"
          : emphasis
            ? "text-fg hover:bg-divider"
            : "text-muted hover:bg-divider hover:text-fg",
      )}
    >
      <Icon name={icon} size={14} />
    </button>
  );
}
