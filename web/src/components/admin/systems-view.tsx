"use client";

/**
 * 社内システム（MCP サーバ）の登録と使える部門の管理（specs/032 R8〜R11）。
 * ツールの審査と選択は「ツール」の画面（specs/038）。変更は次の質問から効く。
 */
import { AnimatePresence } from "motion/react";
import { ListSkeleton } from "@/components/ui/skeleton";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useAdminStatus } from "@/components/admin/admin-status";
import { Empty, ErrorText, listHeadClass, listCellsClass, listRowClass, Notice, Toolbar } from "@/components/ui/data-list";
import { LiveState } from "@/components/admin/live-state";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/components/feedback/toast-provider";
import { Icon } from "@/components/icons";
import { Button, IconButton } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogFooter } from "@/components/ui/dialog";
import { FileTile } from "@/components/ui/file-tile";
import { Field, Input, Select, Textarea } from "@/components/ui/input";
import { Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger } from "@/components/ui/menu";
import { Segmented } from "@/components/ui/segmented";
import { Switch } from "@/components/ui/switch";
import { useConfirm } from "@/hooks/use-confirm";
import { useDepartments } from "@/hooks/use-departments";
import { apiErrorMessage as errMessage, mcpClient as client, useMcpAdmin } from "@/hooks/use-mcp-admin";
import type { components } from "@/lib/api/schema";
import type { SystemStatus } from "@/lib/chat/api";
import { formatLocalMinute } from "@/lib/datetime";
import { SYSTEM_META } from "@/lib/file-types";
import { cn } from "@/lib/utils";

type Server = components["schemas"]["McpServerOut"];
type ShareRow = components["schemas"]["McpShareRow"];
type Stats = components["schemas"]["McpStatsOut"];
type AuthKind = "none" | "identity" | "bearer";

const COLS = "grid-cols-[minmax(0,1fr)_170px_96px_120px_38px_28px]";

const AUTH_LABEL: Record<AuthKind, string> = {
  identity: "利用者情報（署名付き）",
  bearer: "固定のトークン",
  none: "認証なし",
};

/** 使える範囲の 1 行の表示（全員・部門名）。 */
export function sharesLabel(shares: ShareRow[]): string {
  if (shares.some((s) => s.subject_type === "everyone")) return "全員";
  const names = shares.filter((s) => s.subject_type === "department").map((s) => s.name ?? s.subject_id);
  return names.length ? names.join("・") : "だれも使えない";
}

export function SystemsView() {
  const push = useToast();
  const router = useRouter();
  const { confirm, dialog } = useConfirm();
  const { data, error, reload } = useMcpAdmin();
  // 今の接続の状態は会話の画面と同じ値を使い、左の欄の件数も合わせる（specs/051 R9・R12）
  const { status, reload: reloadStatus } = useAdminStatus();
  const live = new Map((status.systems ?? []).map((s) => [s.name, s]));
  const refresh = () => {
    reload();
    reloadStatus();
  };
  const [editing, setEditing] = useState<Server | "new" | null>(null);
  const [shares, setShares] = useState<Server | null>(null);
  const [stats, setStats] = useState<Server | null>(null);
  const [checking, setChecking] = useState<string | null>(null);

  const check = async (s: Server) => {
    setChecking(s.id);
    const { data: r, error: e } = await client.POST("/v1/admin/mcp-servers/{server_id}/refresh", {
      params: { path: { server_id: s.id } },
    });
    setChecking(null);
    if (e || !r) push(errMessage(e, "確認できませんでした"), "error");
    else if (r.check_error) push(`「${s.label}」に接続できませんでした`, "error");
    else if (r.pending_review > 0)
      push(`「${s.label}」のツールを読み直しました（${r.tools.length} 個・審査待ち ${r.pending_review} 個）`);
    else push(`「${s.label}」のツールを読み直しました（${r.tools.length} 個）`);
    refresh();
  };

  const toggle = async (s: Server) => {
    const { error: e } = await client.PATCH("/v1/admin/mcp-servers/{server_id}", {
      params: { path: { server_id: s.id } },
      body: { enabled: !s.enabled },
    });
    if (e) push(errMessage(e, "変更できませんでした"), "error");
    refresh();
  };

  const remove = async (s: Server) => {
    const ok = await confirm({
      title: `「${s.label}」の登録を削除しますか？`,
      description: "ツールの選択と使える範囲も消えます。これまでの回答の出典は残ります。",
      confirmLabel: "削除する",
      tone: "danger",
    });
    if (!ok) return;
    const { error: e } = await client.DELETE("/v1/admin/mcp-servers/{server_id}", {
      params: { path: { server_id: s.id } },
    });
    if (e) push(errMessage(e, "削除できませんでした"), "error");
    else push(`「${s.label}」を削除しました`);
    refresh();
  };

  return (
    <>
      <Toolbar
        count={data ? `${data.servers.length} 件` : undefined}
        action={
          <Button variant="primary" onClick={() => setEditing("new")}>
            <Icon name="plus" size={13} />
            登録
          </Button>
        }
      />
      {error && <ErrorText>{error}</ErrorText>}
      {!data && !error && <ListSkeleton rows={4} />}
      {data && !data.identity_ready && (
        <Notice title="利用者情報を渡せません">
          署名の鍵 <code className="font-mono">ARAG_MCP_IDENTITY_KEY</code> がサーバに設定されていないため、
          「利用者情報」で認証するシステムは使われません。鍵を <code className="font-mono">.env</code> に書き、
          API と runner を再起動してください。
        </Notice>
      )}
      {data && data.servers.length === 0 && (
        <Empty>
          まだありません。模擬のシステムは <code className="font-mono">make up-mock</code> で起動し、
          <br />
          <code className="font-mono">uv run python -m arag.cli mcp-register --mock</code> で登録できます。
        </Empty>
      )}
      {data && data.servers.length > 0 && (
        <>
          <div className={cn(listHeadClass, COLS)}>
            <span>システム</span>
            <span>接続</span>
            <span>ツール</span>
            <span>使える範囲</span>
            <span>使う</span>
            <span />
          </div>
          <ul className="m-0 list-none p-0">
            {data.servers.map((s) => (
              <li
                key={s.id}
                className={cn(listRowClass, listCellsClass, COLS, "max-lg:grid-cols-[minmax(0,1fr)_150px_38px_28px] max-md:grid-cols-[minmax(0,1fr)_38px_28px] max-md:gap-x-2 max-md:gap-y-1.5")}
              >
                <div className={cn("flex min-w-0 items-start gap-3", !s.enabled && "opacity-55")}>
                  <FileTile icon={SYSTEM_META.iconName} color={SYSTEM_META.color} />
                  <div className="min-w-0">
                    <span className="flex items-baseline gap-2">
                      <span className="truncate text-body font-medium text-fg">{s.label}</span>
                      <span className="shrink-0 font-mono text-caption text-muted">{s.name}</span>
                    </span>
                    {s.description && <p className="m-0 text-footnote text-fg-2">{s.description}</p>}
                    <p className="m-0 truncate font-mono text-caption text-muted" title={`${s.url}（${AUTH_LABEL[s.auth_kind as AuthKind] ?? s.auth_kind}）`}>
                      {s.url}
                    </p>
                  </div>
                </div>
                <div className="flex min-w-0 items-center gap-1 max-md:order-last max-md:col-span-full max-md:pl-11">
                  <div className="min-w-0">
                    <Connection server={s} live={live.get(s.name)} checking={checking === s.id} />
                  </div>
                  <IconButton
                    label="接続を確認"
                    icon="refresh"
                    iconSize={13}
                    size="icon-sm"
                    disabled={checking === s.id}
                    onClick={() => void check(s)}
                  />
                </div>
                <div className="flex flex-col items-start gap-1 max-lg:hidden">
                  <Link href={`/admin/systems/tools?server=${s.name}`} className="nums text-footnote text-fg-2 underline decoration-divider-strong underline-offset-4 hover:text-fg">
                    {s.tools.filter((t) => t.usable).length} / {s.tools.length} 個
                  </Link>
                  {s.pending_review > 0 && (
                    <Link href={`/admin/systems/tools?server=${s.name}&status=pending`} className="no-underline">
                      <Badge tone="danger">審査待ち {s.pending_review}</Badge>
                    </Link>
                  )}
                </div>
                <span className="line-clamp-2 text-footnote text-fg-2 max-lg:hidden">{sharesLabel(s.shares)}</span>
                <Switch label={`${s.label} を使う`} checked={s.enabled} onChange={() => void toggle(s)} />
                <Menu>
                  <MenuTrigger asChild>
                    <IconButton label={`${s.label} の操作`} icon="more" tooltip={false} />
                  </MenuTrigger>
                  <MenuContent align="end">
                    <MenuItem icon="group" onSelect={() => setShares(s)}>
                      使える範囲を変える
                    </MenuItem>
                    <MenuItem icon="chart" onSelect={() => setStats(s)}>
                      呼び出しの記録
                    </MenuItem>
                    <MenuItem icon="sliders" onSelect={() => router.push(`/admin/systems/tools?server=${s.name}`)}>
                      ツールを見る
                    </MenuItem>
                    <MenuItem icon="pencil" onSelect={() => setEditing(s)}>
                      編集
                    </MenuItem>
                    <MenuSeparator />
                    <MenuItem icon="trash" danger onSelect={() => void remove(s)}>
                      登録を削除
                    </MenuItem>
                  </MenuContent>
                </Menu>
              </li>
            ))}
          </ul>
        </>
      )}
      <AnimatePresence>
      {editing && data && (
        <ServerDialog
          initial={editing === "new" ? null : editing}
          encryptionReady={data.encryption_ready}
          onClose={() => setEditing(null)}
          onSaved={(msg) => {
            setEditing(null);
            push(msg);
            refresh();
          }}
        />
      )}
      </AnimatePresence>
      <AnimatePresence>
      {shares && (
        <SharesDialog
          server={shares}
          onClose={() => setShares(null)}
          onSaved={() => {
            setShares(null);
            push(`「${shares.label}」の使える範囲を保存しました`);
            refresh();
          }}
        />
      )}
      </AnimatePresence>
      <AnimatePresence>{stats && <StatsDialog server={stats} onClose={() => setStats(null)} />}</AnimatePresence>
      {dialog}
    </>
  );
}

/** 今の状態があればそれを、無ければ最後に確かめた結果を「いつ確かめたか」として出す（specs/051 R12）。 */
function Connection({ server: s, live, checking }: { server: Server; live?: SystemStatus; checking: boolean }) {
  if (checking) return <span className="text-footnote text-muted">確認しています…</span>;
  if (s.enabled && live) return <LiveState system={live} />;
  if (s.check_error) {
    return (
      <span className="line-clamp-2 break-all text-footnote text-danger" title={s.check_error}>
        {s.check_error}
      </span>
    );
  }
  if (!s.checked_at) return <span className="text-footnote text-muted">まだ確かめていません</span>;
  return (
    <span className="text-caption leading-[1.5] text-muted">
      最後の確認
      <br />
      <span className="nums">{formatLocalMinute(s.checked_at)}</span>
    </span>
  );
}

/** 直近の呼び出しの数字（specs/033 R21）。ARag の記録（ステップ）から集計したもの。 */
function StatsDialog({ server, onClose }: { server: Server; onClose: () => void }) {
  const [hours, setHours] = useState(1);
  const [data, setData] = useState<Stats | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    void client
      .GET("/v1/admin/mcp-servers/{server_id}/stats", { params: { path: { server_id: server.id }, query: { hours } } })
      .then(({ data: d, error: e }) => {
        if (!alive) return;
        if (d) {
          setData(d);
          setError(null);
        } else setError(errMessage(e, "数字を読めませんでした"));
      });
    return () => {
      alive = false;
    };
  }, [server.id, hours]);
  const ms = (v: number | null | undefined) => (v == null ? "—" : `${v.toLocaleString()} ms`);
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title={`「${server.label}」の呼び出し`} size="md" className="max-h-[90dvh]">
        <DialogBody className="flex flex-col gap-3 pb-4">
          <Segmented
            label="期間"
            size="md"
            className="self-start"
            value={String(hours)}
            options={[
              ["1", "直近 1 時間"],
              ["24", "直近 24 時間"],
              ["168", "直近 7 日"],
            ]}
            onChange={(v) => setHours(Number(v))}
          />
          {error && <ErrorText className="py-0">{error}</ErrorText>}
          {!data && !error && <ListSkeleton rows={3} />}
          {data && (
            <>
              <dl className="m-0 grid grid-cols-4 gap-2 max-md:grid-cols-2">
                {[
                  ["呼び出し", `${data.calls} 回`],
                  ["失敗", `${data.failures} 回（${(data.failure_rate * 100).toFixed(1)}%）`],
                  ["所要時間 p50", ms(data.p50_ms)],
                  ["所要時間 p95", ms(data.p95_ms)],
                ].map(([k, v]) => (
                  <div key={k} className="card-sunken px-3 py-2">
                    <dt className="text-caption text-muted">{k}</dt>
                    <dd className="m-0 text-body font-semibold tabular-nums text-fg">{v}</dd>
                  </div>
                ))}
              </dl>
              <p className="m-0 text-caption text-muted">
                ARag の回答の記録（社内システムのステップと「最新にする」）から数えています。失敗には、タイムアウト・接続エラー・権限エラー・上限超過が含まれます。
              </p>
              {data.recent.length === 0 ? (
                <p className="m-0 text-footnote text-muted">この期間の呼び出しはありません。</p>
              ) : (
                <ul className="m-0 list-none p-0">
                  {data.recent.map((c, i) => (
                    <li key={i} className="flex items-baseline gap-2 border-t-[0.5px] border-divider py-1.5 text-caption">
                      <span className="shrink-0 nums text-muted">{formatLocalMinute(String(c.at))}</span>
                      <span className="shrink-0 font-mono text-fg">{String(c.tool)}</span>
                      {c.refresh ? <span className="shrink-0 text-muted">最新にする</span> : null}
                      <span className={cn("shrink-0 tabular-nums", c.ok ? "text-muted" : "text-danger")}>
                        {c.ok ? ms(Number(c.ms)) : "失敗"}
                      </span>
                      <span className="min-w-0 truncate text-fg-2">{String(c.summary ?? "")}</span>
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}
        </DialogBody>
      </DialogContent>
    </Dialog>
  );
}

function Shell({
  title,
  onClose,
  onSubmit,
  children,
}: {
  title: string;
  onClose: () => void;
  onSubmit: () => void;
  children: React.ReactNode;
}) {
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title={title} size="sm" className="max-h-[90dvh]">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            onSubmit();
          }}
          className="flex min-h-0 flex-col"
        >
          <DialogBody className="flex flex-col gap-3 pb-1">{children}</DialogBody>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function Buttons({ busy, label, onClose }: { busy: boolean; label: string; onClose: () => void }) {
  return (
    <DialogFooter className="px-0 pb-4 pt-2">
      <Button onClick={onClose}>キャンセル</Button>
      <Button type="submit" variant="primary" disabled={busy}>
        {busy ? "保存しています…" : label}
      </Button>
    </DialogFooter>
  );
}

function ServerDialog({
  initial,
  encryptionReady,
  onClose,
  onSaved,
}: {
  initial: Server | null;
  encryptionReady: boolean;
  onClose: () => void;
  onSaved: (msg: string) => void;
}) {
  const [name, setName] = useState(initial?.name ?? "");
  const [label, setLabel] = useState(initial?.label ?? "");
  const [description, setDescription] = useState(initial?.description ?? "");
  const [url, setUrl] = useState(initial?.url ?? "");
  const [auth, setAuth] = useState<AuthKind>((initial?.auth_kind as AuthKind) ?? "identity");
  const [token, setToken] = useState("");
  const [timeout, setTimeoutSec] = useState(initial?.timeout_sec != null ? String(initial.timeout_sec) : "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    const t = timeout.trim() ? Number(timeout) : null;
    if (t !== null && (!Number.isFinite(t) || t < 1 || t > 120)) {
      setError("タイムアウトは 1〜120 秒で入力してください");
      return;
    }
    setBusy(true);
    setError(null);
    const tok = token.trim();
    const res = initial
      ? await client.PATCH("/v1/admin/mcp-servers/{server_id}", {
          params: { path: { server_id: initial.id } },
          body: {
            label: label.trim(),
            description: description.trim(),
            url: url.trim(),
            auth_kind: auth,
            timeout_sec: t,
            ...(tok ? { token: tok } : {}),
          },
        })
      : await client.POST("/v1/admin/mcp-servers", {
          body: {
            name: name.trim(),
            label: label.trim(),
            description: description.trim(),
            url: url.trim(),
            auth_kind: auth,
            token: tok || null,
            timeout_sec: t,
            enabled: true,
          },
        });
    setBusy(false);
    if (res.error) setError(errMessage(res.error, "保存できませんでした"));
    else onSaved(initial ? `「${label.trim()}」を保存しました` : `「${label.trim()}」を登録しました。ツールを読み込みました`);
  };

  return (
    <Shell title={initial ? "社内システムを編集" : "社内システムを登録"} onClose={onClose} onSubmit={() => void submit()}>
      <div className="grid grid-cols-2 gap-3 max-md:grid-cols-1">
        <Field label="表示名">
          <Input value={label} required maxLength={100} placeholder="ERP（資材・購買）" onChange={(e) => setLabel(e.target.value)} />
        </Field>
        <Field label="名前" hint="英小文字・数字・_。ツール名の頭に付きます。">
          <Input
            value={name}
            required
            disabled={!!initial}
            spellCheck={false}
            pattern="[a-z][a-z0-9_]{0,31}"
            placeholder="erp"
            onChange={(e) => setName(e.target.value)}
            className="font-mono"
          />
        </Field>
      </div>
      <Field label="説明（任意）" hint="モデルにも渡します。何が分かるシステムかを 1〜2 文で。">
        <Textarea
          value={description}
          rows={2}
          maxLength={1000}
          onChange={(e) => setDescription(e.target.value)}
        />
      </Field>
      <Field label="URL" hint="Streamable HTTP のエンドポイント（例: http://mock-systems:8201/mcp）">
        <Input
          type="url"
          value={url}
          required
          spellCheck={false}
          onChange={(e) => setUrl(e.target.value)}
          className="font-mono"
        />
      </Field>
      <Field label="認証">
        <Select value={auth} onChange={(e) => setAuth(e.target.value as AuthKind)}>
          {(Object.keys(AUTH_LABEL) as AuthKind[]).map((k) => (
            <option key={k} value={k}>
              {AUTH_LABEL[k]}
            </option>
          ))}
        </Select>
      </Field>
      {auth === "bearer" && (
        <Field
          label="トークン"
          hint={
            !encryptionReady
              ? "暗号化の鍵（ARAG_SECRET_KEY）が無いため保存できません。"
              : initial?.has_token
                ? "保存済みです。変えるときだけ入力してください。"
                : "暗号化して保存し、画面には出しません。"
          }
        >
          <Input
            type="password"
            autoComplete="off"
            spellCheck={false}
            value={token}
            disabled={!encryptionReady}
            required={!initial?.has_token}
            onChange={(e) => setToken(e.target.value)}
            className="font-mono"
          />
        </Field>
      )}
      <Field label="タイムアウト（秒・任意）" hint="空ならサーバの既定（ARAG_MCP_TIMEOUT_SEC）。">
        <Input
          inputMode="decimal"
          value={timeout}
          onChange={(e) => setTimeoutSec(e.target.value)}
          className="w-28 font-mono"
        />
      </Field>
      {error && <ErrorText className="py-0">{error}</ErrorText>}
      <Buttons busy={busy} label={initial ? "保存" : "登録"} onClose={onClose} />
    </Shell>
  );
}

function SharesDialog({ server, onClose, onSaved }: { server: Server; onClose: () => void; onSaved: () => void }) {
  const { departments } = useDepartments();
  const [everyone, setEveryone] = useState(server.shares.some((s) => s.subject_type === "everyone"));
  const [depts, setDepts] = useState(
    () => new Set(server.shares.filter((s) => s.subject_type === "department").map((s) => s.subject_id)),
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    setBusy(true);
    setError(null);
    const rows: ShareRow[] = everyone
      ? [{ subject_type: "everyone", subject_id: "" }]
      : [...depts].map((id) => ({ subject_type: "department", subject_id: id }));
    const { error: e } = await client.PUT("/v1/admin/mcp-servers/{server_id}/shares", {
      params: { path: { server_id: server.id } },
      body: { shares: rows },
    });
    setBusy(false);
    if (e) setError(errMessage(e, "保存できませんでした"));
    else onSaved();
  };

  return (
    <Shell title={`使える範囲 — ${server.label}`} onClose={onClose} onSubmit={() => void submit()}>
      <p className="m-0 text-caption leading-[1.6] text-muted">
        ここで選んだ部門の人の質問だけで、このシステムを使います。見せる行・列は、システム側が利用者情報をもとに決めます。
      </p>
      <div className="flex items-center justify-between gap-3">
        <span className="text-body text-fg">全員</span>
        <Switch label="全員が使う" checked={everyone} onChange={setEveryone} />
      </div>
      {!everyone && (
        <ul className="m-0 flex list-none flex-col gap-2 border-t-[0.5px] border-divider p-0 pt-3">
          {departments.length === 0 && <li className="text-footnote text-muted">部門がありません</li>}
          {departments.map((d) => (
            <li key={d.id} className="flex items-center justify-between gap-3">
              <span className="text-body text-fg-2">{d.name}</span>
              <Switch
                label={`${d.name} が使う`}
                checked={depts.has(d.id)}
                onChange={(v) =>
                  setDepts((s) => {
                    const n = new Set(s);
                    if (v) n.add(d.id);
                    else n.delete(d.id);
                    return n;
                  })
                }
              />
            </li>
          ))}
        </ul>
      )}
      {error && <ErrorText className="py-0">{error}</ErrorText>}
      <Buttons busy={busy} label="保存" onClose={onClose} />
    </Shell>
  );
}
