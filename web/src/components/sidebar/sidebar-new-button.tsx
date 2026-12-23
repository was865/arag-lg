"use client";

// SidebarNewButton: サイドバーの「新規スレッド」ボタン。
// 表示だけを受け持つ。shortcut を渡すと末尾にキー操作の札（kbd）を出す。

import { Icon, type IconName } from "@/components/icons";
import { cn } from "@/lib/utils";

export interface SidebarNewButtonProps {
  /** ボタンの文言。 */
  label: string;
  /** 押したとき。 */
  onClick: () => void;
  /** 渡すと末尾に kbd の札を出す（例 "⌘N"）。未指定なら出さない。 */
  shortcut?: string;
  /** 先頭のアイコン（既定は plus）。 */
  icon?: IconName;
  /** 追加 class（マージン上書き等）。 */
  className?: string;
}

/** サイドバーの新規作成ボタン: アイコン + 文言 + 任意のキー操作の札。 */
export function SidebarNewButton({ label, onClick, shortcut, icon = "plus", className }: SidebarNewButtonProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        // 墨色の主ボタン（specs/025 R40）。kbd は地に溶かす
        "mx-3 mb-2 flex h-9 items-center gap-2 rounded-card border-0 bg-fg px-3 text-body font-semibold text-bg shadow-e1 transition-[opacity,transform] duration-(--duration-fast) hover:opacity-90 active:scale-[0.98] motion-reduce:active:scale-100 [&>kbd]:border-0 [&>kbd]:bg-transparent [&>kbd]:text-bg/60",
        className,
      )}
    >
      <Icon name={icon} size={13} />
      <span className="flex-1 text-left">{label}</span>
      {shortcut && <kbd className="[@media(hover:none)]:hidden">{shortcut}</kbd>}
    </button>
  );
}
