/** 2 つの版の変更点（specs/057 R11）。章ごとに文の中の違いへ印を付ける。 */
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import type { ChangesOut } from "@/lib/library/api";
import { changeHeading, tidySegments, type ChangeRowData } from "@/lib/revisions";
import { cn } from "@/lib/utils";
import { t } from "@/i18n";
import { interpolate } from "@/i18n/interpolate";

/** 変わった 1 文。消えた所は取り消し線、増えた所は地を敷く。 */
export function ChangeRow({ row, className }: { row: ChangeRowData; className?: string }) {
  const label = row.kind === "added" ? t.revisions.rowAdded : row.kind === "removed" ? t.revisions.rowRemoved : null;
  return (
    <p className={cn("m-0 [overflow-wrap:anywhere]", className)}>
      {label && <span className="sr-only">{label}: </span>}
      {tidySegments(row.segments).map((s, i) =>
        s.op === "same" ? (
          <span key={i}>{s.text}</span>
        ) : s.op === "del" ? (
          <del key={i} className="text-muted decoration-danger decoration-1">
            {s.text}
          </del>
        ) : (
          <ins key={i} className="rounded-[3px] bg-accent-soft px-0.5 font-medium text-fg no-underline">
            {s.text}
          </ins>
        ),
      )}
    </p>
  );
}

export function Changes({ changes: c }: { changes: ChangesOut }) {
  if (c.sections.length === 0) return <p className="m-0 py-8 text-center text-body text-muted">{t.revisions.changesNone}</p>;
  return (
    <section>
        <div className="flex flex-col gap-2.5">
          {c.sections.map((s, i) => (
            <Card key={i} className="px-4 py-3">
              <div className="mb-1.5 flex items-center gap-2">
                <h4 className="m-0 min-w-0 truncate text-body font-semibold text-fg">{changeHeading(s.heading) || t.revisions.noHeading}</h4>
                {s.kind !== "changed" && <Badge>{s.kind === "added" ? t.revisions.sectionAdded : t.revisions.sectionRemoved}</Badge>}
              </div>
              <div className="flex flex-col gap-1.5 text-body leading-[1.75] text-fg-2">
                {s.rows.map((r, j) => (
                  <ChangeRow key={j} row={r} />
                ))}
              </div>
            </Card>
          ))}
        </div>
        {(c.truncated || c.same_sections > 0) && (
          <p className="m-0 mt-3 text-caption text-muted">
            {c.truncated ? t.revisions.truncated : interpolate(t.revisions.sameSections, { n: c.same_sections })}
          </p>
        )}
    </section>
  );
}
