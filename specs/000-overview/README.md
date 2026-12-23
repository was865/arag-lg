# 000 全体像（overview）

アプリの全体（機能・画面・API・データ）と、決めたこと・ライセンスをまとめる。機能・API・表を変えたら、同じ変更でここも直す。
最初の版は 2026-11-08 に旧版 `a-rag@main(83b37005)` を棚卸しして作った（git の履歴にある）。

| ファイル | 内容 | 状態 |
|---|---|---|
| [decisions.md](decisions.md) | 主要コンポーネントの最新版・ライセンス・採否 | 確定（2026-11-08 時点） |
| [licenses.md](licenses.md) | 依存ライセンス台帳（以後、依存追加ごとに追記） | 運用開始 |
| [features.md](features.md) | 今の機能・まだ作っていないもの・作らないと決めたもの | 2026-12-23 に今の状態へ更新 |
| [pages.md](pages.md) | 画面の URL と構成 | 2026-12-23 に今の状態へ更新 |
| [api.md](api.md) | Next（Better Auth）と Python（FastAPI）の API、SSE のイベント。型の正は `api/openapi.json` | 2026-12-23 に今の状態へ更新 |
| [data-model.md](data-model.md) | Postgres（auth / app / lg）・Qdrant・Redis・ファイルの配置。表の正は `api/src/arag/db/models.py` | 2026-12-23 に今の状態へ更新 |

機能ごとの仕様は [specs の一覧](../README.md)。
