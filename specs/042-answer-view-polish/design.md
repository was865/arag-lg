# 042 回答の画面の整理 — 設計

## 1. 配色

### 危険色（R1）

| 変数 | 明るい | 暗い | 前 |
|---|---|---|---|
| `--danger`（文字） | `#a8174e`（色相 337°、白 7.3:1・紙 6.6:1） | `#f07aa6`（338°、面 5.7:1） | `#b0203a`・`#f27a8e`（349°・350°） |
| `--danger-fill`（塗り） | `#a8174e` | `#b0225a`（白 6.5:1） | `#b0203a`・`#c2334c` |
| `--danger-soft` | `#fbecf2` | `rgba(168, 23, 78, 0.22)` | `#fbecef`・`rgba(176, 32, 58, 0.22)` |

朱（`#d2402b`、7°）から明るいテーマで 30°、暗いテーマで 31°（朱の bright `#e06c58` から）離れる。
`web/src/lib/palette.test.ts` が `globals.css` の値を読み、色相の差とコントラストを確かめる。
藍・常磐を選んだときは色相がもともと離れている。

### 引用の印（R2・R3）

- `ui/seal.tsx` の `sealClass` に `tone` を足す。`solid`（既定。今までの朱の塗り・白い数字）と `soft`（`bg-accent-soft text-accent`）。
  `soft` は `data-[on]:` で `solid` と同じ塗りに変わる（`link-marks` の連動をそのまま使う）。
- 本文の印（`answer-markdown.tsx` の `numbered`）と根拠カードの番号（`evidence-rail.tsx`）を `soft` にする。
  本文の印は今までのホバーの拡大（`hover:scale-110`）をやめ、塗りに変わるだけにする。
- ブランドの印（番号なし）・見本の `solid` は変えない。

### 入力欄（R4・R5）

- `systems-chip.tsx`: 札の要約を `systemsDownCount`「{n} 件停止」・`systemsSlowCount`「{n} 件遅い」にする（辞書 `chat.ts`）。title・aria-label は名前入りのまま。
- `composer.tsx` のモデル名の前の点を外す（初めは `bg-muted-2` にしたが、状態の灯と紛れるので外した）。
- R5a: `composer-classes.tsx` に `ComposerCaret`（▾、縮まない）を置き、検索範囲・モデルで使う。モデルの札は `composerToolBtn` に `min-w-0`（名前を省略して縮む）。狭い画面では道具の左右の余白を `px-1.5` に詰める（`deep.tsx` も）。`systems-chip.tsx` の `Dot` に `halo`（既定 true）を足し、札では false。見本 `/dev/ui` に入力欄（`Composer` の `systems` で状態を渡す）を置く。

### 朱をやめるもの（R6）

| 場所 | 前 | 後 |
|---|---|---|
| `sidebar-footer.tsx` 利用者のアイコン・メニューの頭 | `bg-accent-fill text-white` | `bg-fg text-bg`（墨の地に紙の文字） |
| `sidebar-footer.tsx` メニューの管理画面の行 | `bg-accent-soft` の地 | `bg-surface-2`（ホバーで `bg-divider`） |
| `thread-item.tsx` ピン留めの星 | `text-accent` | `text-muted` |
| `chat-header.tsx` 出典ボタン | 朱の枠・朱の文字 | `border-divider-strong text-fg-2`（ホバーで `bg-divider`） |
| `evidence-rail.tsx` 関連度の帯 | `bg-accent` | `bg-muted-2` |
| `right-panel.tsx` 文書の形式の印（見出しの横） | `text-accent` | `text-muted` |

出典パネルの番号 `[n]`・引用した節の強調は引用の印なので朱のまま。
- R17: `composer-classes.tsx` の `composerFold` に畳む順と幅を集める（容器は入力欄の面の `@container/composer`）。2 行にする案は欄の高さが変わって本文が動くため、「⋯」に入れる案は回答に効く検索範囲・モデルが隠れるため採らない。
