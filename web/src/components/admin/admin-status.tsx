"use client";

/**
 * 管理コンソールの状態（specs/051 R6〜R9）。左の欄の件数と概要が同じ値を見る。
 * 開いたとき・ページを移ったとき・reload() で読み直す。取れなかったものは null にして「問題なし」と区別する。
 */
import { usePathname } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { mcpClient as client } from "@/hooks/use-mcp-admin";
import type { AdminStatus } from "@/lib/admin/overview";
import { chatApi, type SystemStatus } from "@/lib/chat/api";

type Status = Omit<AdminStatus, "systems"> & { systems: SystemStatus[] | null | undefined };

interface AdminStatusValue {
  status: Status;
  reload: () => void;
  /** 報告の状態を変えた画面が、数え直した件数をすぐ合わせる */
  setOpenFeedback: (n: number) => void;
}

const EMPTY: Status = { openFeedback: undefined, llm: undefined, mcp: undefined, systems: undefined };
const Context = createContext<AdminStatusValue>({ status: EMPTY, reload: () => {}, setOpenFeedback: () => {} });

export const useAdminStatus = () => useContext(Context);

export function AdminStatusProvider({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const [status, setStatus] = useState<Status>(EMPTY);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    let alive = true;
    // 1 つずつ届いたものから反映する（遅い・失敗したものに他を待たせない）
    const put = <K extends keyof Status>(key: K, load: Promise<Status[K]>) =>
      void load
        .catch(() => null)
        .then((v) => {
          if (alive) setStatus((s) => ({ ...s, [key]: v ?? null }));
        });
    put("openFeedback", client.GET("/v1/admin/feedback", { params: { query: { limit: 1 } } }).then(({ data }) => data?.open_count));
    put("llm", client.GET("/v1/admin/llm").then(({ data }) => data));
    put("mcp", client.GET("/v1/admin/mcp-servers").then(({ data }) => data));
    put("systems", chatApi.systemsStatus());
    return () => {
      alive = false;
    };
  }, [pathname, tick]);

  const reload = useCallback(() => setTick((t) => t + 1), []);
  const setOpenFeedback = useCallback((n: number) => setStatus((s) => ({ ...s, openFeedback: n })), []);
  const value = useMemo(() => ({ status, reload, setOpenFeedback }), [status, reload, setOpenFeedback]);
  return <Context value={value}>{children}</Context>;
}
