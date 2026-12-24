"use client";

/** 引用した箇所が改訂で変わった回答（specs/057）。メッセージの ID で引く。知らせは補助なので、取れなければ何も出さない。 */
import { useEffect, useState } from "react";
import { chatApi, type RevisedAnswer } from "@/lib/chat/api";

type ByMessage = Record<string, RevisedAnswer>;
const NONE: ByMessage = {};

/** threadId が null の間は読まない。refreshKey が変わったら読み直す。 */
export function useRevisedAnswers(threadId: string | null, refreshKey: string): ByMessage {
  const [state, setState] = useState<{ threadId: string; items: ByMessage } | null>(null);
  useEffect(() => {
    if (!threadId) return;
    let alive = true;
    chatApi.revisedAnswers(threadId).then(
      (items) => alive && setState({ threadId, items: Object.fromEntries(items.map((r) => [r.message_id, r])) }),
      () => undefined,
    );
    return () => {
      alive = false;
    };
  }, [threadId, refreshKey]);
  return threadId && state?.threadId === threadId ? state.items : NONE;
}
