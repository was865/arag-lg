"use client";

/**
 * 共有のナレッジベースの管理（specs/024 R10）。
 * admin は中身を読めなくても共有リストは管理できる（Q1 案 A）。自分を足す操作は監査ログに残る。
 */
import { AnimatePresence } from "motion/react";
import { ListSkeleton } from "@/components/ui/skeleton";
import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Empty, listCellsClass, listHeadClass, listRowClass, Toolbar } from "@/components/ui/data-list";
import { CreateKbDialog } from "@/components/access/create-kb-dialog";
import { KbShareDialog } from "@/components/access/kb-share-dialog";
import { Icon } from "@/components/icons";
import { useToast } from "@/components/feedback/toast-provider";
import { refreshKbs } from "@/hooks/use-kbs";
import { useDepartments } from "@/hooks/use-departments";
import { accessApi, type KbOut } from "@/lib/access/api";
import { ROLE_LABEL } from "@/lib/access/shares";
import { ApiError } from "@/lib/chat/api";
import { formatDate } from "@/lib/library/view";
import { cn } from "@/lib/utils";
import { SearchField } from "@/components/ui/input";

const COLS = "grid-cols-[minmax(0,1fr)_170px_70px_80px_76px]";

export function KbsView() {
  const push = useToast();
  const { departments } = useDepartments();
  const [kbs, setKbs] = useState<KbOut[] | null>(null);
  const [query, setQuery] = useState("");
  const [sharing, setSharing] = useState<KbOut | null>(null);
  const [creating, setCreating] = useState(false);
  const [tick, setTick] = useState(0);
  const reload = useCallback(() => setTick((t) => t + 1), []);

  useEffect(() => {
    let alive = true;
    accessApi.manageableKbs().then(
      (ks) => alive && setKbs(ks.filter((k) => k.kind === "org")),
      (e: unknown) => {
        if (!alive) return;
        push(e instanceof ApiError ? e.message : "一覧を取得できませんでした", "error");
        setKbs((k) => k ?? []);
      },
    );
    return () => {
      alive = false;
    };
  }, [tick, push]);

  const q = query.trim().toLowerCase();
  const shown = (kbs ?? []).filter((k) => !q || k.name.toLowerCase().includes(q));

  return (
    <>
      <Toolbar
        count={kbs ? `${kbs.length} 件` : undefined}
        action={
          <Button variant="primary" onClick={() => setCreating(true)}>
            <Icon name="plus" size={13} />
            作成
          </Button>
        }
      >
        <SearchField
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onClear={() => setQuery("")}
          placeholder="名前で探す"
          className="w-[300px] max-md:w-full"
        />
      </Toolbar>
      <div className={cn(listHeadClass, COLS)}>
        <span>名前</span>
        <span>あなたの役割</span>
        <span className="text-right">文書</span>
        <span className="text-right">作成日</span>
        <span />
      </div>
          {kbs === null ? (
            <ListSkeleton />
          ) : shown.length === 0 ? (
            <Empty>{kbs.length === 0 ? "共有のナレッジベースはまだありません。「作成」から始めます。" : "条件に合うナレッジベースはありません。"}</Empty>
          ) : (
            shown.map((k) => (
              <div
                key={k.id}
                className={cn(
                  listRowClass,
                  listCellsClass,
                  COLS,
                  "max-md:grid-cols-[minmax(0,1fr)_auto]",
                )}
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  <span className="grid h-8 w-8 shrink-0 place-items-center rounded-control bg-divider text-muted">
                    <Icon name={k.shared_with_everyone ? "building" : "lock"} size={14} />
                  </span>
                  <div className="min-w-0">
                    <div className="truncate text-body font-medium text-fg">
                      {k.name}
                      {k.status === "archived" && <span className="ml-1.5 text-caption font-normal text-muted">アーカイブ</span>}
                    </div>
                    <div className="truncate text-caption text-muted">
                      {k.shared_with_everyone ? "社内の全員が閲覧" : "限られた部門・人だけ"}
                      <span className="ml-2 hidden max-md:inline">{k.role ? ROLE_LABEL[k.role] : "共有リスト外"}</span>
                    </div>
                  </div>
                </div>
                <span className={cn("text-footnote max-md:hidden", k.role ? "text-fg-2" : "text-muted")}>
                  {k.role ? ROLE_LABEL[k.role] : "—（内容は閲覧不可）"}
                </span>
                <span className="nums text-right text-footnote text-muted max-md:hidden">{k.role ? k.document_count.toLocaleString("en-US") : "—"}</span>
                <span className="nums text-right text-footnote text-muted max-md:hidden">{formatDate(k.created_at)}</span>
                <Button variant="secondary" size="sm"
                  onClick={() => setSharing(k)}
                  className="justify-self-end"
                >
                  <Icon name="group" size={12} />
                  共有
                </Button>
              </div>
            ))
          )}
      <AnimatePresence>
      {sharing && (
        <KbShareDialog
          kbId={sharing.id}
          kbName={sharing.name}
          onClose={() => setSharing(null)}
          onSaved={() => {
            reload();
            void refreshKbs();
          }}
        />
      )}
      </AnimatePresence>
      <AnimatePresence>
      {creating && (
        <CreateKbDialog
          isAdmin
          departments={departments}
          onClose={() => setCreating(false)}
          onCreated={() => {
            setCreating(false);
            reload();
            void refreshKbs();
          }}
        />
      )}
      </AnimatePresence>
    </>
  );
}
