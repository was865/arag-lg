"use client";

// ModelPicker: Composer の「モデル」ボタンから開く、モデル選択のポップオーバー。
// 設定を開かずに、その場で切り替えられる。

import { Popover, PopoverContent, PopoverOption, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import type { ModelOption } from "@/lib/types";
import { destinationView } from "@/lib/chat/destination";
import { useT } from "@/i18n/context";
import { Badge } from "@/components/ui/badge";
import { Icon } from "@/components/icons";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** 錨定先（Composer のモデルボタン）。ポップオーバーはこの上に右揃えで出す */
  children: React.ReactNode;
  models: ModelOption[];
  /** 現在選択中のモデル id。 */
  value: string;
  onChange: (model: ModelOption) => void;
}

export function ModelPicker({ open, onOpenChange, children, models, value, onChange }: Props) {
  const { t } = useT();

  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <PopoverTrigger asChild>{children}</PopoverTrigger>
      <PopoverContent side="top" align="end" title={t.modals.navModel} className="w-[320px]">
        <div className="overflow-y-auto p-1.5">
          {models.map((m) => {
            const active = m.id === value;
            // API キー未設定のモデルは選択不可（理由はツールチップと「未設定」バッジで示す）。
            const unavailable = m.available === false;
            const place = destinationView(m.destination);
            return (
              <PopoverOption
                key={m.id}
                disabled={unavailable}
                title={unavailable ? t.modals.modelUnavailableHint : undefined}
                selected={active}
                icon={<span className={cn("h-1.5 w-1.5 rounded-full", active ? "bg-accent" : "bg-divider-strong")} />}
                label={m.label}
                badge={
                  <>
                    {place && (
                      <Badge tone={m.destination === "external" ? "danger" : "neutral"}>
                        {m.destination === "external" && <Icon name="globe" size={10} />}
                        {place.label}
                      </Badge>
                    )}
                    {m.tags.map((tag) => (
                      <Badge key={tag} tone="outline">{tag}</Badge>
                    ))}
                    {unavailable && <Badge tone="outline">{t.modals.modelUnavailable}</Badge>}
                  </>
                }
                hint={place && <span className="whitespace-normal">{place.hint}</span>}
                onClick={() => {
                  onChange(m);
                  onOpenChange(false);
                }}
              />
            );
          })}
        </div>
      </PopoverContent>
    </Popover>
  );
}
