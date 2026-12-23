# 仕様の一覧

機能ごとに `<番号>-<名前>/{requirements,design,tasks}.md`。新しい機能は次の番号で起こし、ここに 1 行足す。
requirements は EARS（「〜のとき、システムは〜する」）、tasks は印を付けられる小さな項目で、それぞれテストに対応させる。

| 番号 | 内容 |
|---|---|
| [000](000-overview/README.md) | 全体像: 機能・画面・API・データモデル・採否・ライセンス台帳 |
| [001](001-p0-skeleton/) | 骨格（monorepo・compose・CI・OpenAPI の型生成） |
| [002](002-tei-verification/) | TEI の数値一致の検証 |
| [003](003-ingestion/) | ingest（Docling・親子のチャンク化・contextualization・内容ハッシュ・ごみ箱） |
| [004](004-retrieval/) | 検索（Qdrant の hybrid search・rerank・検索の評価） |
| [005](005-agent/) | エージェント（ツール・middleware・後ろで実行する run・回答の評価） |
| [006](006-auth/) | 認証（Better Auth） |
| [007](007-document-viewer/) | 文書ビューア |
| [008](008-thread-share/) | スレッドの共有 |
| [009](009-library-bulk/) | 文書ライブラリの一括操作 |
| [010](010-admin-members/) | メンバー管理 |
| [011](011-audit-log/) | 監査ログ |
| [012](012-analytics/) | 利用状況の分析 |
| [013](013-llm-keys/) | LLM の接続（API キー）とモデル目録 |
| [014](014-settings/) | 設定パネル |
| [015](015-help-onboarding/) | ヘルプと初回ガイド |
| [016](016-inference-modules/) | 推論の構成を部品ごとに選ぶ（GPU 機の報告・VLM の比較を含む） |
| [017](017-query-image/) | 質問に画像を添える |
| [018](018-eval-corpus-mix/) | 評価用資料の拡充（形式混在・多ターン） |
| [019](019-cross-lingual-rerank/) | 日英をまたぐ検索 |
| [020](020-answer-special-provisions/) | 規程の特例・表の一部の集計 |
| [021](021-eval-wrong-facts/) | 回答評価で誤りの値を見る |
| [022](022-thread-search/) | スレッドの本文検索 |
| [023](023-kb-overview/) | ナレッジベースの概要 |
| [024](024-kb-access/) | 部門とナレッジベースの利用範囲 |
| [025](025-ui-motion/) | 外観 v2 と動き（複雑な検索の見直し・記録の階層表示を含む） |
| [026](026-guided-agent/) | 系統が導くエージェント（理解 → 最初の検索 → 補足の調査 → 確認、表の集計、数字の照合） |
| [027](027-dev-infra/) | 開発の土台（仕様の検査・CI の段・評価の門・設計と実装の分担）— 設計済み・未実装 |
| [028](028-chat-flow/) | 会話の動線（続けて聞く・回答の操作の整理・表の集計の見せ方・技術者への報告） |
| [029](029-explicit-graph/) | agent graph を明示のグラフにし、実行の経路を見せる |
| [030](030-parse-inspection/) | 解析の点検（Docling の記録・自動チェック・原本との対照） |
| [031](031-read-through-and-clarify/) | 省略を読み切る・理由の裏付け・聞き返し |
| [032](032-enterprise-systems-mcp/) | 社内システムの模擬（ERP・保全・名簿・課題）と MCP での接続 |
| [033](033-erp-mcp-odoo/) | 本物の ERP（Odoo）につなぐ ERP の MCP サーバと、今の値の実感の画面 |
| [034](034-realistic-dataset/) | 実際の規模の模擬の業務データ（模擬器・文書の生成・スナップショット） |
| [035](035-erp-write-back/) | ERP への書き戻し（提案 → 確認 → 1 項目だけ書く）— 草案 |
| [036](036-tool-call-inspector/) | 社内システムの呼び出しを技術者が確かめられる表示（呼び出しの式・SQL / RPC・モデルに渡した文） |
| [037](037-agent-layering/) | エージェントの層の整理（依存の向き・ツールの結果の構造・確認の規則の登録・文書の読み出しの口） |
| [038](038-mcp-tool-review/) | 社内システムのツールの審査と定義の固定（指紋・差分・副作用・モデルに渡す説明の書き換え） |
| [039](039-autonomous-investigation/) | 自律の調査（深く調べる）と新しい場面（横断・版の比較・網羅・突き合わせ・影響・報告）— 実装済み |
| [040](040-document-access/) | 文書単位の利用範囲と外部のモデルに送る KB — 草案 |
| [041](041-mac-standalone/) | MacBook 1 台で動かす（推論を macOS の上に置き、HTTP の境界は残す・同じ索引で比べてからモデルを決める）— 実装済み |
| [042](042-answer-view-polish/) | 回答の画面の整理（配色・「詳細」・SQL）— 実装済み |
| [043](043-as-of-date/) | 評価の「今日」の固定（ARAG_TODAY・MOCK_TODAY をそろえる）と、確かめられなかった数字の見せ方 — 実装済み |
| [044](044-answer-figures/) | 回答に原図を添える（図チャンクと原図の対応・出典の図・回答の下の図の列）— 実装済み |
| [045](045-system-answer-hardening/) | 社内システムの呼び出しの数え方・重複の判定・数字の照合・要約の見直し — 実装済み（時点の扱いは 046 へ） |
| [046](046-grounded-values/) | 値は出典から差し込み、言葉はモデルが書く（書き写しと事後の推し量りをやめる）— 差し込みは実装済み（変更前との比較と、置き換わった規則の整理が残る） |
| [047](047-inference-switch/) | 推論を Mac と GPU 機で切り替える（同じ local-inference を 2 か所に。名前 inference と make infer-mac / infer-win）— 実装済み |
| [048](048-review-ablation/) | 確認（差し戻し）の規則ごとの効き目を比べる（`review_off` と評価の比較）— 実装済み |
| [049](049-pushback/) | 利用者が前の回答に異を唱えたとき（資料を確かめ直し、支えがあれば謝らずに保つ。eval set harukaze_pushback）— 実装済み（取り方の違う異議は残す） |
| [050](050-ocr-ja-glyphs/) | OCR の中国語の字形を日本語の字形に直す（cp932 に無く日本語の字形が 1 つに決まる字だけ。OpenCC から表を作る）— 実装済み（デモの KB の入れ直しは残す） |
| [051](051-admin-console/) | 管理コンソールの作り直し（入口を 8 → 5 に・左の欄・概要のページ・一覧の形をそろえる）— 実装済み |
| [052](052-liquid-glass/) | 操作の層だけを Liquid Glass 風の半透明にする（会話を入力欄・上部バーの後ろへ通す・サイドバーを浮かせる）— 実装済み（`feat/liquid-glass`） |
| [053](053-source-window/) | 回答の横に「原本の窓」（印の文に対応する箇所を原本の見た目で見せる）を置き、重なる文字を減らす — 実装済み（`feat/liquid-glass`） |
| [054](054-number-check/) | 回答の数字の照合を本文の中で見せ、正しい掛け算・百分率の計算を未確認にしない — 実装済み（`feat/liquid-glass`） |
| [055](055-office-preview/) | Office の原本（docx・xlsx・pptx など）を PDF に変換して画面で見せ、引用した行と値に印を付ける — 実装済み（`feat/liquid-glass`） |
