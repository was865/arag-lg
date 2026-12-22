# 041 — タスク

状態: 草案（2026-12-04）。要件の承認を待つ。T2 の結果で Q1・Q2 を決めてから T3 以降に進む。T2 の試しの道具も local-inference に置く。

- [x] T0 移行: 今の Mac から volume・git の外のファイル・auto memory を戻し、GPU 機の推論で 3100 から質問に出典つきで答えることを確かめる（2026-12-04）
- [x] T1 ライセンスの確認（llama.cpp・llama-swap・mlx-lm・docling-serve・候補の重み）と `licenses.md` — R4
- [x] T2 試し: 候補 4 つ × 引擎 2 つの速さ・画像とツール・日本語、embed / rerank の合わせ → `trial.md`。Q1・Q2 を決める — R16・R18
  - Gemma 4 12B（llama.cpp・MLX）と Qwen4-35B-A3B（llama.cpp）まで試した。Q1 は llama.cpp。T9 で Qwen4 に決めたので、残りの候補（Gemma 4 26B A4B・Qwen3.8-27B）は試さない（2026-12-05）
  - [x] T2a rerank の候補（llama.cpp で動くもの 3 つ）を検索の評価で ruri と比べる → どれも負けた。Q2 を決めた（ruri を sentence-transformers・MPS で出す）。評価の構成に rerank の口（`provider: cohere`）を足した
  - [x] T2b ruri の rerank サービスを local-inference に書き、TEI と順位が合うか・jqara の点と速さを確かめる（上位 10 の重なり 0.996・点は同じ・p50 約 0.5 秒）
- [x] T2c Qwen4 の弱いところへの手当て: 回答の範囲（1 つの値には補足を足さない）・社内システムの時点を今日として数える・呼んでいない記録を書かない・比べた差は読んだ文だけ（プロンプト）、言語の混ざりの見直し（`language`）・引用の付け忘れ（`uncited`）・質問に無い補足の削除（`aside_dropped`） — R18・R18a〜R18c
- [x] T2d 導く流れの作り話: 無い出典番号の差し戻し（`phantom`）・見出しの節番号を数字の照合から外す・ツールを呼んだ後の書き直しで中身を失ったものを取り消す（`lost_content`）。harukaze_explore（導く）・systems で確かめる — R18d・R18e
- [x] T2e 導く流れの揺れの確認で出た問題: 要約の後も呼び出しの回数を減らさない（段数の上限で落ちない）・差し戻しへの返事の前置きを外す・下書きの点検の報告を取り消す — R18f・R18g
- [x] T3 別のリポジトリ local-inference を作る（llama-swap の設定・別名・launchd・docling-serve・`make up/down/status/logs`・重みの取得の手順・README）。ARag の名前を入れない — R1〜R4・R6・R7・R12
  - [x] T3a 入口（llama-swap :8090）・会話（gemma4-12b・qwen4-35b-a3b の入れ替え）・埋め込み・rerank の常駐（別名で HF の名前を受ける・知らない名前は 404・思考は既定で切る）・launchd・`make up/down/status/logs/check`・`models.md`（版と sha256）。動かして確かめた（2026-12-05）
  - [x] T3b docling-serve 1.38.2（:5001、MPS、約 3.5GB）を入れて常駐させる。PDF・xlsx・画像の OCR（日本語）を確かめた（2026-12-05）
- [x] T4 `.env.example` に GPU 機と Mac の節。容器から `host.docker.internal` で届くことを確かめる — R5
  - api・worker・runner の容器から埋め込み・rerank・解析・会話に届くことを ARag のクライアント（`OpenAIEmbedder`・`CohereReranker`）で確かめた。`.env` の qwen4 を入口（:8090）に向け、harukaze_mix の 1 題が出典つきで答えた（2026-12-05）。続けて `.env` の推論をすべて Mac に切り替えた（元の値は `.devdata/env.gpu-2026-12-05`）。ただし管理画面で登録した Gemma の接続（`app.llm_credentials`）が GPU 機を指したままで、`.env` より優先されていた（T5 の確かめで分かった）。この接続も入口に向け直し、harukaze_mix の 5 題（docx・xlsx・pptx・走査・答え無し）を本当に Mac の Gemma で流して事実網羅 1.000・引用精度 0.900・p50 5.4 秒
- [x] T5 記録: 応答の `model`・`model_mismatch`・`model_load`（待ち時間・画面の「モデルを読み込み中」）。偽の入口でテスト — R8〜R10
  - 呼ぶ前に入口の `/running` を見て、載っていなければ `/upstream/<モデル>/health` で読み込ませて済むまで待つ（会話のモデル: `ModelSwitchMiddleware`、補助モデル: 質問の理解の前・検索語の書き換えの前）。待つ間は running のステップで画面に「モデルを読み込み中（名前）」と待ちの秒を出す。3100 で Qwen4 → Gemma の入れ替えが 3.6 秒と記録された（2026-12-05）
  - 残り: 画像の読み取り・続けて聞く・計画の締め・理由の確かめの補助モデルの呼び出しは読み込みを待たない（会話・理解で先に載るので多くは要らない）
- [x] T6 readiness の `chat`（短い生成・キャッシュ・`loading`） — R11
  - 目録の先頭の自前のモデルに 1 トークンの生成（ok は 60 秒使い回す）。入口に載っていなければ生成せず `loading`（入れ替えを起こさない）、1.5 秒で返らなければ `slow`。どちらも 503 にしない
  - `openai`・`cohere` の埋め込み・rerank でも、私的な番地（host.docker.internal・私的な IP・Tailscale・compose の名前）なら根の `/health` を確かめる（以前は `external` とだけ出した）。3100 の構成で embed・rerank・chat が ok、入口のモデルを替えると `loading` になり、入れ替えは起きないことを確かめた（2026-12-05）
- [x] T7 `arag.cli reembed`（保存したチャンクの文・文脈のまま dense だけ作り直す。今の `reindex` は図の説明・文脈付与をやり直すので使わない）。埋め込みのずれが目安を下回れば実行 — R16
  - 要らない: Mac と TEI の埋め込みの cosine は平均 0.999997・最小 0.999942（目安 0.995 を大きく上回る。`trial.md`）。作らない
- [x] T8 1 台・Gemma 4 12B で harukaze 3 題集 × 3 回。基準と並べて `report.md` — R17
  - 1 回が約 4 時間かかるので、mix・systems は 2 回、explore は 1 回で止めた（ユーザーと決めた）。systems の事実網羅が −0.031 でわずかに外れ、ほかは下限の内
- [x] T9 候補の比較（同じ索引・同じ題集）。会話のモデルを決め、役ごとに分けるか（Q4）を決める — R14・R18
  - 2026-12-05、ユーザーが Qwen4-35B-A3B に決めた。残りの候補（Gemma 4 26B A4B・Qwen3.8-27B）は比べない。根拠は Gemma（`report.md`）と Qwen4（`trial.md` の 3 回）の比べ
  - Q4: 分けない。補助・文脈付与・図の説明も qwen4-35b-a3b（Qwen4 と Gemma は同時に載らず、分けると R14 に反する）
  - `.env` を切り替え、管理画面の Gemma 4 12B のモデルを無効にした（目録の先頭が Qwen4 になる）。3100 で社内システムの質問を確かめた（入れ替えの読み込みは 6.8 秒）
- [x] T10 新しい入庫を別の KB で確かめ、古い索引と比べる — R19・R19a
  - [x] T10a 再解析の札（アップロードの `reparse`、管理者だけ）と評価の `--kb-tag`。内容は解析を使い回すので、札が無いと別の KB に入れても解析し直さない
  - [x] T10b harukaze_mix の文書を札 `mac` で入れ直し、mix・systems を古い索引と比べる → `report.md`
  - [x] T10c docling を上げて（docling-serve 1.41.0・docling-core 2.109.0、api も同時に）札 `dl141` で入れ直し、T10b と比べる → `report.md`
- [x] T11 `AGENTS.md`・`docs/operations.md`・`docs/architecture.html` を直す — R20
  - AGENTS.md に地図の local-inference と「Mac の推論」の節、GPU 機の節は控えとして残した。operations.md に 2.1（Mac と GPU 機の切り替え）。architecture.html の構成図と表を Mac・Qwen4 にした（2026-12-05）
- [x] T12 片付けの一覧をユーザーに見せ、了承を得てから消す — R21（2026-12-06。使わない重み・Gemma 4 12B〔Mac から外した〕・比べた KB 2 つ・評価用アカウントのスレッド 5,726 件と監査ログ 6,901 件・Docker の build キャッシュ）
- [x] T13 `make lint test`・3100 で質問（文書・社内システム・深く調べる）を確かめる（2026-12-06、Qwen4。文書 26.6 秒・社内システム 16.5 秒・深く調べる 68.3 秒、どれも元の資料・ERP と一致。深く調べるの回答に出た「資料で確かめられなかった数字 19」は件数ではなく数字の 19 そのもの〔納期超過の日数。Mac の今日（12/06）から数えた値で、資料に無いので正しく出た〕）
- [x] T14 書き直しの後も残った他の言語の語を記録に残す（R18b）
  - きっかけ（2026-12-10）: 深く調べるの報告で、言語の確認が「过・态」を見つけて書き直させたが、書き直しは「态」だけを直し、
    「期限は 11月25日已过ぎている」のまま送った
  - テスト: `test_foreign_words_left_after_the_rewrite_are_recorded`
  - 資料の誤り: 浜松第二工場の KB の走査 PDF（月次点検票_PM-04_2026-09.pdf、2026-12-04 の解析）に「值」「压」があった。
    今の文字認識（rapidocr・iso:ja）で解析し直し（再解析の札 ocrja20261210）、古い版はごみ箱へ。「压」は直ったが「值」は残る

