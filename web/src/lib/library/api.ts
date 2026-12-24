/** 文書ライブラリの API（中継 /api/v1 経由）。型は OpenAPI から生成したもの。 */
import createClient from "openapi-fetch";
import type { components, paths } from "@/lib/api/schema";
import { ApiError } from "@/lib/chat/api";
import { t } from "@/i18n";

type S = components["schemas"];
export type DocumentOut = S["DocumentOut"];
export type TrashItem = S["TrashItem"];
export type UploadResult = S["UploadResult"];
export type FolderOut = S["FolderOut"];
export type OutlineSection = S["OutlineSection"];
export type SectionOut = S["SectionOut"];
export type DocumentOverview = S["DocumentOverview"];
export type ChangesOut = S["ChangesOut"];
export type RevisionCandidate = S["CandidateOut"];

const client = createClient<paths>({ baseUrl: "/api" });

function fail(status: number, error: unknown): never {
  const e = (error as { error?: { code?: string; message?: string } } | undefined)?.error;
  throw new ApiError(status, e?.code ?? "unknown", e?.message ?? t.library.networkRetry);
}

export interface DocumentQuery {
  kbId: string | null;
  /** フォルダの中だけ。null ならルート直下だけ（root_only）、undefined なら KB 全体。 */
  folderId?: string | null;
  status?: string | null;
  /** ファイル名の部分一致。 */
  q?: string | null;
  cursor?: string | null;
  limit?: number;
}

export const libraryApi = {
  async documents(q: DocumentQuery) {
    const { data, error, response } = await client.GET("/v1/documents", {
      params: {
        query: {
          kb_id: q.kbId ?? undefined,
          folder_id: q.folderId ?? undefined,
          root_only: q.folderId === null ? true : undefined,
          status: q.status ?? undefined,
          q: q.q || undefined,
          cursor: q.cursor ?? undefined,
          limit: q.limit ?? 50,
        },
      },
    });
    if (!data) fail(response.status, error);
    return data;
  },
  /** 概要（形式の内訳・最近の追加・失敗・よく引用される文書。specs/023）。 */
  async overview(kbId: string | null) {
    const { data, error, response } = await client.GET("/v1/documents/overview", {
      params: { query: { kb_id: kbId ?? undefined } },
    });
    if (!data) fail(response.status, error);
    return data;
  },
  async stats(kbId: string | null) {
    const { data, error, response } = await client.GET("/v1/documents/stats", {
      params: { query: { kb_id: kbId ?? undefined } },
    });
    if (!data) fail(response.status, error);
    return data;
  },
  async rename(id: string, filename: string) {
    const { data, error, response } = await client.PATCH("/v1/documents/{doc_id}", {
      params: { path: { doc_id: id } },
      body: { filename },
    });
    if (!data) fail(response.status, error);
    return data;
  },
  async remove(id: string) {
    const { error, response } = await client.DELETE("/v1/documents/{doc_id}", { params: { path: { doc_id: id } } });
    if (!response.ok) fail(response.status, error);
  },
  async restore(item: Pick<TrashItem, "kind" | "id">) {
    const res =
      item.kind === "document"
        ? await client.POST("/v1/documents/{doc_id}/restore", { params: { path: { doc_id: item.id } } })
        : item.kind === "folder"
          ? await client.POST("/v1/folders/{folder_id}/restore", { params: { path: { folder_id: item.id } } })
          : await client.POST("/v1/kbs/{kb_id}/restore", { params: { path: { kb_id: item.id } } });
    if (!res.response.ok) fail(res.response.status, res.error);
  },
  async purge(item: { kind: string; id: string }) {
    const { error, response } =
      item.kind === "folder"
        ? await client.DELETE("/v1/folders/{folder_id}/purge", { params: { path: { folder_id: item.id } } })
        : await client.DELETE("/v1/documents/{doc_id}/purge", { params: { path: { doc_id: item.id } } });
    if (!response.ok) fail(response.status, error);
  },
  async trash() {
    const { data, error, response } = await client.GET("/v1/trash");
    if (!data) fail(response.status, error);
    return data;
  },
  async folders(kbId: string) {
    const { data, error, response } = await client.GET("/v1/kbs/{kb_id}/folders", {
      params: { path: { kb_id: kbId } },
    });
    if (!data) fail(response.status, error);
    return data;
  },
  async createFolder(kbId: string, name: string, parentId: string | null) {
    const { data, error, response } = await client.POST("/v1/kbs/{kb_id}/folders", {
      params: { path: { kb_id: kbId } },
      body: { name, parent_id: parentId },
    });
    if (!data) fail(response.status, error);
    return data;
  },
  async renameFolder(id: string, name: string) {
    const { data, error, response } = await client.PATCH("/v1/folders/{folder_id}", {
      params: { path: { folder_id: id } },
      body: { name },
    });
    if (!data) fail(response.status, error);
    return data;
  },
  async removeFolder(id: string) {
    const { error, response } = await client.DELETE("/v1/folders/{folder_id}", {
      params: { path: { folder_id: id } },
    });
    if (!response.ok) fail(response.status, error);
  },
  /** 文書をフォルダへ移す（folderId = null ならルート直下）。 */
  async moveDocuments(ids: string[], folderId: string | null) {
    const { data, error, response } = await client.POST("/v1/documents/bulk-move", {
      body: { ids, folder_id: folderId },
    });
    if (!data) fail(response.status, error);
    return data;
  },
  async document(id: string) {
    const { data, error, response } = await client.GET("/v1/documents/{doc_id}", { params: { path: { doc_id: id } } });
    if (!data) fail(response.status, error);
    return data;
  },
  async outline(id: string) {
    const { data, error, response } = await client.GET("/v1/documents/{doc_id}/outline", {
      params: { path: { doc_id: id } },
    });
    if (!data) fail(response.status, error);
    return data;
  },
  /** 解析の記録（specs/030）。記録の無い古い文書は null。 */
  async parseReport(id: string) {
    const { data, error, response } = await client.GET("/v1/documents/{doc_id}/parse-report", {
      params: { path: { doc_id: id } },
    });
    if (response.status === 404) return null;
    if (!data) fail(response.status, error);
    return data;
  },
  /** チャンクをすべて（500 件ずつ読み足す）。 */
  async allChunks(id: string) {
    const out: S["ChunkOut"][] = [];
    for (let offset = 0; ; offset += 500) {
      const { data, error, response } = await client.GET("/v1/documents/{doc_id}/chunks", {
        params: { path: { doc_id: id }, query: { offset, limit: 500 } },
      });
      if (!data) fail(response.status, error);
      out.push(...data);
      if (data.length < 500) return out;
    }
  },
  /** 章を本文つきで順に（R4: 50 件ずつ）。 */
  /** 引用した箇所（チャンクか章の id）の、原本の上の位置（specs/053） */
  async passage(id: string, itemId: string) {
    const { data, error, response } = await client.GET("/v1/documents/{doc_id}/passages/{item_id}", {
      params: { path: { doc_id: id, item_id: itemId } },
    });
    if (!data) fail(response.status, error);
    return data;
  },
  async sections(id: string, offset: number, limit = 50) {
    const { data, error, response } = await client.GET("/v1/documents/{doc_id}/sections", {
      params: { path: { doc_id: id }, query: { offset, limit } },
    });
    if (!data) fail(response.status, error);
    return data;
  },
  /** まとめてごみ箱へ（1 回 500 件まで。1 件でも書けなければ全体が失敗する）。 */
  async removeDocuments(ids: string[]) {
    const { data, error, response } = await client.POST("/v1/documents/bulk-delete", { body: { ids } });
    if (!data) fail(response.status, error);
    return data;
  },
  /** 2 つの版の変更点（specs/057）。against を省けば登録済みの前の版と比べる。 */
  async changes(id: string, against?: string | null) {
    const { data, error, response } = await client.GET("/v1/documents/{doc_id}/changes", {
      params: { path: { doc_id: id }, query: { against: against ?? undefined } },
    });
    if (!data) fail(response.status, error);
    return data;
  },
  /** id を previousId の改訂版として登録する。 */
  async setPrevious(id: string, previousId: string) {
    const { error, response } = await client.PUT("/v1/documents/{doc_id}/previous", {
      params: { path: { doc_id: id } },
      body: { document_id: previousId },
    });
    if (!response.ok) fail(response.status, error);
  },
  async unsetPrevious(id: string) {
    const { error, response } = await client.DELETE("/v1/documents/{doc_id}/previous", { params: { path: { doc_id: id } } });
    if (!response.ok) fail(response.status, error);
  },
  /** ファイル名から見つけた、登録していない改訂の候補。 */
  async revisionCandidates(kbId: string) {
    const { data, error, response } = await client.GET("/v1/revision-candidates", { params: { query: { kb_id: kbId } } });
    if (!data) fail(response.status, error);
    return data;
  },
  async notRevision(id: string) {
    const { error, response } = await client.POST("/v1/documents/{doc_id}/not-revision", { params: { path: { doc_id: id } } });
    if (!response.ok) fail(response.status, error);
  },
  async retryJob(jobId: string) {
    const { error, response } = await client.POST("/v1/jobs/{job_id}/retry", { params: { path: { job_id: jobId } } });
    if (!response.ok) fail(response.status, error);
  },
};

/** 1 ファイルを送る。fetch では送信の進み具合が取れないので XHR を使う。 */
export function uploadFile(
  kbId: string,
  file: File,
  onProgress: (ratio: number) => void,
  signal?: AbortSignal,
  folderId?: string | null,
): Promise<UploadResult> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", `/api/v1/kbs/${encodeURIComponent(kbId)}/uploads`);
    xhr.responseType = "json";
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onProgress(e.loaded / e.total);
    };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) resolve(xhr.response as UploadResult);
      else {
        const e = (xhr.response as { error?: { code?: string; message?: string } } | null)?.error;
        reject(new ApiError(xhr.status, e?.code ?? "upload_failed", e?.message ?? t.library.uploadFailed));
      }
    };
    xhr.onerror = () => reject(new ApiError(0, "network", t.library.networkFailed));
    xhr.onabort = () => reject(new ApiError(0, "aborted", t.library.uploadCancelled));
    signal?.addEventListener("abort", () => xhr.abort());
    const form = new FormData();
    form.append("files", file, file.name);
    if (folderId) form.append("folder_id", folderId);
    xhr.send(form);
  });
}

export function originalUrl(id: string): string {
  return `/api/v1/documents/${encodeURIComponent(id)}/original`;
}

/** Office の原本を PDF に変換した、表示用のファイル（specs/055） */
export function previewUrl(id: string): string {
  return `/api/v1/documents/${encodeURIComponent(id)}/preview`;
}

export function doclingJsonUrl(id: string): string {
  return `/api/v1/documents/${encodeURIComponent(id)}/docling`;
}

export function jobEventsUrl(jobIds: string[]): string {
  return `/api/v1/jobs/events?ids=${jobIds.map(encodeURIComponent).join(",")}`;
}
