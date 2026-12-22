/** 管理コンソールの入口とページの表（specs/051 R1〜R3）。左の欄・見出し・タブはこの表だけから描く。 */
import type { IconName } from "@/components/icons";

export type AdminSectionKey = "overview" | "feedback" | "people" | "connections" | "audit";

export interface AdminPage {
  href: string;
  label: string;
  /** 見出しの下の 1〜2 文（このページで何ができるか） */
  hint?: string;
}

export interface AdminSection {
  key: AdminSectionKey;
  label: string;
  icon: IconName;
  /** 2 つ以上あるときだけ見出しの行にタブを出す */
  pages: readonly [AdminPage, ...AdminPage[]];
  /** 高さを画面に合わせ、中の面が別々に送れる（一覧と詳細を並べる画面） */
  fill?: boolean;
}

export const ADMIN_SECTIONS: readonly [AdminSection, ...AdminSection[]] = [
  { key: "overview", label: "概要", icon: "chart", pages: [{ href: "/admin", label: "概要" }] },
  {
    key: "feedback",
    label: "フィードバック",
    icon: "inbox",
    fill: true,
    pages: [{ href: "/admin/feedback", label: "フィードバック", hint: "回答に付いた評価と報告です。質問・回答・実行の過程をたどり、直したら対応済みにします。" }],
  },
  {
    key: "people",
    label: "人と権限",
    icon: "group",
    pages: [
      {
        href: "/admin/members",
        label: "メンバー",
        hint: "招待・役割の変更・停止ができます。管理者の追加と変更は owner だけが行えます。",
      },
      {
        href: "/admin/departments",
        label: "部門",
        hint: "ナレッジベースと社内システムを部門ごとに使えるようにします。部門管理者は、その部門のメンバーを変え、部門向けのナレッジベースを作れます。",
      },
      {
        href: "/admin/kbs",
        label: "ナレッジベース",
        hint: "共有のナレッジベースを、だれが見られるかを決めます。共有リストに入っていないナレッジベースの中身は、管理者にも見えません。自分を加えると監査ログに残ります。",
      },
    ],
  },
  {
    key: "connections",
    label: "モデルとシステム",
    icon: "layers",
    pages: [
      { href: "/admin/models", label: "モデル", hint: "会話で選べるモデルと、その接続です。使える先頭のモデルが既定になり、変更は次の質問から効きます。" },
      {
        href: "/admin/systems",
        label: "社内システム",
        hint: "エージェントが読み取りに使うシステム（MCP）です。見せる行と列は、利用者の身元をもとにシステムの側が決めます。",
      },
      {
        href: "/admin/systems/tools",
        label: "ツール",
        hint: "ツールの説明はモデルにそのまま入るので、1 つずつ審査してから使います。審査した定義は hash で固定し、サーバの側で変わったら審査し直すまで渡しません。",
      },
    ],
  },
  { key: "audit", label: "監査ログ", icon: "shield", pages: [{ href: "/admin/audit", label: "監査ログ", hint: "だれが、いつ、何をしたかの記録です。行を押すと詳細を開きます。" }] },
];

export interface AdminLocation {
  section: AdminSection;
  page: AdminPage;
  /** ページの下の階層（ツールの詳細など）にいる */
  detail: boolean;
}

/** パスから今いる場所を決める。区切り（/）の単位で最も長く一致するページ。 */
export function locateAdmin(pathname: string): AdminLocation {
  const path = pathname.replace(/\/+$/, "");
  let best: AdminLocation = { section: ADMIN_SECTIONS[0], page: ADMIN_SECTIONS[0].pages[0], detail: false };
  for (const section of ADMIN_SECTIONS) {
    for (const page of section.pages) {
      const hit = path === page.href || path.startsWith(`${page.href}/`);
      if (hit && page.href.length > best.page.href.length) best = { section, page, detail: path !== page.href };
    }
  }
  return best;
}
