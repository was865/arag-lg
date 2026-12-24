"use client";

/** 変更点の読み込み。比べる組が変わったら読み直し、前の組の結果は見せない。 */
import { useEffect, useState } from "react";
import { ApiError } from "@/lib/chat/api";
import { libraryApi, type ChangesOut } from "@/lib/library/api";
import { t } from "@/i18n";

type Result = { data: ChangesOut } | { error: string } | null;

export function useChanges(id: string, against: string | null): Result {
  const key = `${id}|${against ?? ""}`;
  const [state, setState] = useState<{ key: string; result: Result } | null>(null);
  useEffect(() => {
    let alive = true;
    libraryApi.changes(id, against).then(
      (data) => alive && setState({ key, result: { data } }),
      (e: unknown) =>
        alive && setState({ key, result: { error: e instanceof ApiError ? e.message : t.revisions.changesLoadFailed } }),
    );
    return () => {
      alive = false;
    };
  }, [id, against, key]);
  return state?.key === key ? state.result : null;
}
