"use client";
/**
 * 社内システム（MCP）の呼び出しの中身（specs/036・042 R14）。技術者が確かめられるように、切り替えを使わず 1 つの流れで出す:
 * 呼び出しの式 → 時間の内訳 → この呼び出しで実行した SQL（用途の一言・句ごとに整形・件数と時間）→ 結果 →（畳んで）MCP の要求・応答とモデルに渡した文。
 */
import type { Dictionary } from "@/i18n/dictionary";
import { interpolate } from "@/i18n/interpolate";
import { callFromStep, callSignature, mcpRequest, mcpResponse, queryTabLabel, timing, type SystemCall, type SystemQuery } from "@/lib/chat/system-call";
import { formatSql, sqlPurpose } from "@/lib/chat/sql-format";
import type { ToolCall } from "@/lib/types";
import { cn, formatMs } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { CodeBlock } from "@/components/ui/code-block";
import { recordFromOutput, SystemRecordView } from "./system-record";
import { KeyValueGrid, boxCls, sectionLabelCls } from "./shared";

/** `erp.list_suppliers(term="S-42")` を等幅で。サーバ名は淡く、ツール名を主に */
function Signature({ call, t }: { call: SystemCall; t: Dictionary }) {
  const sig = callSignature(call.server, call.tool, call.args);
  const args = sig.slice(call.server.length + call.tool.length + 2, -1);
  return (
    <CodeBlock code={sig} label="call" copyLabel={t.chat.copy} copiedLabel={t.chat.copied}>
      <span className="text-muted">{call.server}.</span>
      <span className="font-semibold text-fg">{call.tool}</span>
      <span className="text-muted">(</span>
      <span className="text-fg-2">{args}</span>
      <span className="text-muted">)</span>
    </CodeBlock>
  );
}

/** 往復の時間を、サーバの中と通信・整形に分けた細い帯と、キャッシュ・ERP の利用者などの札 */
function Timing({ call, t }: { call: SystemCall; t: Dictionary }) {
  const tm = timing(call);
  const chips: React.ReactNode[] = [];
  if (call.cached) chips.push(<Badge key="c" tone="outline">{t.chat.callCached}</Badge>);
  if (call.erpUser) chips.push(<Badge key="u" mono={false} tone="neutral">{interpolate(t.chat.callErpUser, { user: call.erpUser })}</Badge>);
  if (call.traceId) chips.push(<span key="t" className="font-mono text-mini text-muted-2">{interpolate(t.chat.callTrace, { id: call.traceId })}</span>);
  if (!tm && chips.length === 0) return null;
  return (
    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5 text-caption tabular-nums text-muted">
      {tm && (
        <>
          <span className="font-mono text-fg-2">{interpolate(t.chat.callRtt, { ms: formatMs(tm.total) })}</span>
          <span aria-hidden className="flex h-1 w-24 overflow-hidden rounded-full bg-divider">
            <span className="h-full bg-fg-2" style={{ width: `${tm.total ? (tm.server / tm.total) * 100 : 0}%` }} />
          </span>
          {call.serverMs != null && (
            <span className="flex items-center gap-1 font-mono">
              <span aria-hidden className="inline-block h-1.5 w-1.5 rounded-full bg-fg-2" />
              {interpolate(t.chat.callServer, { ms: formatMs(tm.server) })}
              <span aria-hidden className="ml-1.5 inline-block h-1.5 w-1.5 rounded-full bg-divider-strong" />
              {interpolate(t.chat.callRest, { ms: formatMs(tm.rest) })}
            </span>
          )}
        </>
      )}
      {chips}
    </div>
  );
}

/** 何をしている文か: 社内システムが返した用途を優先し、無ければ SQL から推し量る */
export function queryPurpose(q: SystemQuery): string | null {
  return q.purpose ?? (q.lang === "sql" ? sqlPurpose(q.text) : null);
}

function Queries({ call, t }: { call: SystemCall; t: Dictionary }) {
  if (call.cached) return <div className={cn(boxCls, "text-muted")}>{t.chat.callCachedNote}</div>;
  if (call.queries.length === 0) return <div className="text-caption text-muted">{t.chat.callNoQueries}</div>;
  return (
    <ol className="m-0 flex list-none flex-col gap-2.5 p-0">
      {call.queries.map((q, i) => {
        const meta = [q.rows != null ? interpolate(t.chat.callRows, { n: String(q.rows) }) : null, q.ms != null ? formatMs(q.ms) : null].filter(Boolean);
        const purpose = queryPurpose(q);
        return (
          <li key={i} className="flex min-w-0 flex-col gap-1">
            <div className="flex min-w-0 items-baseline gap-2 text-caption">
              <span className="shrink-0 font-mono tabular-nums text-muted-2">#{i + 1}</span>
              <span className="min-w-0 flex-1 truncate text-fg-2">{purpose ?? t.chat.callLang[q.lang] ?? q.lang}</span>
              {meta.length > 0 && <span className="shrink-0 font-mono tabular-nums text-muted">{meta.join(" · ")}</span>}
            </div>
            <CodeBlock
              code={q.lang === "sql" ? formatSql(q.text) : q.text}
              lang={q.lang}
              label={t.chat.callLang[q.lang] ?? q.lang}
              copyLabel={t.chat.copy}
              copiedLabel={t.chat.copied}
              maxHeight={220}
            />
          </li>
        );
      })}
      {call.queriesDropped > 0 && <li className="text-caption text-muted">{interpolate(t.chat.callDropped, { n: String(call.queriesDropped) })}</li>}
    </ol>
  );
}

export function SystemCallView({ step, t }: { step: ToolCall; t: Dictionary }) {
  const call = callFromStep(step);
  const output = step.output ?? {};
  const record = recordFromOutput(output);
  if (!call) {
    // 何も分からない古い記録: 今までどおり引数と結果
    const args = Object.entries(step.input).filter(([, v]) => v !== "" && v != null);
    return (
      <div className="space-y-2">
        {args.length > 0 && <KeyValueGrid rows={args.map(([k, v]) => ({ k, v: String(v) }))} />}
        {record && <SystemRecordView record={record} t={t} />}
      </div>
    );
  }
  const kind = queryTabLabel(call.queries, t.chat.callLang, t.chat.callTabs.queries);

  return (
    <div className="flex min-w-0 flex-col gap-3">
      <div className="flex flex-col gap-1.5">
        <Signature call={call} t={t} />
        <Timing call={call} t={t} />
      </div>
      <section>
        <div className={sectionLabelCls}>{interpolate(t.chat.callQueriesHeading, { kind, n: String(call.queries.length) })}</div>
        <Queries call={call} t={t} />
      </section>
      <section>
        <div className={sectionLabelCls}>{t.chat.callResultHeading}</div>
        {record ? (
          // ツールと引数は上の式に出したので重ねない
          <SystemRecordView record={{ ...record, tool: undefined, args: undefined }} t={t} />
        ) : (
          <div className={cn(boxCls, "whitespace-pre-wrap break-words")}>{call.modelText ?? "—"}</div>
        )}
      </section>
      <details className="group/tech">
        <summary className="cursor-pointer list-none text-caption text-muted outline-none hover:text-fg-2 focus-visible:ring-2 focus-visible:ring-accent/50 [&::-webkit-details-marker]:hidden">
          <span className="mr-1 inline-block transition-transform group-open/tech:rotate-90">›</span>
          {t.chat.callTech}
        </summary>
        <div className="mt-2 flex flex-col gap-2">
          <CodeBlock
            code={JSON.stringify(mcpRequest(call), null, 2)}
            label={t.chat.callRequest}
            copyLabel={t.chat.copy}
            copiedLabel={t.chat.copied}
            maxHeight={200}
          />
          <CodeBlock
            code={JSON.stringify(mcpResponse(output), null, 2)}
            label={t.chat.callResponse}
            copyLabel={t.chat.copy}
            copiedLabel={t.chat.copied}
            maxHeight={260}
          />
          {call.modelText && (
            <>
              <CodeBlock code={call.modelText} label={t.chat.callModelText} copyLabel={t.chat.copy} copiedLabel={t.chat.copied} maxHeight={300} />
              <div className="text-caption text-muted">{t.chat.callModelNote}</div>
            </>
          )}
        </div>
      </details>
    </div>
  );
}
