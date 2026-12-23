"use client";

/** 管理コンソールの枠（specs/051 R1〜R3・R9）。左の欄・見出し・タブ。中身は lib/admin/nav の表から描く。 */
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, type ReactNode } from "react";
import { AdminStatusProvider, useAdminStatus } from "@/components/admin/admin-status";
import { Icon } from "@/components/icons";
import { Badge } from "@/components/ui/badge";
import { tabsListClass, tabsTriggerClass } from "@/components/ui/tabs";
import { ADMIN_SECTIONS, locateAdmin, type AdminSection } from "@/lib/admin/nav";
import { attentionItems, sectionCounts } from "@/lib/admin/overview";
import { cn } from "@/lib/utils";

export function AdminShell({ children }: { children: ReactNode }) {
  return (
    <AdminStatusProvider>
      <Frame>{children}</Frame>
    </AdminStatusProvider>
  );
}

function Frame({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const { section, page, detail } = locateAdmin(pathname);
  const main = useRef<HTMLElement>(null);
  // 枠は残るので、ページを移ったら本体の先頭へ戻す
  useEffect(() => {
    main.current?.scrollTo(0, 0);
  }, [pathname]);

  return (
    <div className="grid h-dvh grid-cols-[minmax(0,1fr)] grid-rows-[auto_minmax(0,1fr)] bg-bg bg-wash tablet:grid-cols-[268px_minmax(0,1fr)] tablet:grid-rows-1">
      <SideNav current={section.key} />
      <main
        ref={main}
        className={cn("relative flex min-h-0 min-w-0 flex-col overflow-y-auto", section.fill && "tablet:overflow-hidden")}
      >
        <header className="mx-auto w-full max-w-[1120px] shrink-0 px-9 pb-5 pt-9 max-tablet:px-4 max-tablet:pb-4 max-tablet:pt-5">
          <div className="flex min-h-8 flex-wrap items-center justify-between gap-x-6 gap-y-3">
            <h1 className="m-0 font-display text-display font-bold text-fg">{section.label}</h1>
            {section.pages.length > 1 && (
              <nav aria-label={`${section.label}の区分`} className={tabsListClass}>
                {section.pages.map((p) => (
                  <Link key={p.href} href={p.href} aria-current={p === page ? "page" : undefined} className={tabsTriggerClass}>
                    {p.label}
                  </Link>
                ))}
              </nav>
            )}
          </div>
          {page.hint && !detail && <p className="m-0 mt-2 max-w-[56em] text-footnote leading-[1.7] text-muted">{page.hint}</p>}
        </header>
        <div
          className={cn(
            "mx-auto w-full max-w-[1120px] px-9 pb-16 max-tablet:px-4 max-tablet:pb-10",
            section.fill && "tablet:min-h-0 tablet:flex-1 tablet:pb-6",
          )}
        >
          {children}
        </div>
      </main>
    </div>
  );
}

function SideNav({ current }: { current: AdminSection["key"] }) {
  const { status } = useAdminStatus();
  const counts = sectionCounts(attentionItems(status));
  const active = useRef<HTMLAnchorElement>(null);
  const badges = Object.values(counts).join();
  // 狭い画面の横の列では、今いる入口が見える所まで送る。件数は後から届いて幅を変えるので、届いたときも送り直す
  useEffect(() => {
    active.current?.scrollIntoView({ block: "nearest", inline: "center" });
  }, [current, badges]);

  return (
    <aside className="flex min-w-0 border-divider tablet:my-2 tablet:ml-2 tablet:flex-col tablet:rounded-[18px] tablet:glass-still tablet:px-2.5 tablet:py-3 max-tablet:items-center max-tablet:gap-1 max-tablet:border-b-[0.5px] max-tablet:px-2 max-tablet:py-2">
      <Link
        href="/"
        aria-label="チャットへ戻る"
        className="flex h-8 shrink-0 items-center gap-2 rounded-control px-2 text-footnote text-muted no-underline outline-none transition-colors hover:bg-divider hover:text-fg focus-visible:ring-2 focus-visible:ring-accent/50"
      >
        <Icon name="chevronLeft" size={13} />
        <span className="max-tablet:hidden">チャットへ戻る</span>
      </Link>
      <p className="m-0 px-2 pb-2.5 pt-5 text-headline font-semibold tracking-[-0.01em] text-fg max-tablet:hidden">管理コンソール</p>
      {/* relative: 中の sr-only（absolute）が欄の外へ出て、ページ全体が横に動くのを防ぐ */}
      <nav aria-label="管理" className="relative flex min-w-0 gap-0.5 tablet:flex-col max-tablet:overflow-x-auto max-tablet:[scrollbar-width:none]">
        {ADMIN_SECTIONS.map((s) => {
          const on = s.key === current;
          const n = counts[s.key] ?? 0;
          return (
            <Link
              key={s.key}
              ref={on ? active : undefined}
              href={s.pages[0].href}
              aria-current={on ? "page" : undefined}
              className={cn(
                "flex h-9 shrink-0 items-center gap-2.5 whitespace-nowrap rounded-control px-2.5 text-body no-underline outline-none transition-colors focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent/50",
                on ? "bg-surface font-semibold text-fg shadow-e1" : "text-fg-2 hover:bg-divider",
              )}
            >
              <span className={cn("max-tablet:hidden", on ? "text-accent" : "text-muted")}>
                <Icon name={s.icon} size={15} />
              </span>
              <span className="flex-1">{s.label}</span>
              {n > 0 && (
                <Badge tone="danger" className="nums">
                  {n}
                  <span className="sr-only"> 件の対応が必要</span>
                </Badge>
              )}
            </Link>
          );
        })}
      </nav>
    </aside>
  );
}
