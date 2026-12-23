"use client";

/** 上へ送っているときに出す「最新へ」（生成中なら「生成中の回答へ」）。 */
import { AnimatePresence, m } from "motion/react";
import { DURATION } from "@/lib/motion";

export function JumpToLatest({ visible, running, onJump }: { visible: boolean; running: boolean; onJump: () => void }) {
  return (
    <AnimatePresence>
      {visible && (
        <m.div
          key="jump"
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 8, transition: { duration: DURATION.exit } }}
          className="pointer-events-none relative z-[3] col-start-1 row-start-1 h-0 self-end"
        >
          <button
            type="button"
            onClick={onJump}
            className="pointer-events-auto absolute -top-12 left-1/2 z-10 inline-flex h-8 -translate-x-1/2 items-center gap-1.5 rounded-full glass [--glass-blur:8px] px-3.5 text-footnote font-medium text-fg outline-none transition-[scale] duration-(--duration-mid) ease-(--ease-spring) active:scale-95 focus-visible:ring-2 focus-visible:ring-accent/50 motion-reduce:active:scale-100"
          >
            <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden>
              <path d="M8 3v10M8 13l-4-4M8 13l4-4" stroke="currentColor" strokeWidth="1.6" fill="none" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            {running ? "生成中の回答へ" : "最新へ"}
          </button>
        </m.div>
      )}
    </AnimatePresence>
  );
}
