export const uploads = {
  // IngestStepper stage labels
  stageParsing: "解析",
  stageChunking: "チャンク化",
  stageEmbedding: "embedding",
  stageIndexing: "インデックス",

  // AttachmentChip — status text
  parsingFile: "{ext} 解析中",
  processing: "処理中…",
  uploading: "アップロード中… {progress}%",
  queued: "待機中…",
  chunkSuffix: "{n}チャンク",
  readyDetail: "{type} · {size} · {n} 件のチャンクをインデックス",
  // 件数（ページ・チャンク）が分からないときの準備完了（解析済みの内容を使い、ジョブを経ない場合）
  readyDetailPlain: "{type} · {size} · 準備完了",
  durationSuffix: "{n}秒",
  skippedStatus: "未対応の形式のためスキップ",
  errorFallback: "エラー",
  retryButton: "再試行",

  // aria-label for remove/cancel button
  ariaRemove: "削除",
  ariaCancel: "取り消し",

  // UserAttachments header
  attachedFiles: "添付されたファイル",

  // DropOverlay
  dropTitle: "ファイルをここにドロップ",
  dropSubtitle: "フォルダにも対応 · PDF · Word · Excel · PowerPoint · CSV · 画像 — 自動的にインデックスされます",

  // QueueGroup summary
  groupDone: "{done}/{target} 完了",
  groupFailed: "{n}失敗",
  groupSkipped: "{n}スキップ",

  // DocumentsUploadQueue header & summary
  queueHeader: "アップロード",
  queueProgress: "{done}/{target}",
  queueSkipped: "{n}スキップ",
  clearAll: "クリア",
  hideAll: "すべて非表示",
};
