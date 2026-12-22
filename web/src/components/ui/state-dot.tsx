/**
 * 接続の状態の点。応答あり＝緑、遅い＝琥珀、止まっている＝danger。色だけに頼らず、必ず文字を隣に添える。
 * サーバー・クライアントのどちらからも使えるよう hook を使わない。
 */
import { cn } from "@/lib/utils";

const TONE = { ok: "bg-ok", slow: "bg-warn", down: "bg-danger" } as const;

/** halo: 接続中を示す淡い輪（一覧の中だけ。入力欄の札のように控えめにする所では付けない） */
export function StateDot({ state, halo = true }: { state: keyof typeof TONE; halo?: boolean }) {
  return (
    <span
      aria-hidden
      className={cn(
        "inline-block h-2 w-2 shrink-0 rounded-full",
        TONE[state],
        state === "ok" && halo && "shadow-[0_0_0_3px_color-mix(in_srgb,var(--ok)_22%,transparent)]",
      )}
    />
  );
}
