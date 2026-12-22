/**
 * 列のある一覧と、その周りの部品（specs/051 R10）。道具の行・区切り・知らせ・空・失敗の形を全画面でそろえる。
 * class の定数を出すので "use client" を付けない（web/AGENTS.md）。
 */
import type { ReactNode } from "react";
import { Icon } from "@/components/icons";
import { cn } from "@/lib/utils";

/** 一覧の列見出し。列の幅（grid-cols）は使う側が行と同じものを足す */
export const listHeadClass =
  "grid items-end gap-4 border-b-[0.5px] border-divider-strong px-2 pb-2 text-caption font-medium text-muted max-md:hidden";
/** 一覧の 1 行（区切り線とホバー） */
export const listRowClass = "border-b-[0.5px] border-divider px-2 transition-colors duration-(--duration-fast) hover:bg-surface-2";
/** 一覧の 1 行の中の並び。列の幅は見出しと同じものを足す */
export const listCellsClass = "grid items-center gap-4 py-2.5";

/** 検索・絞り込み（左）と、件数・主な操作（右） */
export function Toolbar({ children, count, action }: { children?: ReactNode; count?: string; action?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-2 pb-4">
      {children}
      <div className="ml-auto flex shrink-0 items-center gap-3">
        {count && <span className="nums text-footnote text-muted">{count}</span>}
        {action}
      </div>
    </div>
  );
}

/** ページの中のまとまり（見出しと操作） */
export function Section({
  title,
  hint,
  action,
  children,
  className,
}: {
  title: string;
  hint?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={cn("min-w-0", className)}>
      <div className="flex min-h-8 flex-wrap items-center gap-x-4 gap-y-2 pb-3">
        <div className="min-w-0 flex-1">
          <h2 className="m-0 text-headline font-semibold text-fg">{title}</h2>
          {hint && <p className="m-0 mt-1 max-w-[56em] text-caption leading-[1.6] text-muted">{hint}</p>}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

/** 直さないと使えないものの知らせ（鍵が無いなど） */
export function Notice({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div role="alert" className="mb-6 flex gap-3 rounded-card bg-danger-soft px-4 py-3 text-footnote leading-[1.7] text-fg-2">
      <span className="mt-[3px] shrink-0 text-danger">
        <Icon name="alert" size={15} />
      </span>
      <div className="min-w-0">
        <b className="font-semibold text-fg">{title}</b>
        <div>{children}</div>
      </div>
    </div>
  );
}

/** 一覧が空のとき・条件に合うものが無いとき */
export function Empty({ children }: { children: ReactNode }) {
  return <p className="m-0 py-14 text-center text-body leading-[1.7] text-muted">{children}</p>;
}

/** 失敗の文。フォームの中など、間隔を親が決める所では className="py-0" */
export function ErrorText({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <p role="alert" className={cn("m-0 py-3 text-footnote text-danger", className)}>
      {children}
    </p>
  );
}
