"use client";

import { Spinner } from "@/components/ui/spinner";
import { SHORTCUT_LABEL } from "@/lib/shortcuts";
import { useState } from "react";
import { AnimatePresence, m } from "motion/react";
import { LiveNumber } from "@/components/ui/live-number";
import { DURATION, EASE } from "@/lib/motion";
import { Icon, type IconName } from "@/components/icons";
import { kbGlyph } from "@/lib/home";
import { IconButton } from "@/components/ui/button";
import { SidebarHeader } from "@/components/sidebar/sidebar-header";
import { SidebarNewButton } from "@/components/sidebar/sidebar-new-button";
import { SidebarRail, SidebarRailButton } from "@/components/sidebar/sidebar-rail";
import { SidebarUserFooter } from "@/components/sidebar/sidebar-footer";
import { ThreadRow, ThreadMenuItems } from "@/components/sidebar/thread-item";
import { SidebarSearchResults } from "@/components/sidebar/sidebar-search-results";
import { useThreadSearch } from "@/hooks/use-thread-search";
import { cn } from "@/lib/utils";
import { groupThreads } from "@/lib/chat/thread-groups";
import type { AppUser, ThreadSummary } from "@/lib/types";
import { refreshKbs, useKbs } from "@/hooks/use-kbs";
import { useDepartments } from "@/hooks/use-departments";
import { CreateKbDialog } from "@/components/access/create-kb-dialog";
import { useT } from "@/i18n/context";
import { Badge } from "@/components/ui/badge";

interface SidebarProps {
  collapsed: boolean;
  /** 狭い画面で引き出しとして開いているか（SSR と最初の描画では false） */
  drawerOpen: boolean;
  onToggle: () => void;
  threads: ThreadSummary[];
  activeThreadId: string;
  onSelectThread: (id: string) => void;
  onNewChat: () => void;
  onOpenSettings?: () => void;
  /** org admin のときだけ渡される（未指定ならメニューに出さない）。 */
  onOpenAdmin?: () => void;
  /** 稼働日カレンダー（閲覧のみ）を開く（未指定ならメニューに出さない）。 */
  onOpenWorkCalendar?: () => void;
  onOpenHelp?: () => void;
  /** ⌘K のコマンドパレットを開く */
  onOpenPalette?: () => void;
  onSignOut?: () => void;
  onToggleTheme: () => void;
  onRenameThread: (id: string, title: string) => void | Promise<void>;
  onDeleteThread: (id: string) => void | Promise<void>;
  onToggleStar: (id: string, pinned: boolean) => void | Promise<void>;
  onAddToProject?: (id: string) => void;
  dark: boolean;
  user: AppUser;
  /** KB ライブラリを開く（null = すべての文書）。 */
  onOpenLibrary?: (kbId: string | null) => void;
  /** ライブラリを開いて即ファイル選択を出す（「文書を追加」）。 */

  /** ごみ箱ビューを開く。 */
  onOpenTrash?: () => void;
  /** ライブラリ表示中の KB（undefined = ライブラリ非表示、null = すべての文書）。 */
  activeKbId?: string | null;
  /** ごみ箱ビュー表示中か。 */
  trashActive?: boolean;
  dataSourceCount: number;
}

/**
 * 広い画面: 幅だけを 260 ⇄ 48 で動かし、中身は 260 のまま淡く入れ替える（文字を押しつぶさない）。
 * 狭い画面: 左から出入りする引き出し。閉じている間は画面の外に置く（specs/025 R55）。
 */
const asideClass =
  "relative min-h-0 overflow-hidden border-r-[0.5px] border-divider bg-bg-2/65 backdrop-blur-xl motion-reduce:transition-none! " +
  "tablet:w-[260px] tablet:transition-[width] tablet:duration-(--duration-mid) tablet:ease-(--ease-out) tablet:data-[collapsed]:w-[48px] " +
  "max-tablet:fixed max-tablet:inset-y-0 max-tablet:left-0 max-tablet:z-[60] max-tablet:w-[284px] max-tablet:max-w-[86vw] max-tablet:border-r-0 max-tablet:bg-bg-2/85 " +
  "max-tablet:invisible max-tablet:-translate-x-full max-tablet:transition-[translate,visibility] max-tablet:duration-(--duration-mid) max-tablet:ease-(--ease-in) " +
  "max-tablet:data-[drawer=open]:visible max-tablet:data-[drawer=open]:translate-x-0 max-tablet:data-[drawer=open]:duration-(--duration-slow) max-tablet:data-[drawer=open]:ease-(--ease-out) max-tablet:data-[drawer=open]:shadow-[8px_0_32px_rgba(0,0,0,0.18)]";

export function Sidebar(props: SidebarProps) {
  const {
    collapsed, drawerOpen, onToggle, threads, activeThreadId, onSelectThread, onNewChat,
    onRenameThread, onDeleteThread, onToggleStar, onAddToProject,
    onOpenLibrary, onOpenTrash, activeKbId, trashActive, dataSourceCount,
  } = props;
  const { t } = useT();
  const [filter, setFilter] = useState("");
  const [menuId, setMenuId] = useState<string | null>(null);
  const [renameId, setRenameId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState("");
  // アクセス可能 KB。共有 KB があるときだけサイドバーに内訳を列挙する。
  const { kbs } = useKbs();
  const hasSharedKbs = kbs.some((k) => k.kind !== "personal");
  // 共有の KB を作れるのは admin と部門管理者（specs/024 R9）
  const isAdmin = Boolean(props.onOpenAdmin);
  const { departments } = useDepartments(Boolean(onOpenLibrary));
  const managed = isAdmin ? departments : departments.filter((d) => d.my_role === "manager");
  const canCreateKb = Boolean(onOpenLibrary) && (isAdmin || managed.length > 0);
  const [creatingKb, setCreatingKb] = useState(false);
  const search = useThreadSearch(filter);
  const searching = filter.trim() !== "";

  // 本文まで探すのはサーバー（useThreadSearch）。これは結果が来るまでの題名だけの絞り込み。
  const filtered = threads.filter((t) => !searching || t.title.toLowerCase().includes(filter.trim().toLowerCase()));

  // 一覧が届くまで（prerender を含む）は今の時刻を読まない
  const groups = filtered.length ? groupThreads(filtered, new Date()) : [];

  const beginRename = (t: ThreadSummary) => {
    setMenuId(null);
    setRenameId(t.id);
    setRenameValue(t.title);
  };
  const commitRename = async () => {
    const id = renameId;
    const next = renameValue.trim();
    setRenameId(null);
    setRenameValue("");
    if (!id || !next) return;
    const original = threads.find((x) => x.id === id);
    if (!original || next === original.title) return;
    await onRenameThread(id, next);
  };
  const labels = {
    menuLabel: t.sidebar.threadMenuLabel,
    star: t.sidebar.star, unstar: t.sidebar.unstar,
    rename: t.sidebar.rename, delete: t.sidebar.delete,
    addToProject: t.sidebar.addToProject,
  };
  const cancelRename = () => {
    setRenameId(null);
    setRenameValue("");
  };

  return (
    <aside className={asideClass} data-collapsed={collapsed ? "" : undefined} data-drawer={drawerOpen ? "open" : "closed"}>
      {collapsed && (
        <SidebarRail
          onExpand={onToggle}
          onNew={onNewChat}
          expandLabel={t.sidebar.openSidebar}
          newLabel={t.sidebar.newThread}
        >
          {onOpenLibrary && <SidebarRailButton icon="database" label={t.sidebar.kbHeading} active={activeKbId !== undefined} onClick={() => onOpenLibrary(null)} />}
          {onOpenTrash && <SidebarRailButton icon="trash" label={t.sidebar.trash} active={trashActive} onClick={onOpenTrash} />}
        </SidebarRail>
      )}
      {/* 畳んでも描いたままにする（一覧のスクロール位置と検索語を保つ）。inert で操作と読み上げから外す */}
      <div
        inert={collapsed}
        className={cn(
          "flex h-full flex-col transition-opacity duration-(--duration-mid) motion-reduce:transition-none! tablet:w-[260px]",
          collapsed && "tablet:opacity-0 tablet:duration-(--duration-fast)",
        )}
      >
      {/* Head */}
      <SidebarHeader
        onToggle={onToggle}
        closeLabel={t.sidebar.closeSidebar}
      />

      {/* New thread */}
      <SidebarNewButton label={t.sidebar.newThread} shortcut={SHORTCUT_LABEL.newThread} onClick={onNewChat} />

      {/* Search */}
      <div className="relative mx-3 mb-3">
        <span className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-2">
          <Icon name="search" size={12} />
        </span>
        <input
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Escape") setFilter(""); }}
          type="search"
          aria-label={t.sidebar.searchPlaceholder}
          placeholder={t.sidebar.searchPlaceholder}
          className="h-[30px] w-full rounded-control border-0 bg-transparent pl-[30px] pr-10 text-footnote text-fg outline-none placeholder:text-muted-2 focus:bg-surface focus:shadow-[0_0_0_1px_var(--divider-strong)]"
        />
        {props.onOpenPalette && !filter && (
          <button
            type="button"
            onClick={props.onOpenPalette}
            aria-label={t.sidebar.openPalette}
            title={t.sidebar.openPalette}
            className="absolute right-1.5 top-1/2 -translate-y-1/2 border-0 bg-transparent p-0 text-mini opacity-70 transition-opacity hover:opacity-100 [@media(hover:none)]:hidden"
          >
            <kbd>{SHORTCUT_LABEL.palette}</kbd>
          </button>
        )}
      </div>

      {/* List */}
      <div className="min-h-0 flex-1 overflow-y-auto px-1.5 pb-2">
        {/* ナレッジベース: チャット履歴より上に置く一級ナビゲーション。
            開いている KB はスレッドと同じアクティブハイライトで示す。 */}
        {/* 検索中は結果を上に出すため、ナレッジベースの欄を隠す */}
        {onOpenLibrary && !searching && (
        <>
        <div className="mb-2" data-tour="kb-section">
          <div className="flex items-center justify-between px-2 pb-1 pt-2">
            <span className="eyebrow">{t.sidebar.kbHeading}</span>
            {canCreateKb && (
              <IconButton size="icon-sm"
                onClick={() => setCreatingKb(true)}
                label={t.sidebar.kbCreate}
                icon="plus"
                iconSize={11}
              />
            )}
          </div>
          {hasSharedKbs ? (
            <>
              <KbRow
                icon="database"
                glyph="全"
                label={t.sidebar.kbAllDocuments}
                count={dataSourceCount}
                active={activeKbId === null}
                onClick={() => onOpenLibrary(null)}
              />
              {kbs.map((kb) => (
                <KbRow
                  key={kb.id}
                  icon={kb.kind === "personal" ? "user" : kb.kind === "org" ? "building" : "group"}
                  glyph={kb.kind === "personal" ? undefined : kbGlyph(kb.name)}
                  label={kb.kind === "personal" ? t.sidebar.kbPersonal : kb.name}
                  count={kb.documentCount}
                  readOnly={!kb.canWrite}
                  restricted={kb.kind === "org" && !kb.sharedWithEveryone}
                  archived={kb.status === "archived"}
                  active={activeKbId === kb.id}
                  onClick={() => onOpenLibrary(kb.id)}
                />
              ))}
            </>
          ) : (
            // 個人 KB のみなら内訳は冗長なので 1 行に集約。
            <KbRow
              icon="database"
              label={t.sidebar.kbPersonal}
              count={dataSourceCount}
              active={activeKbId !== undefined}
              onClick={() => onOpenLibrary(null)}
            />
          )}

          {/* ごみ箱: 論理削除済み文書の一覧・復元・完全消去。 */}
          {onOpenTrash && <button
            onClick={onOpenTrash}
            aria-current={trashActive ? "page" : undefined}
            className={cn(
              "my-px flex w-full items-center gap-2 rounded-control px-2 py-1.5 text-left text-footnote transition-colors",
              trashActive ? "bg-surface text-fg shadow-e1" : "bg-transparent text-muted hover:bg-divider hover:text-fg",
            )}
          >
            <span className={cn("grid w-4 place-items-center", trashActive ? "text-accent" : "text-muted")}>
              <Icon name="trash" size={12} />
            </span>
            <span className="min-w-0 flex-1 truncate">{t.sidebar.trash}</span>
          </button>}
        </div>

        <div className="mx-2 my-3 h-px bg-divider" />
        </>
        )}

        {searching && (
          <SidebarSearchResults
            query={filter}
            state={search}
            localMatches={filtered}
            activeThreadId={activeThreadId}
            onSelect={onSelectThread}
          />
        )}

        {!searching && groups.map((g) => (
          <div key={g.label} className="mb-2">
            <div className="px-2 pb-1 pt-2 eyebrow">
              {g.label}
            </div>
            {/* map の要素名はここだけ th とする（外側 useT() の t.sidebar.* を同スコープで
                参照するため、ThreadSummary の慣例名 t と衝突させない）。 */}
            {/* 増えた行・消えた行は高さごと出入りさせ、下の行は飛ばずに詰まる（最初の表示では動かさない） */}
            <AnimatePresence initial={false}>
            {g.items.map((th) => (
              <m.div key={th.id} initial={ROW_IN} animate={ROW_SHOWN} exit={ROW_OUT}>
              <ThreadRow
                thread={th}
                active={th.id === activeThreadId}
                renaming={renameId === th.id}
                renameValue={renameValue}
                menuOpen={menuId === th.id}
                labels={labels}
                onRenameChange={setRenameValue}
                onRenameCommit={commitRename}
                onRenameCancel={cancelRename}
                onSelect={() => onSelectThread(th.id)}
                onMenuOpenChange={(o) => setMenuId(o ? th.id : null)}
                menu={
                  menuId === th.id && (
                    <ThreadMenuItems
                      thread={th}
                      labels={labels}
                      onStar={() => onToggleStar(th.id, !th.pinned)}
                      onRename={() => beginRename(th)}
                      onAddProject={onAddToProject ? () => onAddToProject(th.id) : undefined}
                      onDelete={() => onDeleteThread(th.id)}
                    />
                  )
                }
                trailing={
                  th.running ? (
                    <Spinner label={t.sidebar.threadRunning} className="block" />
                  ) : th.unread ? (
                    // 見ていない間に終わった回答（開くと消える。specs/025 R60）
                    <span role="img" aria-label={t.sidebar.threadUnread} className="block h-1.5 w-1.5 animate-scale-in rounded-full bg-fg motion-reduce:animate-none" />
                  ) : undefined
                }
              />
              </m.div>
            ))}
            </AnimatePresence>
          </div>
        ))}
      </div>

      <SidebarUserFooter
        user={props.user}
        dark={props.dark}
        onToggleTheme={props.onToggleTheme}
        onSignOut={props.onSignOut}
        onOpenSettings={props.onOpenSettings}
        onOpenAdmin={props.onOpenAdmin}
        onOpenWorkCalendar={props.onOpenWorkCalendar}
        onOpenHelp={props.onOpenHelp}
      />
      </div>

      <AnimatePresence>
      {creatingKb && (
        <CreateKbDialog
          isAdmin={isAdmin}
          departments={managed}
          onClose={() => setCreatingKb(false)}
          onCreated={(id) => {
            setCreatingKb(false);
            void refreshKbs().then(() => onOpenLibrary?.(id));
          }}
        />
      )}
      </AnimatePresence>

    </aside>
  );
}

// スレッドの行の出入り。入りは丁寧に、出は速く。動く間だけはみ出しを切る
const ROW_IN = { opacity: 0, height: 0, overflow: "hidden" } as const;
const ROW_SHOWN = { opacity: 1, height: "auto", transition: { duration: DURATION.mid, ease: EASE.out }, transitionEnd: { overflow: "visible" } } as const;
const ROW_OUT = { opacity: 0, height: 0, overflow: "hidden", transition: { duration: DURATION.exit, ease: EASE.in } } as const;

function KbRow({ icon, glyph, label, count, readOnly, restricted, archived, active, onClick }: {
  icon: IconName;
  /** 字標（共有 KB を名前の 1 字で見分ける。specs/025 R44）。無ければ icon を出す */
  glyph?: string;
  label: string; count?: number; readOnly?: boolean; restricted?: boolean; archived?: boolean; active?: boolean; onClick: () => void;
}) {
  const { t } = useT();
  return (
    <button
      onClick={onClick}
      aria-current={active ? "page" : undefined}
      className={cn(
        "my-px flex w-full items-center gap-2 rounded-control px-2 py-1.5 text-left text-footnote transition-colors",
        // 選択強調は背景のみ（ThreadRow と同じ規約。font-weight は CJK 合成太字を避けるため使わない）。
        active ? "bg-surface text-fg shadow-e1" : "bg-transparent text-fg-2 hover:bg-divider",
      )}
    >
      {glyph ? (
        <span
          aria-hidden
          className={cn(
            "grid h-[18px] w-[18px] shrink-0 place-items-center rounded-[5px] text-mini font-bold leading-none transition-colors",
            active ? "bg-fg text-bg" : "bg-divider-strong text-fg-2",
          )}
        >
          {glyph}
        </span>
      ) : (
        <span className={cn("grid w-[18px] place-items-center", active ? "text-accent" : "text-muted")}>
          <Icon name={icon} size={13} />
        </span>
      )}
      <span className="min-w-0 flex-1 truncate" title={label}>{label}</span>
      {/* 鍵 = 限られた人だけが使える（全員には共有していない）。閲覧のみは文字だけ（specs/024 R14） */}
      {restricted && (
        <span className="shrink-0 text-muted-2" title={t.sidebar.kbRestricted} aria-label={t.sidebar.kbRestricted}>
          <Icon name="lock" size={10} />
        </span>
      )}
      {readOnly && (
        <Badge>{t.sidebar.kbReadOnlyBadge}</Badge>
      )}
      {/* アーカイブ済み（archived）の表示は検索範囲のドロップダウンとそろえる（同じ KB が画面ごとに違って見えるのを防ぐ）。 */}
      {archived && (
        <Badge tone="outline">{t.sidebar.kbArchivedBadge}</Badge>
      )}
      {count != null && <LiveNumber value={count} className="shrink-0 nums text-mini text-muted" />}
    </button>
  );
}
