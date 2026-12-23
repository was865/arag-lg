"use client";

// SidebarUserFooter: サイドバー下部の利用者の欄と、押すと開く利用者メニュー。
// 表示だけを受け持つ: 頭文字・名前・組織と、メニュー（メール / 管理コンソール / 設定 / テーマ / 稼働日カレンダー / ヘルプ / ログアウト）。
// テーマ以外のコールバックは任意で、渡されなかった項目はメニューに出さない。

import { Icon } from "@/components/icons";
import { Menu, MenuContent, MenuItem, MenuLabel, MenuSeparator, MenuTrigger } from "@/components/ui/menu";
import { useT } from "@/i18n/context";
import { cn } from "@/lib/utils";
import { railFade } from "./sidebar-rail";
import { ThemeIcon } from "./theme-toggle";
import { revealScheme } from "@/lib/scheme-reveal";
import { SHORTCUT_LABEL } from "@/lib/shortcuts";
import type { AppUser } from "@/lib/types";

export interface SidebarUserFooterProps {
  /** ログイン中の利用者（頭文字 / 名前 / 組織 / メール）。 */
  user: AppUser;
  /** ダークテーマか（テーマの項目のアイコンと文言に使う）。 */
  dark: boolean;
  /** テーマを切り替える。 */
  onToggleTheme: () => void;
  /** ログアウトする。未指定なら項目を出さない。 */
  onSignOut?: () => void;
  /** 設定を開く。未指定なら項目を出さない。 */
  onOpenSettings?: () => void;
  /** 管理コンソールを開く。org admin のときだけ渡される。 */
  onOpenAdmin?: () => void;
  /** 稼働日カレンダー（閲覧のみ）を開く。未指定なら項目を出さない。 */
  onOpenWorkCalendar?: () => void;
  /** ヘルプを開く。未指定なら項目を出さない。 */
  onOpenHelp?: () => void;
  /** 畳んだサイドバー用。アバターだけの丸いボタンにし、メニューは右へ開く（specs/052 R11） */
  compact?: boolean;
  /** compact のとき、見せているか */
  shown?: boolean;
}

/** サイドバー下部の利用者の欄: 頭文字 + 名前 + 組織。押すと利用者メニュー（共通の Menu）を開く。 */
export function SidebarUserFooter({
  user,
  dark,
  onToggleTheme,
  onSignOut,
  onOpenSettings,
  onOpenAdmin,
  onOpenWorkCalendar,
  onOpenHelp,
  compact = false,
  shown = true,
}: SidebarUserFooterProps) {
  const { t } = useT();

  return (
    <div
      inert={!shown}
      className={
        compact
          ? cn("absolute bottom-2 left-2 z-[1] rounded-full glass-still", railFade(shown))
          : "border-t-[0.5px] border-divider p-2"
      }
    >
      <Menu>
        <MenuTrigger asChild>
          {compact ? (
            <button
              type="button"
              aria-label={user.name}
              title={user.name}
              className="grid h-[47px] w-[47px] place-items-center rounded-full bg-transparent outline-none hover:bg-divider focus-visible:ring-2 focus-visible:ring-accent/50 data-[state=open]:bg-divider"
            >
              <Avatar initials={user.initials} />
            </button>
          ) : (
            <button
              data-tour="user-menu"
              className="flex w-full items-center gap-2.5 rounded-control bg-transparent px-2 py-1.5 outline-none hover:bg-divider focus-visible:ring-2 focus-visible:ring-accent/50 data-[state=open]:bg-divider"
            >
              <Avatar initials={user.initials} />
              <div className="min-w-0 flex-1 text-left">
                <div className="truncate text-footnote font-semibold text-fg">{user.name}</div>
                <div className="truncate text-mini text-muted">{user.org}</div>
              </div>
              <svg viewBox="0 0 16 16" width="12" height="12" className="text-muted-2" aria-hidden>
                <path d="M3 6l3 3 3-3M3 10l3 3 3-3" transform="translate(2 -2)" stroke="currentColor" strokeWidth="1.4" fill="none" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </button>
          )}
        </MenuTrigger>
        {/* 上に開き、幅はトリガーに合わせる（220〜280px）。畳んだときは右へ開く */}
        <MenuContent
          side={compact ? "right" : "top"}
          align={compact ? "end" : "start"}
          className="w-[clamp(220px,calc(var(--radix-dropdown-menu-trigger-width)+16px),280px)] p-1.5"
        >
          <MenuLabel className="px-3 font-mono tracking-[-0.005em]" title={user.email}>
            {user.email}
          </MenuLabel>
          {/* 管理コンソールへの導線（org admin / 部門管理者のみ）。チャットから離れる
              「目的地」なので、通常の操作項目より一段格上げしてカード状に見せる。 */}
          {onOpenAdmin && (
            <>
              <MenuItem
                onSelect={onOpenAdmin}
                className="mb-1 gap-2.5 rounded-control border-[0.5px] border-divider bg-surface-2 px-2 py-2 data-[highlighted]:border-divider-strong data-[highlighted]:bg-divider"
              >
                <span className="flex items-center gap-2.5">
                  <span className="grid h-7 w-7 shrink-0 place-items-center rounded-control bg-fg text-bg">
                    <Icon name="building" size={14} />
                  </span>
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="truncate text-footnote font-semibold leading-tight text-fg">{t.sidebar.adminConsole}</span>
                    <span className="truncate text-mini leading-tight text-muted">{t.sidebar.adminConsoleHint}</span>
                  </span>
                  <Icon
                    name="chevronRight"
                    size={14}
                    className="shrink-0 text-muted-2 transition-transform group-data-[highlighted]/mi:translate-x-0.5"
                  />
                </span>
              </MenuItem>
              <MenuSeparator className="mx-0" />
            </>
          )}
          {onOpenSettings && (
            <MenuItem icon="cog" shortcut={SHORTCUT_LABEL.settings} onSelect={onOpenSettings}>
              {t.sidebar.settings}
            </MenuItem>
          )}
          {/* テーマ切り替えはメニューを開いたまま結果を見せる */}
          <MenuItem
            icon={<ThemeIcon dark={dark} />}
            onSelect={(e) => {
              e.preventDefault();
              revealScheme(e.currentTarget as Element, onToggleTheme);
            }}
          >
            {dark ? t.sidebar.lightMode : t.sidebar.darkMode}
          </MenuItem>
          {onOpenWorkCalendar && (
            <MenuItem icon="calendar" onSelect={onOpenWorkCalendar}>
              {t.sidebar.workCalendar}
            </MenuItem>
          )}
          {onOpenHelp && (
            <MenuItem
              icon={
                <svg viewBox="0 0 16 16" width="14" height="14" fill="none" aria-hidden>
                  <circle cx="8" cy="8" r="6" stroke="currentColor" strokeWidth="1.4" />
                  <path d="M6 6.5a2 2 0 014 0c0 .8-.5 1.2-1 1.5s-1 .5-1 1.2M8 11.4v.1" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
                </svg>
              }
              shortcut="?"
              onSelect={onOpenHelp}
            >
              {t.sidebar.showHelp}
            </MenuItem>
          )}
          {onSignOut && (
            <>
              <MenuSeparator />
              <MenuItem icon="signout" onSelect={onSignOut}>
                {t.sidebar.signOut}
              </MenuItem>
            </>
          )}
        </MenuContent>
      </Menu>
    </div>
  );
}

function Avatar({ initials }: { initials: string }) {
  return (
    <span className="grid h-[30px] w-[30px] shrink-0 place-items-center rounded-full bg-fg text-caption font-semibold tracking-[0.02em] text-bg">
      {initials}
    </span>
  );
}
