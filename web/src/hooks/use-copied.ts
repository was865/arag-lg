"use client";

import { useEffect, useRef, useState } from "react";

/** コピーした直後だけ true（押した場所の記号をチェックに変える）。続けて押すと数え直す。 */
export function useCopied(ms = 1400): [boolean, () => void] {
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const mark = () => {
    clearTimeout(timer.current);
    setCopied(true);
    timer.current = setTimeout(() => setCopied(false), ms);
  };
  return [copied, mark];
}
