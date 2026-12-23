"use client";

// SidebarHeader: サイドバー上部の欄。
// 右側のボタン（chevronLeft）は、広い画面では折りたたみ、狭い画面では引き出しを閉じる操作を兼ねる。

import { BrandTile } from "@/components/icons";
import { IconButton } from "@/components/ui/button";

export interface SidebarHeaderProps {
  /** 折りたたむ / 閉じるボタンを押したとき（広い画面 = 折りたたむ、狭い画面 = 引き出しを閉じる）。 */
  onToggle: () => void;
  /** 折りたたむ / 閉じるボタンの aria-label・title。 */
  closeLabel: string;
}

/** サイドバー上部: ブランド + 折りたたみ/閉じるボタン。 */
export function SidebarHeader({ onToggle, closeLabel }: SidebarHeaderProps) {
  return (
    <div className="flex items-center justify-between py-3 pl-[14px] pr-3 pb-2">
      {/* ブランド: アイコンのタイルと文字（specs/025 R41） */}
      <div className="flex items-center gap-2 text-headline font-semibold tracking-[-0.015em] text-fg">
        <BrandTile size={24} />
        <span>ARag</span>
      </div>
      <IconButton
        onClick={onToggle}
        label={closeLabel}
        icon="chevronLeft"
        iconSize={13}
      />
    </div>
  );
}
