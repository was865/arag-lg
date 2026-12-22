"use client";

/** 管理コンソールの概要（specs/051 R6〜R8）。対応が必要なことを先に、続けて利用状況（specs/012）。 */
import Link from "next/link";
import createClient from "openapi-fetch";
import { useEffect, useState, type ReactNode } from "react";
import { useAdminStatus } from "@/components/admin/admin-status";
import { ChartLegend, DailyChart } from "@/components/admin/daily-chart";
import { ErrorText, Section } from "@/components/ui/data-list";
import { Icon } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { Segmented } from "@/components/ui/segmented";
import { ListSkeleton, Skeleton } from "@/components/ui/skeleton";
import type { components, paths } from "@/lib/api/schema";
import { compact, formatDuration, formatRate, PERIODS, reasonLabel, tagLabel, type Period } from "@/lib/admin/analytics";
import { attentionItems, statusLoading, unknownSources, usageSentence } from "@/lib/admin/overview";
import { cn } from "@/lib/utils";

type Data = components["schemas"]["AnalyticsOut"];
const client = createClient<paths>({ baseUrl: "/api" });

const dateTimeFmt = new Intl.DateTimeFormat("ja-JP", {
  month: "numeric",
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});

export function OverviewView() {
  return (
    <div className="flex flex-col gap-12">
      <Attention />
      <Usage />
    </div>
  );
}

function Attention() {
  const { status } = useAdminStatus();
  const items = attentionItems(status);
  const unknown = unknownSources(status);
  const loading = statusLoading(status);
  return (
    <section aria-label="対応が必要なこと" aria-busy={loading}>
      {items.length > 0 && (
        <ul className="m-0 list-none border-t-[0.5px] border-divider-strong p-0">
          {items.map((i) => (
            <li key={i.key}>
              <Link
                href={i.href}
                className="group flex items-center gap-3 border-b-[0.5px] border-divider px-2 py-3 no-underline outline-none transition-colors duration-(--duration-fast) hover:bg-surface-2 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent/50"
              >
                <span className="shrink-0 text-danger">
                  <Icon name="alert" size={15} />
                </span>
                <span className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-3">
                  <span className="text-body font-medium text-fg">{i.text}</span>
                  {i.detail && <span className="min-w-0 text-footnote text-muted">{i.detail}</span>}
                </span>
                <span className="shrink-0 text-muted-2 group-hover:text-fg">
                  <Icon name="chevronRight" size={13} />
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      {items.length === 0 && loading && <Skeleton className="h-4 w-56" />}
      {items.length === 0 && !loading && unknown.length === 0 && (
        <p className="m-0 flex items-center gap-2 text-body text-fg-2">
          <span className="text-ok">
            <Icon name="check" size={14} />
          </span>
          対応が必要なことはありません
        </p>
      )}
      {unknown.length > 0 && (
        <p className="m-0 mt-3 text-footnote text-muted">状態を確かめられませんでした: {unknown.join("、")}</p>
      )}
    </section>
  );
}

function Usage() {
  const [days, setDays] = useState<Period>(30);
  // 期間を変えている間は、前の期間の値を薄くして残す（文の日数は値と同じ期間のものを出す）
  const [got, setGot] = useState<{ days: Period; data: Data } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [table, setTable] = useState(false);

  useEffect(() => {
    let alive = true;
    client.GET("/v1/admin/analytics", { params: { query: { days } } }).then(({ data: d, error: e }) => {
      if (!alive) return;
      if (d) {
        setGot({ days, data: d });
        setError(null);
      } else {
        const msg = (e as { error?: { message?: string } } | undefined)?.error?.message;
        setError(msg ?? "利用状況を取得できませんでした");
      }
    });
    return () => {
      alive = false;
    };
  }, [days]);

  const data = got?.data;
  const t = data?.totals;
  return (
    <section aria-label="利用状況" className="flex flex-col">
      <div className="flex flex-wrap items-start justify-between gap-x-8 gap-y-4">
        {t && got ? (
          <p className="m-0 min-w-0 flex-1 font-display text-hero font-bold text-fg max-tablet:basis-full max-tablet:text-display">
            {usageSentence(got.days, t).map((phrase) => (
              <span key={phrase} className="inline-block">
                {phrase}
              </span>
            ))}
          </p>
        ) : (
          <Skeleton className="h-9 w-[380px] max-w-full" />
        )}
        <Segmented
          label="期間"
          size="md"
          value={String(days)}
          options={PERIODS.map((p) => [String(p), `${p} 日`] as const)}
          onChange={(v) => setDays(Number(v) as Period)}
          className="shrink-0"
        />
      </div>
      {error && <ErrorText>{error}</ErrorText>}
      {!data && !error && <ListSkeleton rows={4} className="mt-8" />}
      {data && t && got && (
        <div className={cn("transition-opacity duration-(--duration-fast)", got.days !== days && !error && "opacity-50")}>
          <dl className="m-0 mt-5 flex flex-wrap gap-x-10 gap-y-3">
            <Fact label="利用した人" value={`${compact(t.users)} 人`} />
            <Fact label="回答までの時間（中央値）" value={formatDuration(t.median_duration_ms)} />
            <Fact label="入力トークン" value={compact(t.tokens_in)} />
            <Fact label="出力トークン" value={compact(t.tokens_out)} />
          </dl>

          <Section
            title="日ごとの質問"
            className="mt-10"
            action={
              <div className="flex items-center gap-3">
                <ChartLegend />
                <Button variant="ghost" size="sm" onClick={() => setTable((x) => !x)}>
                  {table ? "グラフで見る" : "表で見る"}
                </Button>
              </div>
            }
          >
            {table ? <DailyTable rows={data.daily} /> : <DailyChart data={data.daily} />}
            <p className="m-0 mt-2 text-caption text-muted">日付は UTC で区切り、完了または中断された質問を数えています。</p>
          </Section>

          <div className="mt-12 grid grid-cols-2 gap-x-12 gap-y-12 max-lg:grid-cols-1">
            <Section title="回答できなかった質問">
              {data.no_answer_reasons.length === 0 ? (
                <Quiet>この期間に回答できなかった質問はありません。</Quiet>
              ) : (
                <>
                  <Bars items={data.no_answer_reasons.map((r) => ({ label: reasonLabel(r.reason), value: r.count }))} />
                  <h3 className="m-0 mb-1.5 mt-6 text-footnote font-medium text-muted">最近の質問</h3>
                  <ul className="m-0 list-none p-0">
                    {data.recent_gaps.slice(0, 8).map((g, i) => (
                      <li key={`${g.created_at}-${i}`} className="border-t-[0.5px] border-divider py-2">
                        <span className="block break-words text-footnote text-fg">{g.query}</span>
                        <span className="nums mt-0.5 flex gap-3 text-caption text-muted">
                          <span>{dateTimeFmt.format(new Date(g.created_at))}</span>
                          <span>{reasonLabel(g.reason)}</span>
                        </span>
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </Section>
            <div className="flex min-w-0 flex-col gap-12">
              <Section title="よく引用された文書">
                {data.top_documents.length === 0 ? (
                  <Quiet>この期間に引用された文書はありません。</Quiet>
                ) : (
                  <TopDocuments rows={data.top_documents} />
                )}
              </Section>
              <Section title="回答への評価">
                <Ratings feedback={data.feedback} />
              </Section>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-caption text-muted">{label}</dt>
      <dd className="nums m-0 text-headline font-semibold text-fg">{value}</dd>
    </div>
  );
}

function DailyTable({ rows }: { rows: Data["daily"] }) {
  return (
    <div className="max-h-[260px] overflow-y-auto">
      <table className="nums w-full border-collapse text-footnote">
        <thead className="sticky top-0 bg-bg text-left text-caption text-muted">
          <tr>
            <th className="py-1.5 font-medium">日付</th>
            <th className="py-1.5 text-right font-medium">質問</th>
            <th className="py-1.5 text-right font-medium">回答なし</th>
          </tr>
        </thead>
        <tbody>
          {[...rows].reverse().map((p) => (
            <tr key={p.date} className="border-t-[0.5px] border-divider">
              <td className="py-1.5 text-fg-2">{p.date}</td>
              <td className="py-1.5 text-right text-fg">{p.questions}</td>
              <td className="py-1.5 text-right text-fg">{p.no_answer}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function TopDocuments({ rows }: { rows: Data["top_documents"] }) {
  return (
    <table className="nums w-full border-collapse text-footnote">
      <thead className="text-left text-caption text-muted">
        <tr>
          <th className="pb-1.5 font-medium">文書</th>
          <th className="w-[64px] pb-1.5 text-right font-medium">引用</th>
          <th className="w-[64px] pb-1.5 text-right font-medium">回答</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((doc) => (
          <tr key={doc.title} className="border-t-[0.5px] border-divider">
            <td className="max-w-0 truncate py-2 pr-3 text-fg" title={doc.title}>
              {doc.title}
            </td>
            <td className="py-2 text-right text-fg">{doc.citations}</td>
            <td className="py-2 text-right text-fg-2">{doc.answers}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function Ratings({ feedback }: { feedback: Data["feedback"] }) {
  const total = feedback.up + feedback.down;
  if (total === 0) return <Quiet>この期間の評価はまだありません。</Quiet>;
  return (
    <>
      <p className="nums m-0 text-body text-fg">
        {total} 件のうち「良い」が {feedback.up} 件（{formatRate(feedback.up / total)}）、「良くない」が {feedback.down} 件です。
      </p>
      {feedback.top_down_tags.length > 0 && (
        <>
          <h3 className="m-0 mb-2 mt-5 text-footnote font-medium text-muted">良くない理由</h3>
          <Bars items={feedback.top_down_tags.map((x) => ({ label: tagLabel(x.tag), value: x.count }))} />
        </>
      )}
    </>
  );
}

/** 横棒の一覧（単一系列なので凡例は不要）。 */
function Bars({ items }: { items: { label: string; value: number }[] }) {
  const max = Math.max(1, ...items.map((i) => i.value));
  return (
    <ul className="m-0 flex list-none flex-col gap-2 p-0">
      {items.map((i) => (
        <li key={i.label} className="grid grid-cols-[132px_minmax(0,1fr)_40px] items-center gap-3 text-footnote">
          <span className="truncate text-fg-2">{i.label}</span>
          <span className="h-2">
            <span className="block h-full rounded-r-[4px] bg-chart-1" style={{ width: `${(i.value / max) * 100}%`, minWidth: 2 }} />
          </span>
          <span className="nums text-right text-fg">{i.value}</span>
        </li>
      ))}
    </ul>
  );
}

function Quiet({ children }: { children: ReactNode }) {
  return <p className="m-0 text-footnote text-muted">{children}</p>;
}
