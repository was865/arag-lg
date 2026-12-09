"use client";

// ThemeToggle: ライト / ダークの切り替えボタン（会話とエージェントの上部バーで共用）。
// 新しい配色は押したボタンを中心に円で広がり（lib/scheme-reveal）、記号（太陽 ⇄ 月）は回りながら入れ替わる。

import { useState } from "react";
import { Icon } from "@/components/icons";
import { IconButton } from "@/components/ui/button";
import { useT } from "@/i18n/context";
import { revealScheme } from "@/lib/scheme-reveal";

export interface ThemeToggleProps {
  /** 今がダークか */
  dark: boolean;
  /** 切り替える */
  onToggle: () => void;
  /** 大きさ・位置を変えるとき */
  className?: string;
}

/**
 * 配色の記号。表示した後に配色が替わったときだけ、新しい記号が −90° から回って現れる
 * （最初の表示では動かさない。動きを減らす設定では globals.css が止める）。
 */
export function ThemeIcon({ dark, size = 14 }: { dark: boolean; size?: number }) {
  const [initial] = useState(dark);
  const [changed, setChanged] = useState(false);
  if (!changed && dark !== initial) setChanged(true);
  return <Icon key={dark ? "sun" : "moon"} name={dark ? "sun" : "moon"} size={size} className={changed ? "theme-icon-swap" : undefined} />;
}

/** 上部バーの配色の切り替え */
export function ThemeToggle({ dark, onToggle, className }: ThemeToggleProps) {
  const { t } = useT();
  return (
    <IconButton
      label={t.workspace.themeToggleAriaLabel}
      tooltip={false}
      title={dark ? t.workspace.toLight : t.workspace.toDark}
      onClick={(e) => revealScheme(e.currentTarget, onToggle)}
      className={className}
    >
      <ThemeIcon dark={dark} />
    </IconButton>
  );
}
