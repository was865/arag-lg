"use client";

/** 監査ログ（specs/011-audit-log R5）。 */
import { ListSkeleton } from "@/components/ui/skeleton";
import createClient from "openapi-fetch";
import { Button } from "@/components/ui/button";
import { useEffect, useState } from "react";
import { Empty, ErrorText, listHeadClass, listRowClass, Toolbar } from "@/components/ui/data-list";
import type { components, paths } from "@/lib/api/schema";
import { ACTION_GROUPS, actionLabel, describeTarget, groupByDay, purgeLines, resultLabel, toRangeQuery } from "@/lib/admin/audit";
import { cn } from "@/lib/utils";
import { Input, SearchField, Select } from "@/components/ui/input";

type Row = components["schemas"]["AuditOut"];
const client = createClient<paths>({ baseUrl: "/api" });

interface Filters {
  action: string;
  actor: string;
  from: string;
  to: string;
}

async function fetchPage(f: Filters, cursor: string | null) {
  const range = toRangeQuery(f.from, f.to);
  const { data, error } = await client.GET("/v1/admin/audit", {
    params: {
      query: {
        action: f.action || undefined,
        actor: f.actor || undefined,
        from: range.from,
        to: range.to,
        cursor: cursor ?? undefined,
        limit: 50,
      },
    },
  });
  if (!data) {
    const msg = (error as { error?: { message?: string } } | undefined)?.error?.message;
    throw new Error(msg ?? "監査ログを取得できませんでした");
  }
  return data;
}

const fmt = new Intl.DateTimeFormat("ja-JP", {
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
});

const COLS = "grid-cols-[72px_190px_190px_minmax(0,1fr)_44px]";

export function AuditView() {
  const [filters, setFilters] = useState<Filters>({ action: "", actor: "", from: "", to: "" });
  const [actorInput, setActorInput] = useState("");
  const [rows, setRows] = useState<Row[] | null>(null);
  const [cursor, setCursor] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [open, setOpen] = useState<string | null>(null);

  useEffect(() => {
    const t = window.setTimeout(() => setFilters((f) => ({ ...f, actor: actorInput.trim() })), 300);
    return () => window.clearTimeout(t);
  }, [actorInput]);

  useEffect(() => {
    let alive = true;
    fetchPage(filters, null).then(
      (p) => {
        if (!alive) return;
        setRows(p.items);
        setCursor(p.next_cursor);
        setError(null);
      },
      (e: unknown) => {
        if (!alive) return;
        setRows([]);
        setError(e instanceof Error ? e.message : "監査ログを取得できませんでした");
      },
    );
    return () => {
      alive = false;
    };
  }, [filters]);

  const more = async () => {
    if (!cursor) return;
    setLoadingMore(true);
    try {
      const p = await fetchPage(filters, cursor);
      setRows((r) => [...(r ?? []), ...p.items]);
      setCursor(p.next_cursor);
    } catch (e) {
      setError(e instanceof Error ? e.message : "続きを読み込めませんでした");
    } finally {
      setLoadingMore(false);
    }
  };

  return (
    <>
      <Toolbar>
          <Select size="md"
            aria-label="操作の種類"
            value={filters.action}
            onChange={(e) => setFilters((f) => ({ ...f, action: e.target.value }))}
          >
            {ACTION_GROUPS.map((g) => (
              <option key={g.value} value={g.value}>
                {g.label}
              </option>
            ))}
          </Select>
          <SearchField
            value={actorInput}
            onChange={(e) => setActorInput(e.target.value)}
            onClear={() => setActorInput("")}
            placeholder="操作した人（メール・ID）"
            className="w-[260px] max-md:w-full"
          />
          <Input
            size="md"
            type="date"
            aria-label="開始日"
            value={filters.from}
            onChange={(e) => setFilters((f) => ({ ...f, from: e.target.value }))}
            className="w-auto"
          />
          <span className="text-footnote text-muted">〜</span>
          <Input
            size="md"
            type="date"
            aria-label="終了日"
            value={filters.to}
            onChange={(e) => setFilters((f) => ({ ...f, to: e.target.value }))}
            className="w-auto"
          />
      </Toolbar>
      <div className={cn(listHeadClass, COLS)}>
        <span>時刻</span>
        <span>操作</span>
        <span>操作した人</span>
        <span>対象</span>
        <span>結果</span>
      </div>
          {error && <ErrorText>{error}</ErrorText>}
          {rows === null ? (
            <ListSkeleton />
          ) : rows.length === 0 && !error ? (
            <Empty>条件に合う記録はありません。</Empty>
          ) : (
            groupByDay(rows).map((g) => (
              <section key={g.label} aria-label={g.label}>
                <h2 className="nums sticky top-0 z-10 m-0 border-b-[0.5px] border-divider bg-bg px-2 pb-2 pt-5 text-footnote font-semibold text-fg">{g.label}</h2>
                {g.rows.map((r) => (
                  <div key={r.id} className={listRowClass}>
                    <button
                      onClick={() => setOpen((x) => (x === r.id ? null : r.id))}
                      aria-expanded={open === r.id}
                      className={cn(
                        COLS,
                        "grid w-full items-center gap-4 border-0 bg-transparent px-0 py-2.5 text-left text-footnote max-md:grid-cols-[minmax(0,1fr)_auto] max-md:gap-x-3 max-md:gap-y-0.5",
                      )}
                    >
                      <span className="nums text-muted max-md:order-2">{fmt.format(new Date(r.ts))}</span>
                      <span className="truncate font-medium text-fg max-md:order-1">
                        {actionLabel(r.action)}
                        {r.result !== "ok" && <span className="ml-2 font-normal text-danger md:hidden">{resultLabel(r.result)}</span>}
                      </span>
                      <span className="truncate text-fg-2 max-md:order-3 max-md:col-span-2 max-md:text-caption">
                        {r.actor_email ?? r.actor_id ?? "システム"}
                      </span>
                      <span className="truncate text-muted max-md:order-4 max-md:col-span-2 max-md:text-caption">{describeTarget(r)}</span>
                      <span className={cn("max-md:hidden", r.result === "ok" ? "text-muted" : "font-medium text-danger")}>
                        {resultLabel(r.result)}
                      </span>
                    </button>
                    {open === r.id && (
                      <dl className="m-0 grid grid-cols-[110px_minmax(0,1fr)] gap-x-3 gap-y-1 pb-4 pl-[88px] pt-1 text-caption max-md:pl-0">
                        {r.action === "gc.purge" && r.detail && (
                          <div className="contents">
                            <dt className="text-muted">消したもの</dt>
                            <dd className="m-0 break-words text-fg-2">
                              {purgeLines(r.detail).map((line, i) => (
                                <p key={i} className="m-0">
                                  {line}
                                </p>
                              ))}
                            </dd>
                          </div>
                        )}
                        {(
                          [
                            ["操作", r.action],
                            ["操作した人の ID", r.actor_id],
                            ["対象", [r.resource_type, r.resource_id].filter(Boolean).join(" ")],
                            ["IP", r.ip],
                            ["詳細", r.detail ? JSON.stringify(r.detail) : null],
                          ] as const
                        ).map(([k, v]) => (
                          <div key={k} className="contents">
                            <dt className="text-muted">{k}</dt>
                            <dd className="m-0 break-all font-mono text-fg-2">{v || "—"}</dd>
                          </div>
                        ))}
                      </dl>
                    )}
                  </div>
                ))}
              </section>
            ))
          )}
          {cursor && (
            <div className="flex justify-center pt-5">
              <Button variant="secondary" size="sm"
                onClick={() => void more()}
                disabled={loadingMore}
              >
                {loadingMore ? "読み込み中…" : "さらに読み込む"}
              </Button>
            </div>
          )}
    </>
  );
}
