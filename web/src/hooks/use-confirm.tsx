"use client";

import { useCallback, useState } from "react";
import { ConfirmModal, type ConfirmModalProps } from "@/components/modals/confirm-modal";

export type ConfirmOptions = Omit<ConfirmModalProps, "open" | "onConfirm" | "onCancel">;

/** モーダル確認ダイアログを Promise ベースで呼び出す。
 *
 *   const { confirm, dialog } = useConfirm();
 *   if (!(await confirm({ title: "削除しますか？", tone: "danger" }))) return;
 *
 * 呼び出し側は JSX 内で `{dialog}` を一度だけレンダリングする。 */
export function useConfirm() {
  // 閉じる動きの間も文言を出し続けるため、中身は残したまま open だけを下ろす（specs/025 R54）
  const [state, setState] = useState<{
    open: boolean;
    options: ConfirmOptions;
    resolve: (v: boolean) => void;
  } | null>(null);

  const confirm = useCallback(
    (options: ConfirmOptions) =>
      new Promise<boolean>((resolve) => {
        setState({ open: true, options, resolve });
      }),
    [],
  );

  const close = () => setState((s) => s && { ...s, open: false });

  const dialog = state ? (
    <ConfirmModal
      {...state.options}
      open={state.open}
      onConfirm={() => {
        state.resolve(true);
        close();
      }}
      onCancel={() => {
        state.resolve(false);
        close();
      }}
    />
  ) : null;

  return { confirm, dialog };
}
