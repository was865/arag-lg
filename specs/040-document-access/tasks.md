# 040 — タスク

状態: 草案（2026-12-02）。Q1・Q2 が決まってから着手する。

- [ ] T1 移行: `document_access`・`documents.restricted`・`knowledge_bases.external_ok`・`llm_models.locality` — R1・R7
- [ ] T2 `visible_document_clause` と各口での使用・`test_document_access.py`・走査の検査 — R2・R3
- [ ] T3 payload の `acl_keys`・`set_refs`・`sync-payload`・`payload_sync` のジョブ・filter の切り替え（多すぎるときの縮退を含む） — R4
- [ ] T4 履歴の今見えない資料をモデルに渡さない・`access_revoked` の記録と表示 — R5
- [ ] T5 外部のモデルの範囲の絞り込み・`external_scope` の記録と画面の注意・worker と補助のモデル — R8・R9
- [ ] T6 API（文書ごと・一括・KB の印・モデルの置き場所）・監査・`make gen`・画面 — R1・R6・R10
- [ ] T7 `make lint test`・3100 で、絞り込んだ文書が別の利用者の検索・出典・ライブラリに出ないことを確かめる
