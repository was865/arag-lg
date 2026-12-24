"use client";

/** UI 部品の見本帳。ライトとダークを左右に並べ、段階（文字・角丸・アイコン）と部品を一度に確認する。 */
import { AnimatePresence } from "motion/react";
import { useState } from "react";
import { BrandTile, Icon } from "@/components/icons";
import { ConfirmModal } from "@/components/modals/confirm-modal";
import { SettingsModal } from "@/components/settings/settings-modal";
import { Button, ICON, IconButton } from "@/components/ui/button";
import { Menu, MenuContent, MenuItem, MenuLabel, MenuSeparator, MenuTrigger } from "@/components/ui/menu";
import { Popover, PopoverContent, PopoverOption, PopoverTrigger } from "@/components/ui/popover";
import { Empty, ErrorText, listCellsClass, listHeadClass, listRowClass, Notice, Toolbar } from "@/components/ui/data-list";
import { StateDot } from "@/components/ui/state-dot";
import { ListField, ListGroup, ListItem } from "@/components/ui/list";
import { Segmented } from "@/components/ui/segmented";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { IconSwap } from "@/components/ui/icon-swap";
import { Card } from "@/components/ui/card";
import { LiveNumber } from "@/components/ui/live-number";
import { FileTile } from "@/components/ui/file-tile";
import { linkHandlers, linkMarks } from "@/components/ui/link-marks";
import { Spinner } from "@/components/ui/spinner";
import { Seal } from "@/components/ui/seal";
import { Input, SearchField, Select, Textarea } from "@/components/ui/input";
import { useToast } from "@/components/feedback/toast-provider";
import { DURATION } from "@/lib/motion";
import { SystemRecordView } from "@/components/chat/tool-steps/system-record";
import { SystemCallView } from "@/components/chat/tool-steps/system-call";
import { CodeBlock } from "@/components/ui/code-block";
import { ChangeList } from "@/components/chat/tool-steps/system-record-live";
import { RevisionNotice } from "@/components/revisions/answer-notice";
import { Changes } from "@/components/revisions/changes";
import type { RevisedAnswer } from "@/lib/chat/api";
import { TimeCompare } from "@/components/chat/time-compare";
import { SystemsChipView } from "@/components/chat/systems-chip";
import { AnswerMarkdown } from "@/components/chat/answer-markdown";
import { Composer } from "@/components/chat/composer";
import { DeepOffer, DeepProgressPanel, DeepToggle } from "@/components/chat/deep";
import { changeViews } from "@/lib/chat/system-changes";
import type { Source } from "@/lib/types";
import { SYSTEM_META } from "@/lib/file-types";
import { useT } from "@/i18n/context";
import type { SystemRecord, ToolCall } from "@/lib/types";

/** 会話の上に浮くガラスと、後ろで何も動かないガラス。 */
function GlassSample() {
  return (
    <div className="flex w-full flex-col gap-3">
      <div className="relative h-[260px] overflow-hidden card">
        <div className="h-full overflow-y-auto px-4 pb-24 pt-4 text-callout text-fg">
          {Array.from({ length: 12 }, (_, i) => (
            <div key={i} className="mb-4 flex flex-col gap-2">
              <span className="self-end rounded-[14px] bg-bubble-user px-3.5 py-2 text-bubble-user-fg">HP-300 の締付トルクは？</span>
              <span>
                ケーシングボルトは <b>52 N·m</b> で、対角の順に 2 回に分けて締め付けます。旧規格の 45 N·m は使いません。
              </span>
              <span className="h-2 w-1/2 rounded-full bg-accent-fill" />
            </div>
          ))}
        </div>
        <div className="absolute inset-x-4 bottom-4 flex h-[64px] items-center rounded-[22px] glass px-4 text-callout text-muted">
          glass（後ろを中身が通る）
        </div>
        <div className="absolute bottom-[96px] left-1/2 flex h-8 -translate-x-1/2 items-center rounded-full glass [--glass-blur:8px] px-3.5 text-footnote font-medium text-fg">
          最新へ
        </div>
      </div>
      <div className="rounded-[18px] glass-still px-4 py-3 text-body text-fg">
        glass-still <span className="text-muted">サイドバーなど、後ろで何も動かない所。ぼかしをかけない</span>
      </div>
    </div>
  );
}

const SAMPLE_CALL: ToolCall = {
  id: "sample-call",
  name: "system_query",
  rawName: "erp__list_suppliers",
  label: "社内システム: ERP（Odoo）",
  status: "done",
  durationMs: 52,
  input: { term: "S-42" },
  summary: "ERP（Odoo）・1 行・0.1 秒",
  output: {
    server: "erp",
    tool: "list_suppliers",
    args: { term: "S-42" },
    rtt_ms: 52,
    system: "ERP（Odoo）",
    columns: ["仕入先コード", "仕入先名", "所在地", "リードタイム（日）", "担当者"],
    rows: [["S-42", "有限会社富士興産", "静岡県富士市", 5, "池田"]],
    total: 1,
    fetched_at: "2026-11-21T01:11:34+09:00",
    basis: "ERP（Odoo）の現在の値（2026-11-21 01:11 取得）",
    result: '<資料 n="16" 文書="ERP（Odoo）" 種類="社内システム">\n| 仕入先コード | 仕入先名 |\n|---|---|\n| S-42 | 有限会社富士興産 |\n（全 1 行）\n</資料>',
    trace: {
      id: "1146447afe0843e4",
      ms: 29,
      calls: 2,
      cached: false,
      backend: "odoo",
      erp_user: "erp-viewer",
      queries: [
        { lang: "odoo", text: "res.partner.search_read([['supplier_rank', '>', 0], ['ref', 'ilike', 'S-42']], fields=['ref', 'name', 'city'], order='ref')", ms: 10.9, rows: 1 },
        { lang: "odoo", text: "product.supplierinfo.search_read([['partner_id', 'in', [35]]], fields=['partner_id', 'delay'])", ms: 11, rows: 23 },
      ],
    },
  },
};

const SAMPLE_RECORD: SystemRecord = {
  system: "ERP（資材・購買）",
  tool: "list_purchase_orders",
  args: { part: "SK-300" },
  fetchedAt: "2026-11-18T09:30+09:00",
  basis: "ERP の現在の値（2026-11-18 09:30 取得）",
  columns: ["発注番号", "部品番号", "数量", "納期", "状態"],
  rows: [
    ["PO-2026-0412", "P-1042", 10, "2026-10-20", "入荷済み"],
    ["PO-2026-0433", "P-1043", 4, "2026-11-28", "発注済み"],
  ],
  total: 3,
  restricted: ["仕入単価（円）"],
  note: "仕入単価は資材係・購買課の人だけに表示します。",
};

const TYPE = [
  ["font-display text-hero font-bold", "挨拶 32", "こんにちは、検証さん。"],
  ["font-display text-display font-bold", "大見出し 22", "11,490 件"],
  ["text-title", "タイトル 19", "ナレッジベース"],
  ["text-headline", "見出し 15", "設定"],
  ["text-callout", "チャット本文 14", "MX-17 の保証期間は納品日から 12 か月です。"],
  ["text-body", "本文 13", "表示名・パスワード・ログイン中の端末"],
  ["text-footnote", "補助 12.5", "3 件の資料 · 2 分前に更新"],
  ["text-caption", "注記 11.5", "外観の設定はこの端末にだけ保存されます。"],
  ["text-mini", "ラベル 10.5", "閲覧のみ · アーカイブ"],
] as const;

const MOTION = [
  ["速い", DURATION.fast, "ホバー・押下"],
  ["中", DURATION.mid, "メニュー・カード"],
  ["遅い", DURATION.slow, "ダイアログ・画面の切り替え"],
  ["消える", DURATION.exit, "閉じるとき（出るより短く）"],
] as const;

const TOASTS = [
  ["3 件の文書を追加しました", "success"],
  ["x01-部品台帳.xlsx を処理しています", "info"],
  ["共有リンクをコピーしました", "success"],
  ["アップロードできませんでした", "error"],
] as const;

const COLORS = [
  ["bg-bg", "紙 bg"],
  ["bg-surface", "面 surface"],
  ["bg-bg-2", "沈み bg-2"],
  ["bg-fg", "墨 fg"],
  ["bg-muted", "灰 muted"],
  ["bg-accent", "朱 accent"],
  ["bg-accent-fill", "朱の塗り accent-fill"],
  ["bg-danger", "紅 danger"],
] as const;

const RADIUS = [
  ["rounded-control", "control 8", "ボタン・入力"],
  ["rounded-card", "card 12", "一覧・カード"],
  ["rounded-sheet", "sheet 16", "ダイアログ"],
] as const;

export function Gallery() {
  const [settings, setSettings] = useState(false);
  const [confirm, setConfirm] = useState(false);
  return (
    <div className="min-h-full bg-bg text-fg">
      <header className="flex flex-wrap items-center gap-3 border-b-[0.5px] border-divider px-6 py-4">
        <h1 className="m-0 flex-1 text-title font-semibold tracking-[-0.01em]">UI 部品</h1>
        <Button onClick={() => setConfirm(true)}>確認ダイアログ</Button>
        <Button variant="primary" onClick={() => setSettings(true)}>
          設定を開く
        </Button>
      </header>
      <div className="grid grid-cols-2 max-wide:grid-cols-1">
        <Board theme="theme-light" />
        <Board theme="theme-dark" />
      </div>
      <AnimatePresence>{settings && <SettingsModal onClose={() => setSettings(false)} />}</AnimatePresence>
      <ConfirmModal
        open={confirm}
        title="このスレッドを削除しますか？"
        description={"削除したスレッドはごみ箱に 30 日間残ります。\nごみ箱から元に戻せます。"}
        confirmLabel="削除"
        tone="danger"
        onConfirm={() => setConfirm(false)}
        onCancel={() => setConfirm(false)}
      />
    </div>
  );
}

function Board({ theme }: { theme: "theme-light" | "theme-dark" }) {
  const [seg, setSeg] = useState<"numbered" | "chip" | "pill">("numbered");
  const [on, setOn] = useState(true);
  const [q, setQ] = useState("MX-17");
  const toast = useToast();
  const { t } = useT();
  const [n, setN] = useState(0);
  const [count, setCount] = useState(1200);
  return (
    <section className={cn(theme, "flex flex-col gap-8 bg-bg-2 px-6 py-6 text-fg")}>
      <p className="eyebrow m-0">
        {theme === "theme-light" ? "ライト" : "ダーク"}
      </p>

      <Block title="文字の段階（9 段。上の 2 つは太く、字間を詰める）">
        <div className="flex flex-col gap-2.5">
          {TYPE.map(([cls, name, sample]) => (
            <div key={cls} className="flex items-baseline gap-4">
              <code className="w-24 shrink-0 font-mono text-caption text-muted">{name}</code>
              <span className={cn(cls, "min-w-0 truncate")}>{sample}</span>
            </div>
          ))}
        </div>
      </Block>

      <Block title="色・印・ロゴ（朱は引用の印・送信・選択中・回答中だけに使う。紅は朱から色相を 30° 以上離す）">
        <div className="flex flex-col gap-4">
          <div className="flex flex-wrap gap-2">
            {COLORS.map(([cls, name]) => (
              <div key={cls} className="flex flex-col items-center gap-1.5">
                <div className={cn(cls, "h-11 w-14 rounded-control border-[0.5px] border-divider-strong shadow-e1")} />
                <code className="font-mono text-mini text-muted">{name}</code>
              </div>
            ))}
          </div>
          <p className="m-0 max-w-[46ch] text-callout leading-[1.8] text-fg-2">
            9 月に PM-04 が保守で止まった時間は、合計 <strong className="font-semibold text-fg">135 分</strong>です
            <Seal n={1} tone="soft" className="mx-0.5 align-[2px]" />。いちばん長かったのは 9 月 19 日の軸受交換でした
            <Seal n={1} tone="quiet" className="mx-0.5 align-[2px]" />
            <Seal n={2} tone="soft" data-on="" className="align-[2px]" />。
          </p>
          <p className="m-0 text-caption text-muted">
            本文と根拠カードの印は soft（淡い朱）。印やカードにホバーすると連動して solid（朱の塗り）になる（上の 2 は光っている状態）
          </p>
          <div className="flex items-center gap-3">
            <span className="inline-flex items-center gap-2 text-headline font-semibold tracking-[-0.015em]">
              <BrandTile size={24} />
              ARag
            </span>
            <BrandTile size={44} />
            <Seal n={3} size="md" />
            <div className="flex items-center gap-2 card px-3 py-2 shadow-e2">
              <Seal n={1} tone="soft" />
              <span className="text-footnote font-semibold">x02-保守記録_2026-09.xlsx</span>
              <span className="text-caption text-muted">関連度 0.98</span>
            </div>
          </div>
        </div>
      </Block>

      <Block title="角丸（3 段）・アイコン（3 段）">
        <div className="flex flex-wrap items-end gap-4">
          {RADIUS.map(([cls, name, use]) => (
            <div key={cls} className="flex flex-col items-center gap-1.5">
              <div className={cn(cls, "h-14 w-20 border-[0.5px] border-divider-strong bg-surface shadow-e1")} />
              <code className="font-mono text-caption text-muted">{name}</code>
              <span className="text-caption text-muted-2">{use}</span>
            </div>
          ))}
          <div className="ml-auto flex items-end gap-4 text-fg">
            {Object.entries(ICON).map(([k, s]) => (
              <div key={k} className="flex flex-col items-center gap-1.5">
                <Icon name="search" size={s} />
                <code className="font-mono text-caption text-muted">
                  {k} {s}
                </code>
              </div>
            ))}
          </div>
        </div>
      </Block>

      <Block title="ガラス（中身の上に浮く操作の層だけ。中を送ると後ろが動く。specs/052）">
        <GlassSample />
      </Block>
      <Block title="ボタン">
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="primary">保存</Button>
            <Button>キャンセル</Button>
            <Button variant="ghost">
              <Icon name="plus" size={ICON.md} />
              追加
            </Button>
            <Button variant="danger">削除</Button>
            <Button variant="danger-ghost">ごみ箱へ</Button>
            <Button variant="plain">変更…</Button>
            <IconButton label="閉じる" icon="close" iconSize={ICON.sm} />
            <IconButton label="その他" icon="more" />
            <IconButton size="icon-sm" label="追加" icon="plus" iconSize={ICON.sm} />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="primary" size="sm">
              小
            </Button>
            <Button variant="primary">中</Button>
            <Button variant="primary" size="lg">
              大
            </Button>
            <Button variant="primary" disabled>
              無効
            </Button>
          </div>
        </div>
      </Block>

      <Block title="メニュー・ポップオーバー（画面全体のテーマで表示）">
        <div className="flex flex-wrap items-center gap-2">
          <Menu>
            <MenuTrigger asChild>
              <Button>
                メニュー
                <Icon name="chevronDown" size={ICON.sm} />
              </Button>
            </MenuTrigger>
            <MenuContent align="start">
              <MenuLabel>taro@example.com</MenuLabel>
              <MenuItem icon="cog" shortcut="⌘,">
                設定
              </MenuItem>
              <MenuItem icon="folder" hint="中のフォルダ構成も再現します">
                フォルダを選ぶ
              </MenuItem>
              <MenuItem icon="pencil" disabled>
                名前を変更
              </MenuItem>
              <MenuSeparator />
              <MenuItem icon="trash" danger>
                ごみ箱へ移動
              </MenuItem>
            </MenuContent>
          </Menu>
          <Popover>
            <PopoverTrigger asChild>
              <Button>
                ポップオーバー
                <Icon name="chevronDown" size={ICON.sm} />
              </Button>
            </PopoverTrigger>
            <PopoverContent align="start" title="モデル" className="w-[280px]">
              <div className="p-1.5">
                <PopoverOption selected label="Qwen3 8B" badge={<Badge tone="accent">推奨</Badge>} hint="GPU 機の会話モデル" />
                <PopoverOption label="DeepSeek" hint="外部 API" />
                <PopoverOption disabled label="GPT" badge={<Badge tone="outline">未設定</Badge>} />
              </div>
            </PopoverContent>
          </Popover>
        </div>
      </Block>

      <Block title="入力欄・ラベル">
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <Input size="sm" placeholder="sm 28" className="w-28" />
            <Input size="md" placeholder="md 32" className="w-28" />
            <Input size="lg" placeholder="lg 36" className="w-28" />
            <Input size="xl" placeholder="xl 40" className="w-28" />
            <Select size="md" defaultValue="member">
              <option value="member">メンバー</option>
              <option value="admin">管理者</option>
            </Select>
          </div>
          <SearchField value={q} onChange={(e) => setQ(e.target.value)} onClear={() => setQ("")} placeholder="文書名で探す" />
          <Textarea rows={2} placeholder="補足（任意）" />
          <div className="flex flex-wrap items-center gap-2">
            <Badge>閲覧のみ</Badge>
            <Badge tone="outline">アーカイブ</Badge>
            <Badge tone="accent">推奨</Badge>
            <Badge tone="solid">新着</Badge>
            <Badge tone="danger" mono>
              取消
            </Badge>
            <Badge tone="accent" mono>
              実行中
            </Badge>
          </div>
        </div>
      </Block>

      <Block title="動き（時間 3 段 + 消える）">
        <div className="flex flex-col gap-3">
          <div className="grid grid-cols-[auto_auto_1fr] items-baseline gap-x-4 gap-y-1">
            {MOTION.map(([name, sec, use]) => (
              <div key={name} className="contents">
                <code className="font-mono text-caption text-muted">{name}</code>
                <code className="font-mono text-caption nums">{sec * 1000}ms</code>
                <span className="text-caption text-muted-2">{use}</span>
              </div>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              onClick={() => {
                const [msg, kind] = TOASTS[n % TOASTS.length];
                toast(msg, kind, 6000);
                setN(n + 1);
              }}
            >
              通知を出す
            </Button>
            <span className="text-caption text-muted">何回か押すと束になる。束に乗せると広がる。</span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button onClick={() => setCount(count + 37)}>数を増やす</Button>
            <LiveNumber value={count} className="text-callout text-fg" />
            <span className="text-caption text-muted">LiveNumber: 開いた後に変わったときだけ数え進めて跳ねる。</span>
          </div>
          <details className="text-caption text-muted">
            <summary className="cursor-pointer">畳んだ中身（details の開け閉め）</summary>
            <p className="m-0 pt-1.5">開くときは mid で高さを伸ばし、閉じるときは fast で縮める。</p>
          </details>
        </div>
      </Block>

      <Block title="選択">
        <div className="flex flex-wrap items-center gap-4">
          <Segmented
            label="出典の表示"
            value={seg}
            options={[
              ["numbered", "番号"],
              ["chip", "チップ"],
              ["pill", "バッジ"],
            ]}
            onChange={setSeg}
          />
          <Switch label="見本" checked={on} onChange={setOn} />
          {/* 記号の入れ替え（specs/025 R62）。上の切り替えで動く */}
          <IconButton label="記号の入れ替えの見本" onClick={() => setOn(!on)}>
            <IconSwap id={on ? "done" : "copy"}>
              <Icon name={on ? "check" : "copy"} size={ICON.sm} />
            </IconSwap>
          </IconButton>
          <Tabs defaultValue="a" className="w-full">
            <TabsList className="w-full">
              <TabsTrigger value="a">外観</TabsTrigger>
              <TabsTrigger value="b">回答</TabsTrigger>
              <TabsTrigger value="c">アカウント</TabsTrigger>
            </TabsList>
            <TabsContent value="a" />
          </Tabs>
        </div>
      </Block>

      <Block title="面・小見出し・処理中・形式の札（className に同じ組み合わせを書き写さない）">
        <div data-gallery className="grid gap-2.5">
          <div className="grid grid-cols-3 gap-2.5">
            <Card className="p-3 text-footnote text-fg-2">surface（既定）</Card>
            <Card tone="sunken" className="p-3 text-footnote text-fg-2">
              sunken（補足）
            </Card>
            <Card tone="raised" className="p-3 text-footnote text-fg-2">
              raised（押せる）
            </Card>
          </div>
          <Card
            tone="linked"
            tabIndex={0}
            data-gallery-link
            {...linkHandlers((from, on) => linkMarks(from, "[data-gallery]", "[data-gallery-link],[data-gallery-mark]", on))}
            className="p-3 text-footnote text-fg-2"
          >
            linked: ホバーすると同じ鍵の印{" "}
            <span data-gallery-mark className="rounded-[3px] px-1 data-[on]:bg-accent-soft data-[on]:text-accent">
              [1]
            </span>{" "}
            と一緒に光る（ui/link-marks）
          </Card>
        </div>
        <div className="flex flex-wrap items-center gap-4">
          <span className="eyebrow">eyebrow（区切りの小見出し）</span>
          <span className="flex items-center gap-1.5 text-caption text-muted">
            <Spinner size="xs" /> xs
          </span>
          <span className="flex items-center gap-1.5 text-caption text-muted">
            <Spinner /> sm
          </span>
          <span className="flex items-center gap-1.5 text-caption text-muted">
            <Spinner size="md" /> md
          </span>
          <Button variant="primary" size="sm">
            <Spinner size="md" tone="current" />
            送信中
          </Button>
        </div>
        <div className="flex items-center gap-2">
          {["手順書.pdf", "台帳.xlsx", "報告.docx", "説明.pptx", "メモ.md", "不明.bin"].map((f) => (
            <FileTile key={f} filename={f} />
          ))}
          <FileTile icon={SYSTEM_META.iconName} color={SYSTEM_META.color} />
          <span className="text-caption text-muted">社内システム（ファイル名でなく SYSTEM_META）</span>
        </div>
      </Block>

      <Block title="社内システムの結果（出典パネル・「詳細」で同じ部品。specs/032）">
        <Card className="p-3">
          <SystemRecordView record={SAMPLE_RECORD} t={t} />
        </Card>
      </Block>

      <Block title="等幅の文（CodeBlock。SQL・RPC・JSON。コピー付き。specs/036）">
        <CodeBlock
          code={"SELECT * FROM suppliers WHERE code LIKE '%S-42%' ORDER BY code"}
          lang="sql"
          label="SQL"
          meta="#1 · 0.4 ms · 1 件"
        />
        <CodeBlock
          code={"res.partner.search_read([['supplier_rank', '>', 0], ['ref', 'ilike', 'S-42']], fields=['ref', 'name'], order='ref')"}
          lang="odoo"
          label="Odoo RPC"
          meta="#1 · 10.9 ms · 1 件"
        />
      </Block>

      <Block title="社内システムの呼び出しの中身（「詳細」。specs/036）">
        <Card className="p-3">
          <SystemCallView step={SAMPLE_CALL} t={t} />
        </Card>
      </Block>

      <Block title="「最新にする」の差（出典パネル。specs/033 R17）">
        <Card className="space-y-2 p-3">
          <div className="flex items-center gap-2">
            <Button variant="secondary" size="sm">{t.chat.systemRefresh}</Button>
            <span className="text-caption text-muted">2026-11-18 10:41 に取り直しました。3 か所が変わりました</span>
          </div>
          <ChangeList
            t={t}
            changes={changeViews([
              { key: "P-1042", column: "現在庫", before: 15, after: 14 },
              { key: "P-1043", column: "現在庫", before: 3, after: 5 },
              { key: "PO-2026-2451", column: null, change: "added" },
            ])}
          />
        </Card>
      </Block>

      <Block title="時点の比較（回答の下。specs/033 R20）">
        <Card className="p-3">
          <TimeCompare
            answer="軸受 6208ZZ の在庫は、台帳では 47 個[1]、今は 45 個[2]です。"
            citationMap={{ 1: { sourceId: "d", sectionId: "d1" }, 2: { sourceId: "s", sectionId: "s1" } }}
            sources={[
              { id: "d", type: "doc", title: "部品台帳（2026年10月31日現在）", sections: [{ id: "d1", heading: "部品", body: "" }] } as unknown as Source,
              { id: "s", type: "system", title: "ERP（Odoo）", sections: [{ id: "s1", heading: "在庫", body: "", record: SAMPLE_RECORD }] } as unknown as Source,
            ]}
            onCite={() => {}}
          />
        </Card>
      </Block>

      <Block title="文書の改訂（回答の知らせ・変更点。specs/057）">
        <RevisionSamples />
      </Block>
      <Block title="入力欄（道具の行の釣り合い。specs/042 R5a）">
        <ComposerSample />
      </Block>
      <Block title="社内システムの札（入力欄の検索範囲の隣。押すと 1 件ずつの状態。specs/033 R19）">
        <SystemsChipSamples />
      </Block>
      <Block title="深く調べる（入力欄の切り替え・実行中の計画と予算・順番待ち・勧め。specs/039）">
        <DeepSamples />
      </Block>
      <Block title="数式（等式は淡い地、単位は小さく淡く。桁区切りに空きを入れない。specs/053 R19〜R21）">
        <AnswerMarkdown text={MATH_SAMPLE} onCite={() => {}} citationStyle="numbered" streaming={false} />
      </Block>
      <Block title="列のある一覧（管理コンソール・ライブラリ。道具の行・列見出し・行・空・失敗・知らせ。specs/051）">
        <DataListSample />
      </Block>
      <Block title="グループ化した一覧">
        <ListGroup title="ナレッジベース" footer="閲覧できるメンバーだけが検索結果に出ます。">
          <ListField label="公開範囲" hint="このナレッジベースを閲覧できる人">
            <Segmented
              label="公開範囲"
              value="team"
              options={[
                ["me", "自分のみ"],
                ["team", "チーム"],
              ]}
              onChange={() => {}}
            />
          </ListField>
          <ListField label="出典を必須にする" badge="require_citation" changed>
            <Switch label="出典を必須にする" checked onChange={() => {}} />
          </ListField>
          <ListItem>
            <span className="flex-1 text-body">メンバー</span>
            <span className="text-body text-muted">12 人</span>
            <Icon name="chevronRight" size={ICON.sm} className="text-muted-2" />
          </ListItem>
        </ListGroup>
      </Block>
    </section>
  );
}

const SAMPLE_COLS = "grid-cols-[minmax(0,1fr)_110px_72px_38px]";
const SAMPLE_ROWS = [
  { name: "ERP（資材・購買）", state: "ok", label: "応答あり", count: 4 },
  { name: "保全システム", state: "slow", label: "遅い", count: 3 },
  { name: "社員名簿", state: "down", label: "停止", count: 1 },
] as const;

const MATH_SAMPLE = String.raw`合計は 1,280,000 円 × 15 台 × 0.92 = **17,664,000 円** です（本文）。

合計は $1,280,000 \text{ 円} \times 15 \text{ 台} \times 0.92 \text{ （8\%引き）} = \mathbf{17,664,000} \text{ 円}$ です（数式）。

平均は $\bar{x} = \frac{1}{n}\sum_{i=1}^{n} x_i$、軸動力は $P = \frac{\rho g Q H}{\eta}$（$\eta$ はポンプ効率）です。

$$
\text{停止率} = \frac{\text{停止時間 }135 \text{ 分}}{\text{稼働予定 }9,600 \text{ 分}} \times 100 \approx 1.41\%
$$

$$
\sigma = \sqrt{\frac{1}{n-1}\sum_{i=1}^{n}(x_i - \bar{x})^2}, \qquad f(1, 200) \le \int_0^{T} q(t)\,dt
$$`;

function DataListSample() {
  return (
    <div>
      <Toolbar
        count="3 件"
        action={
          <Button variant="primary" size="md">
            <Icon name="plus" size={ICON.sm} />
            登録
          </Button>
        }
      >
        <SearchField placeholder="名前で探す" className="w-[180px]" />
        <IconButton variant="primary" label="追加" icon="plus" />
      </Toolbar>
      <div className={cn(listHeadClass, SAMPLE_COLS)}>
        <span>システム</span>
        <span>接続</span>
        <span className="text-right">ツール</span>
        <span>使う</span>
      </div>
      {SAMPLE_ROWS.map((r) => (
        <div key={r.name} className={cn(listRowClass, listCellsClass, SAMPLE_COLS)}>
          <span className="truncate text-body font-medium">{r.name}</span>
          <span className="flex items-center gap-2 text-footnote">
            <StateDot state={r.state} />
            {r.label}
          </span>
          <span className="nums text-right text-footnote text-muted">{r.count}</span>
          <Switch label={`${r.name} を使う`} checked onChange={() => {}} />
        </div>
      ))}
      <Empty>条件に合うものはありません。</Empty>
      <ErrorText>読み込めませんでした。</ErrorText>
      <Notice title="暗号化の鍵がありません">鍵を設定するまで、キーは保存できません。</Notice>
    </div>
  );
}

function DeepSamples() {
  const [on, setOn] = useState(false);
  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center gap-2">
        <DeepToggle on={on} onChange={setOn} />
        <DeepToggle on onChange={() => {}} />
        <DeepToggle on={false} onChange={() => {}} disabled />
      </div>
      <DeepProgressPanel progress={{ queue: 2, plan: [], budget: null, delegates: 0, unfinished: [] }} />
      <DeepProgressPanel
        progress={{
          plan: [
            { text: "第 2 版と第 3 版の手順書を比べる", status: "done" },
            { text: "変わったトルク値を部品台帳と突き合わせる", status: "doing" },
            { text: "ERP の在庫で影響する品番を洗い出す", status: "todo" },
            { text: "旧点検表の確認", status: "dropped", note: "権限が無く見られない" },
          ],
          // ローカルのモデル: 費用の予算は無く、経過と最大の時間を出す（specs/039 R28）
          budget: { limit: { seconds: 600, calls: 80 }, used: {}, fraction: 0.2, final: false, metered: false, seconds: 600 },
          delegates: 2,
          unfinished: [],
          startedAt: SAMPLE_START,
        }}
      />
      <DeepProgressPanel
        progress={{
          plan: [{ text: "まとめる", status: "doing" }],
          // 従量のモデル: トークンを含む予算の割合
          budget: { limit: { tokens: 200000 }, used: { tokens: 176000 }, fraction: 0.88, final: true, metered: true, seconds: 600 },
          delegates: 0,
          unfinished: [],
        }}
      />
      {/* 終わった後（回答の上に畳んで残す）。済まなかった項目があるときは知らせる */}
      <DeepProgressPanel
        running={false}
        progress={{
          plan: [
            { text: "第 2 版と第 3 版の手順書を比べる", status: "done" },
            { text: "変わったトルク値を部品台帳と突き合わせる", status: "done" },
            { text: "旧点検表の確認", status: "dropped" },
          ],
          budget: null,
          delegates: 0,
          unfinished: [],
        }}
      />
      <DeepProgressPanel
        running={false}
        progress={{
          plan: [
            { text: "保全システムの点検記録を抜き出す", status: "done" },
            { text: "課題の管理で関連する課題を探す", status: "todo" },
          ],
          budget: null,
          delegates: 0,
          unfinished: ["課題の管理で関連する課題を探す"],
          // 社内システムが拒んだもの（計画の書き方に依らず記録から出す。specs/039 R30）
          unseen: ["保全システム: 作業指示は保全課・製造課の人だけが見られます"],
        }}
      />
      <DeepOffer kind="suggest" onDeep={() => {}} />
      <DeepOffer kind="fallback" onDeep={() => {}} />
    </div>
  );
}

function Block({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-3">
      <h2 className="m-0 text-footnote font-semibold text-muted">{title}</h2>
      {children}
    </div>
  );
}

const CHIP_AT = "2026-12-04T03:00:00Z";
// 見本の「深く調べる」が 2 分 10 秒前に始まったことにする（開いた時刻から数える）
const SAMPLE_START = Date.now() - 130_000;
const chipSystems = (states: ("ok" | "slow" | "down")[]) =>
  (["ERP（Odoo）", "保全", "名簿", "課題"] as const).map((label, i) => ({
    name: `s${i}`,
    label,
    state: states[i],
    ms: states[i] === "slow" ? 2400 : 40 + i * 5,
    checked_at: CHIP_AT,
  }));

function ComposerSample() {
  const [value, setValue] = useState("");
  const [deep, setDeep] = useState(false);
  const model = { id: "qwen4-35b-a3b", label: "Qwen4 35B A3B", tags: [] };
  const scope = { id: "all", label: "すべて", iconName: "folders" as const, sources: [] };
  return (
    <div data-testid="composer-sample" className="max-w-[960px]">
      <Composer
        value={value}
        onChange={setValue}
        onSubmit={() => {}}
        onStop={() => {}}
        model={model}
        onChangeModel={() => {}}
        running={false}
        scope={scope}
        onChangeScope={() => {}}
        onPickImage={() => {}}
        onRemoveImage={() => {}}
        systems={chipSystems(["ok", "ok", "ok", "ok"])}
        deep={deep}
        onDeepChange={setDeep}
      />
    </div>
  );
}

function SystemsChipSamples() {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <SystemsChipView systems={chipSystems(["ok", "ok", "ok", "ok"])} />
      <SystemsChipView systems={chipSystems(["ok", "slow", "ok", "ok"])} />
      <SystemsChipView systems={chipSystems(["down", "ok", "ok", "ok"])} />
    </div>
  );
}

const SAMPLE_ROW = {
  kind: "changed" as const,
  segments: [
    { op: "same" as const, text: "締付トルクは " },
    { op: "del" as const, text: "45" },
    { op: "ins" as const, text: "52" },
    { op: "same" as const, text: " N·m とする。" },
  ],
};
const SAMPLE_REVISED: RevisedAnswer = {
  message_id: "m",
  items: [
    {
      numbers: [1],
      old: { id: "d2", filename: "HP-300分解手順書_第2版.docx" },
      current: { id: "d3", filename: "HP-300分解手順書_第3版.docx" },
      rows: [SAMPLE_ROW],
    },
  ],
};

function RevisionSamples() {
  return (
    <div className="flex w-full flex-col gap-3">
      <RevisionNotice revised={SAMPLE_REVISED} onAskAgain={() => {}} onShowChanges={() => {}} />
      <Changes
        changes={{
          old: { id: "d2", filename: "第2版" },
          new: { id: "d3", filename: "第3版" },
          linked: true,
          sections: [
            { kind: "changed", heading: "手順書 > 3. 組立", rows: [SAMPLE_ROW] },
            { kind: "added", heading: "手順書 > 5. 記録", rows: [{ kind: "added", segments: [{ op: "ins", text: "作業後、保守記録に記入する。" }] }] },
          ],
          same_sections: 3,
          truncated: false,
          answers: 2,
        }}
      />
    </div>
  );
}
