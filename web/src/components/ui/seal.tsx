/**
 * 印（specs/025 R43）。ブランド印の「右上の引用の四角」を朱色の印にしたもので、根拠（引用）を示す。
 * 番号を入れると引用の印、番号なしは飾り（ブランド印の四角）。サーバーからも使えるよう hook を使わない。
 */
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

export const sealClass = cva(
  "inline-grid shrink-0 place-items-center rounded-[3px] font-mono font-bold leading-none nums",
  {
    variants: {
      size: {
        sm: "h-[15px] min-w-[15px] px-[3px] text-[9.5px]",
        md: "h-[18px] min-w-[18px] px-1 text-[11px]",
      },
      /**
       * solid: 朱の塗りに白い数字（ブランドの印・見本）。
       * soft: 本文・根拠カードの番号（specs/042 R2・R3）。ふだんは淡い朱の地に朱の数字で、
       * 印とカードが連動して光るとき（`data-on`、ui/link-marks）だけ朱の塗りになる。並んでも画面が赤くならない。
       * quiet: 直前と同じ番号（specs/053 R12）。色を付けない。光るときは soft と同じ。
       */
      tone: {
        solid: "bg-accent-fill text-white",
        soft: "bg-accent-soft text-accent transition-colors duration-(--duration-fast) data-[on]:bg-accent-fill data-[on]:text-white",
        quiet: "bg-transparent text-muted transition-colors duration-(--duration-fast) data-[on]:bg-accent-fill data-[on]:text-white",
      },
    },
    defaultVariants: { size: "sm", tone: "solid" },
  },
);

export function Seal({
  n,
  size,
  tone,
  className,
  ...props
}: Omit<React.ComponentProps<"span">, "children"> & VariantProps<typeof sealClass> & { n?: number }) {
  return (
    <span aria-hidden={n === undefined ? true : undefined} className={cn(sealClass({ size, tone }), className)} {...props}>
      {n}
    </span>
  );
}
