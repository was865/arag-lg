"use client";
/**
 * 入力欄の「社内システム」の札（specs/033 R19）。この利用者が使える社内システムと、接続の状態を出す。
 * 検索範囲の隣に置く（どこから答えを探すか、の並び）。ふだんは「社内システム 4」とだけ出し、
 * 遅い・止まっているものがあるときだけ「N 件停止」「N 件遅い」を添える（名前は開いた一覧に。specs/042 R4）。押すと 1 件ずつの状態（応答の速さ・確認の時刻）を開く。
 * 状態は runner と api の本当の死活の確認（30 秒）と、回答中の呼び出しで分かった死活から。回答が終わったらすぐ読み直す。
 * 作った動きは出さない。使えるシステムが無ければ何も出さない。
 */
import { useEffect, useState } from "react";
import { composerFold, composerToolBtn } from "@/components/chat/composer-classes";
import { Icon } from "@/components/icons";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useT } from "@/i18n/context";
import { interpolate } from "@/i18n/interpolate";
import { chatApi, type SystemStatus } from "@/lib/chat/api";
import { formatLocalMinute } from "@/lib/datetime";
import { cn } from "@/lib/utils";

const POLL_MS = 30_000;

/** 状態の点。応答あり＝緑、遅い＝琥珀、止まっている＝danger。色だけに頼らず、一覧では文字も添える。
 *  一覧の点には接続中を示す淡い輪を付ける。入力欄の札では輪を付けない（ふだんの状態が欄でいちばん目立たないように）。 */
function Dot({ state, halo = true }: { state: SystemStatus["state"]; halo?: boolean }) {
  return (
    <span
      aria-hidden
      className={cn(
        "inline-block h-2 w-2 shrink-0 rounded-full",
        state === "ok" && "bg-ok",
        state === "ok" && halo && "shadow-[0_0_0_3px_color-mix(in_srgb,var(--ok)_22%,transparent)]",
        state === "slow" && "bg-warn",
        state === "down" && "bg-danger",
      )}
    />
  );
}

export function SystemsChip({ className, running = false }: { className?: string; running?: boolean }) {
  const [systems, setSystems] = useState<SystemStatus[] | null>(null);
  useEffect(() => {
    let alive = true;
    const load = () =>
      chatApi
        .systemsStatus()
        .then((xs) => alive && setSystems(xs))
        .catch(() => alive && setSystems(null));
    void load();
    const id = setInterval(load, POLL_MS);
    return () => {
      alive = false;
      clearInterval(id);
    };
    // 回答が終わったとき（running が false に戻ったとき）も読み直す。呼び出しで止まっていると分かった状態をすぐ出す
  }, [running]);
  return <SystemsChipView systems={systems} className={className} />;
}

/** 札の見た目だけ（状態は渡す）。見本（/dev/ui）でも使う。 */
export function SystemsChipView({ systems, className }: { systems: SystemStatus[] | null; className?: string }) {
  const { t } = useT();
  const [open, setOpen] = useState(false);
  if (!systems || systems.length === 0) return null;
  const down = systems.filter((s) => s.state === "down");
  const slow = systems.filter((s) => s.state === "slow");
  const worst: SystemStatus["state"] = down.length > 0 ? "down" : slow.length > 0 ? "slow" : "ok";
  const names = (xs: SystemStatus[]) => xs.map((s) => s.label).join("・");
  const summary =
    down.length > 0
      ? `${names(down)} ${t.chat.systemsState.down}`
      : slow.length > 0
        ? `${names(slow)} ${t.chat.systemsState.slow}`
        : t.chat.systemsAllOk;
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          className={cn(composerToolBtn, "data-[state=open]:bg-divider data-[state=open]:text-fg", className)}
          title={interpolate(t.chat.systemsTitle, { n: String(systems.length), summary })}
          aria-label={interpolate(t.chat.systemsTitle, { n: String(systems.length), summary })}
          data-testid="systems-chip"
        >
          <Icon name="database" size={13} className={composerFold.narrow} />
          <span className={composerFold.systems}>{t.chat.systemsLabel}</span>
          <Dot state={worst} halo={false} />
          <span className={cn("tabular-nums", down.length > 0 && composerFold.narrow)}>{systems.length}</span>
          {/* 札には数だけ（名前を並べると欄の釣り合いが崩れる。specs/042 R4）。名前は title と開いた一覧に */}
          {down.length > 0 ? (
            <span className="whitespace-nowrap text-danger">{interpolate(t.chat.systemsDownCount, { n: String(down.length) })}</span>
          ) : slow.length > 0 ? (
            <span className={cn("whitespace-nowrap", composerFold.systems)}>{interpolate(t.chat.systemsSlowCount, { n: String(slow.length) })}</span>
          ) : null}
        </button>
      </PopoverTrigger>
      <PopoverContent side="top" align="start" title={t.chat.systemsHeading} className="w-[300px]">
        <ul className="m-0 list-none p-1.5">
          {systems.map((s) => (
            <li key={s.name} className="flex items-center gap-2.5 rounded-control px-2 py-1.5">
              <Dot state={s.state} />
              <span className="min-w-0 flex-1 truncate text-footnote text-fg">{s.label}</span>
              <span
                className={cn(
                  "shrink-0 text-caption tabular-nums",
                  s.state === "down" ? "text-danger" : s.state === "slow" ? "text-warn" : "text-muted",
                )}
              >
                {s.state === "ok" && <span className="sr-only">{t.chat.systemsState.ok}・</span>}
                {s.state === "ok" ? `${s.ms} ms` : s.state === "slow" ? `${t.chat.systemsState.slow}・${s.ms} ms` : t.chat.systemsState.down}
              </span>
            </li>
          ))}
        </ul>
        <div className="border-t-[0.5px] border-divider px-3.5 py-2 text-caption text-muted-2">
          {interpolate(t.chat.systemsNote, { at: formatLocalMinute(systems.map((s) => s.checked_at).sort().at(-1)!) })}
        </div>
      </PopoverContent>
    </Popover>
  );
}
