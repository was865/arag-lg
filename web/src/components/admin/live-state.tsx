import { t } from "@/i18n";
import { StateDot } from "@/components/ui/state-dot";
import type { SystemStatus } from "@/lib/chat/api";
import { cn } from "@/lib/utils";

const TEXT = { ok: "text-fg-2", slow: "text-warn", down: "text-danger" } as const;

/** 社内システムの今の接続の状態（点と文字。点と言葉は会話の札と同じもの） */
export function LiveState({ system }: { system: SystemStatus }) {
  return (
    <span className={cn("nums inline-flex items-center gap-2 text-footnote", TEXT[system.state])} title={system.reason ?? undefined}>
      <StateDot state={system.state} />
      {t.chat.systemsState[system.state]}
      {system.state !== "down" && <span className="text-caption text-muted">{system.ms} ms</span>}
    </span>
  );
}
