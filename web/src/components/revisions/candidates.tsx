"use client";

/** ファイル名から見つけた改訂の候補（specs/057 R4・R5）。ナレッジベースの一覧の上に出す。登録は人が確かめてから。 */
import { useEffect, useState } from "react";
import { useToast } from "@/components/feedback/toast-provider";
import { Icon } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { libraryApi, type RevisionCandidate } from "@/lib/library/api";
import { t } from "@/i18n";
import { interpolate } from "@/i18n/interpolate";

const SHOWN = 3;

export function RevisionCandidates({
  kbId,
  refreshKey,
  onReview,
}: {
  kbId: string;
  /** 文書の数や版の関係が変わったら取り直す */
  refreshKey: string;
  onReview: (c: RevisionCandidate) => void;
}) {
  const push = useToast();
  const [state, setState] = useState<{ kbId: string; items: RevisionCandidate[] } | null>(null);
  useEffect(() => {
    let alive = true;
    libraryApi.revisionCandidates(kbId).then(
      (items) => alive && setState({ kbId, items }),
      () => undefined, // 候補は補助なので、取れなければ何も出さない
    );
    return () => {
      alive = false;
    };
  }, [kbId, refreshKey]);
  const items = state?.kbId === kbId ? state.items : [];
  if (items.length === 0) return null;
  const dismiss = async (c: RevisionCandidate) => {
    try {
      await libraryApi.notRevision(c.new.id);
      setState((s) => s && { ...s, items: s.items.filter((x) => x.new.id !== c.new.id) });
    } catch {
      push(t.revisions.dismissFailed, "error");
    }
  };
  return (
    <section aria-label={t.revisions.candidatesTitle} className="mb-3 card px-4 py-3">
      <h3 className="m-0 mb-1 flex items-center gap-2 text-body font-semibold text-fg">
        <Icon name="layers" size={14} className="text-muted" />
        {t.revisions.candidatesTitle}
      </h3>
      <ul className="m-0 list-none p-0">
        {items.slice(0, SHOWN).map((c) => (
          <li key={c.new.id} className="flex items-center gap-2 border-b-[0.5px] border-divider py-2 last:border-b-0 last:pb-0 max-md:flex-wrap">
            <span className="flex min-w-0 flex-1 items-center gap-1.5 text-footnote text-fg-2 max-md:basis-full max-md:flex-wrap">
              <span className="min-w-0 truncate" title={c.old.filename}>
                {c.old.filename}
              </span>
              <Icon name="chevronRight" size={11} className="shrink-0 text-muted-2" />
              <span className="min-w-0 truncate font-medium text-fg" title={c.new.filename}>
                {c.new.filename}
              </span>
            </span>
            <Button variant="ghost" size="sm" onClick={() => void dismiss(c)} className="text-muted">
              {t.revisions.candidateDismiss}
            </Button>
            <Button variant="secondary" size="sm" onClick={() => onReview(c)}>
              {t.revisions.candidateReview}
            </Button>
          </li>
        ))}
      </ul>
      {items.length > SHOWN && (
        <p className="m-0 mt-2 nums text-caption text-muted">{interpolate(t.revisions.candidatesMore, { n: items.length - SHOWN })}</p>
      )}
    </section>
  );
}
