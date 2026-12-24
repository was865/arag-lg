"use client";

/** 改訂版として登録するダイアログ（specs/057 R1・R3）。前の版を選び、変更点と古い版を引用した回答の数を見てから登録する。 */
import { useEffect, useState } from "react";
import { useToast } from "@/components/feedback/toast-provider";
import { Icon } from "@/components/icons";
import { Changes } from "@/components/revisions/changes";
import { useChanges } from "@/components/revisions/use-changes";
import { Button } from "@/components/ui/button";
import { Empty, ErrorText } from "@/components/ui/data-list";
import { Dialog, DialogBody, DialogContent, DialogFooter } from "@/components/ui/dialog";
import { FileTile } from "@/components/ui/file-tile";
import { SearchField } from "@/components/ui/input";
import { ListSkeleton } from "@/components/ui/skeleton";
import { ApiError } from "@/lib/chat/api";
import { libraryApi, type DocumentOut } from "@/lib/library/api";
import { formatDate } from "@/lib/library/view";
import { t } from "@/i18n";
import { interpolate } from "@/i18n/interpolate";

export interface DocRef {
  id: string;
  filename: string;
}

export function ReviseDialog({
  doc,
  previous = null,
  kbId,
  onDone,
  onCancel,
}: {
  /** 改訂版（新しい側） */
  doc: DocRef;
  /** 前の版。無ければ選ばせる */
  previous?: DocRef | null;
  kbId: string;
  onDone: () => void;
  onCancel: () => void;
}) {
  const [pair, setPair] = useState<{ old: DocRef; next: DocRef } | null>(previous ? { old: previous, next: doc } : null);
  return (
    <Dialog open onOpenChange={(o) => !o && onCancel()}>
      {pair ? (
        <Confirm {...pair} onSwap={() => setPair({ old: pair.next, next: pair.old })} onDone={onDone} onCancel={onCancel} />
      ) : (
        <Pick doc={doc} kbId={kbId} onPick={(old) => setPair({ old, next: doc })} />
      )}
    </Dialog>
  );
}

function Pick({ doc, kbId, onPick }: { doc: DocRef; kbId: string; onPick: (d: DocumentOut) => void }) {
  const [query, setQuery] = useState("");
  const [docs, setDocs] = useState<DocumentOut[] | null>(null);
  useEffect(() => {
    let alive = true;
    const timer = window.setTimeout(
      () =>
        libraryApi.documents({ kbId, q: query.trim(), status: "ready", limit: 50 }).then(
          (p) => alive && setDocs(p.items),
          () => alive && setDocs([]),
        ),
      query ? 250 : 0,
    );
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [kbId, query]);
  // すでに改訂版のある文書と自分自身は選べない（API も断る）
  const options = docs?.filter((d) => d.id !== doc.id && !d.next);
  return (
    <DialogContent title={t.revisions.pickTitle} description={interpolate(t.revisions.pickHint, { name: doc.filename })} size="lg">
      <div className="px-5 pb-2">
        <SearchField value={query} onChange={(e) => setQuery(e.target.value)} onClear={() => setQuery("")} placeholder={t.revisions.pickSearch} className="w-full" />
      </div>
      <DialogBody className="min-h-[260px] px-3">
        {!options ? (
          <ListSkeleton rows={5} />
        ) : options.length === 0 ? (
          <Empty>{t.revisions.pickEmpty}</Empty>
        ) : (
          options.map((d) => (
            <button
              key={d.id}
              type="button"
              onClick={() => onPick(d)}
              className="flex w-full items-center gap-2.5 rounded-control px-2 py-2 text-left text-body text-fg outline-none hover:bg-divider focus-visible:ring-2 focus-visible:ring-accent/50"
            >
              <FileTile filename={d.filename} />
              <span className="min-w-0 flex-1 truncate" title={d.filename}>
                {d.filename}
              </span>
              <span className="shrink-0 nums text-caption text-muted">{formatDate(d.created_at)}</span>
            </button>
          ))
        )}
      </DialogBody>
    </DialogContent>
  );
}

function Confirm({ old, next, onSwap, onDone, onCancel }: { old: DocRef; next: DocRef; onSwap: () => void; onDone: () => void; onCancel: () => void }) {
  const push = useToast();
  const [busy, setBusy] = useState(false);
  const result = useChanges(next.id, old.id);
  const changes = result && "data" in result ? result.data : null;
  const register = async () => {
    setBusy(true);
    try {
      await libraryApi.setPrevious(next.id, old.id);
      push(interpolate(t.revisions.registered, { name: next.filename }), "success");
      onDone();
    } catch (e) {
      push(e instanceof ApiError ? e.message : t.revisions.registerFailed, "error");
      setBusy(false);
    }
  };
  return (
    <DialogContent title={t.revisions.confirmTitle} description={t.revisions.confirmHint} size="xl">
      <div className="mx-5 mb-3 flex items-center gap-3 card-sunken px-3.5 py-2.5 max-md:gap-2">
        <dl className="m-0 grid min-w-0 flex-1 grid-cols-[auto_minmax(0,1fr)] gap-x-2.5 gap-y-1 text-body">
          {(
            [
              [t.revisions.older, old],
              [t.revisions.newer, next],
            ] as const
          ).map(([label, d]) => (
            <div key={label} className="contents">
              <dt className="text-muted">{label}</dt>
              <dd className="m-0 truncate font-medium text-fg" title={d.filename}>
                {d.filename}
              </dd>
            </div>
          ))}
        </dl>
        <Button variant="ghost" size="sm" onClick={onSwap} disabled={busy}>
          <Icon name="refresh" size={12} />
          {t.revisions.swap}
        </Button>
      </div>
      <DialogBody className="min-h-[220px]">
        {!result ? <ListSkeleton rows={4} /> : changes ? <Changes changes={changes} /> : <ErrorText>{"error" in result ? result.error : ""}</ErrorText>}
      </DialogBody>
      <div className="flex items-center gap-4 border-t-[0.5px] border-divider pl-5 max-md:flex-col max-md:items-stretch max-md:gap-0 max-md:pl-0">
        <p aria-live="polite" className="m-0 min-w-0 flex-1 py-3 text-footnote text-muted max-md:px-5 max-md:pb-0">
          {changes &&
            (changes.answers === 0
              ? t.revisions.impactNone
              : interpolate(t.revisions.impact, { answers: changes.answers }))}
        </p>
        <DialogFooter className="pt-3">
          <Button variant="ghost" onClick={onCancel}>
            {t.common.cancel}
          </Button>
          <Button variant="primary" disabled={busy || !changes} onClick={() => void register()}>
            {t.revisions.confirm}
          </Button>
        </DialogFooter>
      </div>
    </DialogContent>
  );
}
