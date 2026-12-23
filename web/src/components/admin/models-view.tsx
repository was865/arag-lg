"use client";

/** LLM の接続（API キー）とモデル目録（specs/013-llm-keys R8）。 */
import { AnimatePresence } from "motion/react";
import { ListSkeleton } from "@/components/ui/skeleton";
import createClient from "openapi-fetch";
import { useEffect, useState } from "react";
import { useAdminStatus } from "@/components/admin/admin-status";
import { ErrorText, listCellsClass, listHeadClass, listRowClass, Notice, Section } from "@/components/ui/data-list";
import { useToast } from "@/components/feedback/toast-provider";
import { Icon } from "@/components/icons";
import { Badge } from "@/components/ui/badge";
import { Button, IconButton } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogFooter } from "@/components/ui/dialog";
import { Field, Input, Select, Textarea } from "@/components/ui/input";
import { Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger } from "@/components/ui/menu";
import { Switch } from "@/components/ui/switch";
import { useConfirm } from "@/hooks/use-confirm";
import type { components, paths } from "@/lib/api/schema";
import {
  MODEL_EXAMPLE,
  moveId,
  parseKwargs,
  PROVIDER_LABEL,
  PROVIDERS,
  providerLabel,
  slugify,
  validateModelForm,
  type Provider,
  importConnection,
} from "@/lib/admin/llm";
import { cn } from "@/lib/utils";

type Overview = components["schemas"]["LlmAdminOut"];
type Cred = components["schemas"]["CredentialOut"];
type Model = components["schemas"]["ModelRow"];
type Check = components["schemas"]["CheckOut"];

const client = createClient<paths>({ baseUrl: "/api" });

function errMessage(e: unknown, fallback: string): string {
  const m = (e as { error?: { message?: string } } | undefined)?.error?.message;
  return m ?? fallback;
}

const MODEL_COLS = "grid-cols-[minmax(0,1fr)_190px_170px_38px_28px]";
const CRED_COLS = "grid-cols-[minmax(0,1fr)_170px_90px_28px]";

export function ModelsView() {
  const push = useToast();
  const { confirm, dialog } = useConfirm();
  const [data, setData] = useState<Overview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [credDialog, setCredDialog] = useState<Cred | "new" | null>(null);
  const [modelDialog, setModelDialog] = useState<{ row: Model | null; importing?: boolean } | null>(null);
  const [checks, setChecks] = useState<Record<string, Check | "running">>({});
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let alive = true;
    client.GET("/v1/admin/llm").then(({ data: d, error: e }) => {
      if (!alive) return;
      if (d) {
        setData(d);
        setError(null);
      } else setError(errMessage(e, "設定を読み込めませんでした"));
    });
    return () => {
      alive = false;
    };
  }, [reload]);
  // 左の欄の件数も合わせる（specs/051 R9）
  const { reload: reloadStatus } = useAdminStatus();
  const refresh = () => {
    setReload((n) => n + 1);
    reloadStatus();
  };

  const removeCred = async (c: Cred) => {
    const ok = await confirm({
      title: `接続「${c.label}」を削除しますか？`,
      description: "保存しているキーも消えます。元に戻せません。",
      confirmLabel: "削除する",
      tone: "danger",
    });
    if (!ok) return;
    const { error: e } = await client.DELETE("/v1/admin/llm/credentials/{cred_id}", {
      params: { path: { cred_id: c.id } },
    });
    if (e) push(errMessage(e, "削除できませんでした"), "error");
    else push(`接続「${c.label}」を削除しました`);
    refresh();
  };

  const removeModel = async (m: Model) => {
    const ok = await confirm({
      title: `モデル「${m.label}」を一覧から削除しますか？`,
      description: "このモデルを選んでいた人は、次の質問から既定のモデルになります。",
      confirmLabel: "削除する",
      tone: "danger",
    });
    if (!ok) return;
    const { error: e } = await client.DELETE("/v1/admin/llm/models/{model_id}", {
      params: { path: { model_id: m.id } },
    });
    if (e) push(errMessage(e, "削除できませんでした"), "error");
    refresh();
  };

  const toggle = async (m: Model) => {
    const { error: e } = await client.PATCH("/v1/admin/llm/models/{model_id}", {
      params: { path: { model_id: m.id } },
      body: { enabled: !m.enabled, clear_credential: false },
    });
    if (e) push(errMessage(e, "変更できませんでした"), "error");
    refresh();
  };

  const move = async (id: string, dir: -1 | 1) => {
    if (!data) return;
    const dbIds = data.models.filter((m) => m.source === "db").map((m) => m.id);
    const next = moveId(dbIds, id, dir);
    if (next === dbIds) return;
    // 先に画面を並べ替える
    setData({
      ...data,
      models: [
        ...next.map((i) => data.models.find((m) => m.source === "db" && m.id === i)!),
        ...data.models.filter((m) => m.source === "env"),
      ],
    });
    const { error: e } = await client.PUT("/v1/admin/llm/models/order", { body: { ids: next } });
    if (e) push(errMessage(e, "並べ替えられませんでした"), "error");
    refresh();
  };

  const check = async (m: Model) => {
    setChecks((c) => ({ ...c, [m.id]: "running" }));
    const { data: r, error: e } = await client.POST("/v1/admin/llm/models/{model_id}/test", {
      params: { path: { model_id: m.id } },
    });
    setChecks((c) => ({
      ...c,
      [m.id]: r ?? { ok: false, latency_ms: 0, error: errMessage(e, "確認できませんでした") },
    }));
  };

  const dbModels = data?.models.filter((m) => m.source === "db") ?? [];
  return (
    <>
      {error && <ErrorText>{error}</ErrorText>}
      {!data && !error && <ListSkeleton rows={4} />}
      {data && (
        <>
          {!data.encryption_ready && (
            <Notice title="API キーを登録できません">
              暗号化の鍵 <code className="font-mono">ARAG_SECRET_KEY</code> がサーバに設定されていません。
              鍵を作って <code className="font-mono">.env</code> に書き、API とワーカーを再起動してください。
              <pre className="m-0 mt-1.5 overflow-x-auto rounded-control bg-surface px-2.5 py-1.5 font-mono text-caption">
                cd api &amp;&amp; uv run python -c &quot;from cryptography.fernet import Fernet;
                print(Fernet.generate_key().decode())&quot;
              </pre>
            </Notice>
          )}

          <Section
            title="会話のモデル"
            hint=".env のモデルを画面で編集するには、メニューの「一覧に登録」を選びます。"
            action={
              <Button variant="primary" onClick={() => setModelDialog({ row: null })}>
                <Icon name="plus" size={13} />
                モデルを追加
              </Button>
            }
          >
            {data.models.length === 0 ? (
              <p className="m-0 text-footnote text-muted">まだありません。モデルを追加すると、会話の入力欄で選べるようになります。</p>
            ) : (
              <>
                <div className={cn(listHeadClass, MODEL_COLS)}>
                  <span>モデル</span>
                  <span>状態</span>
                  <span>接続</span>
                  <span>使う</span>
                  <span />
                </div>
                <ul className="m-0 list-none p-0">
                  {data.models.map((m) => (
                    <ModelRow
                      key={`${m.source}:${m.id}`}
                      model={m}
                      index={dbModels.indexOf(m)}
                      last={dbModels.length - 1}
                      check={checks[m.id]}
                      onCheck={() => void check(m)}
                      onToggle={() => void toggle(m)}
                      onMove={(dir) => void move(m.id, dir)}
                      onEdit={() => setModelDialog({ row: m, importing: m.source === "env" })}
                      onRemove={() => void removeModel(m)}
                    />
                  ))}
                </ul>
              </>
            )}
          </Section>

          <Section
            className="mt-12"
            title="接続（API キー）"
            hint="キーは暗号化して保存し、画面には末尾 4 文字だけを出します。接続を選ばないモデルは、サーバの環境変数のキーを使います。"
            action={
              <Button onClick={() => setCredDialog("new")} disabled={!data.encryption_ready}>
                <Icon name="plus" size={13} />
                接続を追加
              </Button>
            }
          >
            {data.credentials.length === 0 ? (
              <p className="m-0 text-footnote text-muted">登録した接続はまだありません。</p>
            ) : (
              <>
                <div className={cn(listHeadClass, CRED_COLS)}>
                  <span>接続</span>
                  <span>キー</span>
                  <span>モデル</span>
                  <span />
                </div>
                <ul className="m-0 list-none p-0">
                  {data.credentials.map((c) => (
                    <li
                      key={c.id}
                      className={cn(listRowClass, listCellsClass, CRED_COLS, "max-md:grid-cols-[minmax(0,1fr)_28px]")}
                    >
                      <div className="min-w-0">
                        <span className="block truncate text-body font-medium text-fg">{c.label}</span>
                        <span className="block truncate text-caption text-muted">
                          {providerLabel(c.provider)}
                          {c.base_url && <span className="ml-3 font-mono">{c.base_url}</span>}
                        </span>
                      </div>
                      <span className="font-mono text-footnote text-fg-2 max-md:hidden">{c.key_hint ? `••••${c.key_hint}` : "キーなし"}</span>
                      <span className="nums text-footnote text-fg-2 max-md:hidden">{c.models} 件</span>
                      <Menu>
                        <MenuTrigger asChild>
                          <IconButton label={`接続「${c.label}」の操作`} icon="more" tooltip={false} />
                        </MenuTrigger>
                        <MenuContent align="end">
                          <MenuItem icon="pencil" onSelect={() => setCredDialog(c)}>
                            編集
                          </MenuItem>
                          <MenuSeparator />
                          <MenuItem icon="trash" danger onSelect={() => void removeCred(c)}>
                            削除
                          </MenuItem>
                        </MenuContent>
                      </Menu>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </Section>
        </>
      )}

      <AnimatePresence>
      {credDialog && (
        <CredentialDialog
          initial={credDialog === "new" ? null : credDialog}
          onClose={() => setCredDialog(null)}
          onSaved={(msg) => {
            setCredDialog(null);
            push(msg);
            refresh();
          }}
        />
      )}
      </AnimatePresence>
      <AnimatePresence>
      {modelDialog && data && (
        <ModelDialog
          initial={modelDialog.row}
          importing={!!modelDialog.importing}
          credentials={data.credentials}
          onClose={() => setModelDialog(null)}
          onSaved={(msg) => {
            setModelDialog(null);
            push(msg);
            refresh();
          }}
        />
      )}
      </AnimatePresence>
      {dialog}
    </>
  );
}

/** モデルの 1 行。有効・無効と接続の確認だけを行に出し、ほかはメニューに入れる（specs/051 R11）。 */
function ModelRow({
  model: m,
  index,
  last,
  check,
  onCheck,
  onToggle,
  onMove,
  onEdit,
  onRemove,
}: {
  model: Model;
  /** 並べ替えられるモデル（画面で登録したもの）の中の位置。.env のモデルは -1 */
  index: number;
  last: number;
  check: Check | "running" | undefined;
  onCheck: () => void;
  onToggle: () => void;
  onMove: (dir: -1 | 1) => void;
  onEdit: () => void;
  onRemove: () => void;
}) {
  const db = m.source === "db";
  return (
    <li className={cn(listRowClass, listCellsClass, MODEL_COLS, "max-md:grid-cols-[minmax(0,1fr)_38px_28px] max-md:gap-2")}>
      <div className={cn("min-w-0", !m.enabled && "opacity-55")}>
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-body font-medium text-fg">{m.label}</span>
          {m.is_default && <Badge>既定</Badge>}
          {!db && <Badge tone="outline">.env</Badge>}
          {m.tags.map((t) => (
            <Badge key={t} tone="outline">
              {t}
            </Badge>
          ))}
        </div>
        <span className="block truncate font-mono text-caption text-muted" title={`${m.id}  ${m.model}`}>
          {m.model}
        </span>
      </div>
      <div className="flex min-w-0 items-center gap-1 max-md:order-last max-md:col-span-full">
        <div className="min-w-0">
          <ModelState model={m} check={check} />
        </div>
        <IconButton label="接続を確認" icon="refresh" iconSize={13} size="icon-sm" onClick={onCheck} disabled={check === "running"} />
      </div>
      <span className="truncate text-footnote text-fg-2 max-md:hidden">
        {m.credential_label ?? (db ? "環境変数のキー" : "サーバー設定")}
      </span>
      {db ? <Switch label={`${m.label} を使う`} checked={m.enabled} onChange={onToggle} /> : <span />}
      <Menu>
        <MenuTrigger asChild>
          <IconButton label={`${m.label} の操作`} icon="more" tooltip={false} />
        </MenuTrigger>
        <MenuContent align="end">
          {db ? (
            <>
              <MenuItem icon="pencil" onSelect={onEdit}>
                編集
              </MenuItem>
              <MenuItem icon="arrowUp" disabled={index <= 0} onSelect={() => onMove(-1)}>
                上へ
              </MenuItem>
              <MenuItem icon="chevronDown" disabled={index >= last} onSelect={() => onMove(1)}>
                下へ
              </MenuItem>
              <MenuSeparator />
              <MenuItem icon="trash" danger onSelect={onRemove}>
                一覧から削除
              </MenuItem>
            </>
          ) : (
            <MenuItem icon="plus" onSelect={onEdit}>
              一覧に登録
            </MenuItem>
          )}
        </MenuContent>
      </Menu>
    </li>
  );
}

/** 確かめた結果があればそれを、無ければ設定から分かること（キーの有無）を出す。 */
function ModelState({ model, check }: { model: Model; check: Check | "running" | undefined }) {
  if (check === "running") return <span className="text-footnote text-muted">確認しています…</span>;
  if (check) {
    return check.ok ? (
      <span className="nums flex items-center gap-1.5 text-footnote text-fg-2">
        <Icon name="check" size={12} />
        応答あり（{(check.latency_ms / 1000).toFixed(1)} 秒）
      </span>
    ) : (
      <span className="line-clamp-2 break-all text-footnote text-danger" title={check.error ?? undefined}>
        {check.error ?? "失敗しました"}
      </span>
    );
  }
  if (!model.enabled) return <span className="text-footnote text-muted">無効</span>;
  return model.available ? (
    <span className="text-footnote text-fg-2">使える</span>
  ) : (
    <span className="flex items-center gap-1.5 text-footnote text-danger">
      <Icon name="alert" size={12} />
      キーが無い・読めない
    </span>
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

function CredentialDialog({
  initial,
  onClose,
  onSaved,
}: {
  initial: Cred | null;
  onClose: () => void;
  onSaved: (msg: string) => void;
}) {
  const [provider, setProvider] = useState<Provider>((initial?.provider as Provider) ?? "deepseek");
  const [label, setLabel] = useState(initial?.label ?? "");
  const [apiKey, setApiKey] = useState("");
  const [baseUrl, setBaseUrl] = useState(initial?.base_url ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const compat = provider === "openai_compatible";

  const submit = async () => {
    setBusy(true);
    setError(null);
    const key = apiKey.trim();
    const res = initial
      ? await client.PATCH("/v1/admin/llm/credentials/{cred_id}", {
          params: { path: { cred_id: initial.id } },
          body: { label: label.trim(), base_url: baseUrl.trim(), ...(key ? { api_key: key } : {}) },
        })
      : await client.POST("/v1/admin/llm/credentials", {
          body: { provider, label: label.trim() || PROVIDER_LABEL[provider], api_key: key || null, base_url: baseUrl.trim() },
        });
    setBusy(false);
    if (res.error) setError(errMessage(res.error, "保存できませんでした"));
    else onSaved(initial ? `接続「${label.trim()}」を保存しました` : "接続を追加しました");
  };

  return (
    <Shell title={initial ? "接続を編集" : "接続を追加"} onClose={onClose} onSubmit={() => void submit()}>
      <Field label="提供元">
        <Select
          value={provider}
          disabled={!!initial}
          onChange={(e) => setProvider(e.target.value as Provider)}
        >
          {PROVIDERS.map((p) => (
            <option key={p} value={p}>
              {PROVIDER_LABEL[p]}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="名前">
        <Input
          value={label}
          maxLength={100}
          placeholder={`${PROVIDER_LABEL[provider]} 本番`}
          onChange={(e) => setLabel(e.target.value)}
        />
      </Field>
      <Field
        label={compat ? "API キー（任意）" : "API キー"}
        hint={initial ? `いまのキー: ${initial.key_hint ? `••••${initial.key_hint}` : "なし"}。変えるときだけ入力してください。` : undefined}
      >
        <Input
          type="password"
          autoComplete="off"
          spellCheck={false}
          value={apiKey}
          required={!initial && !compat}
          onChange={(e) => setApiKey(e.target.value)}
          className="font-mono"
        />
      </Field>
      <Field
        label={compat ? "URL" : "URL（任意）"}
        hint={compat ? "例: http://gpu-server:8090/v1" : "プロキシや別のエンドポイントを使う場合のみ入力します。"}
      >
        <Input
          type="url"
          value={baseUrl}
          required={compat}
          placeholder={compat ? "http://…/v1" : ""}
          onChange={(e) => setBaseUrl(e.target.value)}
          className="font-mono"
        />
      </Field>
      {error && <ErrorText className="py-0">{error}</ErrorText>}
      <Buttons busy={busy} label={initial ? "保存" : "追加"} onClose={onClose} />
    </Shell>
  );
}

function ModelDialog({
  initial,
  importing,
  credentials,
  onClose,
  onSaved,
}: {
  initial: Model | null;
  importing: boolean;
  credentials: Cred[];
  onClose: () => void;
  onSaved: (msg: string) => void;
}) {
  const editing = !!initial && !importing;
  // .env のモデルは base_url を持つことがある。取り込むときは同じ接続先の接続を使うか作る（落とすと使えなくなる）
  const plan = importing ? importConnection(initial?.base_url, credentials, initial?.label ?? "") : null;
  const [credId, setCredId] = useState<string>(
    initial?.credential_id ??
      (plan && "reuse" in plan ? plan.reuse : importing ? "" : (credentials[0]?.id ?? "")),
  );
  const creating = plan && "create" in plan && !credId ? plan.create : null;
  const cred = credentials.find((c) => c.id === credId) ?? null;
  const provider = (cred?.provider as Provider | undefined) ?? null;
  const [model, setModel] = useState(initial?.model ?? "");
  const [id, setId] = useState(initial?.id ?? "");
  const [idTouched, setIdTouched] = useState(!!initial);
  const [label, setLabel] = useState(initial?.label ?? "");
  const [tags, setTags] = useState((initial?.tags ?? []).join(", "));
  const [kwargs, setKwargs] = useState(
    initial && Object.keys(initial.kwargs).length ? JSON.stringify(initial.kwargs, null, 2) : "",
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    // 作る接続（OpenAI 互換）でも model の接頭辞を確かめる
    const checked: Provider | null = provider ?? (creating ? "openai_compatible" : null);
    const problem = validateModelForm({ id, label, model: model.trim(), provider: checked, kwargs });
    if (problem) {
      setError(problem);
      return;
    }
    const parsed = parseKwargs(kwargs);
    const kw = parsed.ok ? parsed.value : {};
    const tagList = tags
      .split(/[,、]/)
      .map((t) => t.trim())
      .filter(Boolean);
    setBusy(true);
    setError(null);
    let useCred = credId;
    if (creating) {
      const made = await client.POST("/v1/admin/llm/credentials", { body: creating });
      if (made.error || !made.data) {
        setBusy(false);
        setError(errMessage(made.error, "接続を作成できませんでした"));
        return;
      }
      useCred = made.data.id;
    }
    const res = editing
      ? await client.PATCH("/v1/admin/llm/models/{model_id}", {
          params: { path: { model_id: initial.id } },
          body: {
            label: label.trim(),
            model: model.trim(),
            credential_id: credId || null,
            clear_credential: !credId,
            kwargs: kw,
            tags: tagList,
          },
        })
      : await client.POST("/v1/admin/llm/models", {
          body: {
            id,
            label: label.trim(),
            model: model.trim(),
            credential_id: useCred || null,
            kwargs: kw,
            tags: tagList,
            enabled: true,
          },
        });
    setBusy(false);
    if (res.error) setError(errMessage(res.error, "保存できませんでした"));
    else onSaved(editing ? `モデル「${label.trim()}」を保存しました` : `モデル「${label.trim()}」を追加しました`);
  };

  return (
    <Shell
      title={editing ? "モデルを編集" : importing ? "一覧に登録" : "モデルを追加"}
      onClose={onClose}
      onSubmit={() => void submit()}
    >
      <Field
        label="接続"
        hint={
          credId
            ? undefined
            : creating
              ? `接続先 ${creating.base_url} の「OpenAI 互換」接続を作成して使います（キーは不要）。`
              : "サーバーの環境変数にあるキー（DEEPSEEK_API_KEY など）を使います。"
        }
      >
        <Select value={credId} onChange={(e) => setCredId(e.target.value)}>
          {credentials.map((c) => (
            <option key={c.id} value={c.id}>
              {c.label}（{providerLabel(c.provider)}）
            </option>
          ))}
          <option value="">{creating ? `新規作成（${creating.base_url}）` : "なし（環境変数のキー）"}</option>
        </Select>
      </Field>
      <Field label="モデル" hint="「provider:モデル名」の形式で入力します。">
        <Input
          value={model}
          required
          spellCheck={false}
          placeholder={provider ? MODEL_EXAMPLE[provider] : "deepseek:deepseek-chat"}
          onChange={(e) => {
            setModel(e.target.value);
            if (!idTouched) setId(slugify(e.target.value));
          }}
          className="font-mono"
        />
      </Field>
      <div className="grid grid-cols-2 gap-3 max-md:grid-cols-1">
        <Field label="表示名">
          <Input value={label} required maxLength={100} onChange={(e) => setLabel(e.target.value)} />
        </Field>
        <Field label="id">
          <Input
            value={id}
            required
            disabled={!!initial}
            spellCheck={false}
            onChange={(e) => {
              setId(e.target.value);
              setIdTouched(true);
            }}
            className="font-mono"
          />
        </Field>
      </div>
      <Field label="タグ（任意）" hint="カンマ区切り。会話のモデル選択に表示します（例: 高速, 社内）。">
        <Input value={tags} onChange={(e) => setTags(e.target.value)} />
      </Field>
      <Field label="追加の設定（任意・JSON）" hint='例: {"temperature": 0.3, "max_tokens": 2048}'>
        <Textarea
          value={kwargs}
          rows={3}
          spellCheck={false}
          onChange={(e) => setKwargs(e.target.value)}
          className="font-mono"
        />
      </Field>
      {error && <ErrorText className="py-0">{error}</ErrorText>}
      <Buttons busy={busy} label={editing ? "保存" : "追加"} onClose={onClose} />
    </Shell>
  );
}
