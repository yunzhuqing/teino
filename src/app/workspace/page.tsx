import type { CSSProperties } from "react";
import Link from "next/link";
import { Activity, ArrowUpRight, Coins, KeyRound, Wallet, Zap } from "lucide-react";
import { AnimatedCounter, SuccessRateRing } from "@/components/home-motion";
import { EmptyState, formatCreditAmount, formatMoney, formatNumber } from "@/components/ui";
import {
  CreditGaugeChart,
  CreditStatusPill,
  DailyRequestsChart,
  ProductConsumeChart,
} from "@/components/workspace-charts";
import { WorkspaceEntrance } from "@/components/workspace-entrance";
import { getMyUsage, type UsageBucket } from "@/lib/console";
import { localDate, parseDateRange } from "@/lib/date-range";
import { summarizeDailySeries } from "@/lib/workspace-analytics";
import { buildQuery, FilterBar, firstParam } from "./filters";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

const QUICK_RANGES = [7, 14, 30, 90] as const;
const DAY_MS = 24 * 60 * 60 * 1000;

function presetDates(days: number, now: Date): { from: string; to: string } {
  const to = localDate(now);
  const endMs = Date.parse(`${to}T00:00:00Z`);
  const from = new Date(endMs - (days - 1) * DAY_MS).toISOString().slice(0, 10);
  return { from, to };
}

export default async function UsagePage({ searchParams }: { searchParams: SearchParams }) {
  const sp = await searchParams;
  const now = new Date();
  const range = parseDateRange({ from: firstParam(sp.from), to: firstParam(sp.to) }, 30, now);
  const usage = await getMyUsage(range);
  const { user, total, baseCurrency, credits, products, daily, recentImages } = usage;
  const successRate = total.requests ? Math.round((total.success / total.requests) * 1000) / 10 : null;
  const dailySummary = summarizeDailySeries(daily);
  const rangeQuery = { from: range.from, to: range.to };

  return (
    <div className="space-y-8">
      {/* 第一优先级：快速创作入口与最近创作 */}
      <WorkspaceEntrance userName={user.name} credits={credits} recentImages={recentImages} />

      {/* 第二优先级：用量与费用概览 */}
      <section id="usage-summary" className="scroll-mt-6 space-y-5 border-t border-stone-900/10 pt-7" aria-label="用量与费用概览">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <h2 className="font-display text-xl font-semibold tracking-tight text-stone-950">用量与费用概览</h2>
              <span className="rounded-md bg-stone-900/6 px-1.5 py-0.5 font-mono text-[10px] font-medium text-stone-500">
                ANALYTICS
              </span>
            </div>
            <p className="mt-1 text-xs text-stone-500">
              积分额度、各产品消耗分布与每日请求趋势（日期按北京时间统计）
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <CreditStatusPill left={credits.left} total={credits.total} />
            <div className="inline-flex rounded-xl border border-stone-900/10 bg-white/75 p-0.5 text-xs" role="navigation" aria-label="快捷时间范围">
              {QUICK_RANGES.map((days) => {
                const preset = presetDates(days, now);
                const active = range.from === preset.from && range.to === preset.to;
                return (
                  <Link
                    key={days}
                    href={`/workspace${buildQuery(preset)}#usage-summary`}
                    className={`rounded-lg px-2.5 py-1.5 font-medium transition ${
                      active
                        ? "bg-teal-700 text-white shadow-xs"
                        : "text-stone-600 hover:text-stone-950"
                    }`}
                  >
                    近 {days} 天
                  </Link>
                );
              })}
            </div>
          </div>
        </div>

        {/* 自定义日期筛选 */}
        <FilterBar action="/workspace" range={range} resetHref="/workspace#usage-summary" />

        {/* 四项核心 KPI */}
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4" aria-label="核心概览指标">
          <Link
            href="/workspace/keys"
            className="glass group animate-rise relative block overflow-hidden p-5 transition duration-200 hover:-translate-y-0.5 hover:border-teal-700/25 hover:bg-white/90"
            style={{ "--stagger": 2 } as CSSProperties}
          >
            <span aria-hidden="true" className="absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r from-emerald-600/85 via-teal-500/50 to-transparent" />
            <div className="flex items-center justify-between text-xs font-medium text-stone-500">
              <span>剩余积分</span>
              <span className="flex size-8 items-center justify-center rounded-xl bg-emerald-700/10 text-emerald-700">
                <Wallet className="size-4" aria-hidden="true" />
              </span>
            </div>
            <div className="mt-3 flex items-baseline justify-between gap-2">
              <span className={`font-display text-3xl font-semibold tracking-tight tabular-nums ${credits.left < 0 ? "text-rose-600" : "text-stone-950"}`}>
                {formatCreditAmount(credits.left)}
              </span>
              <ArrowUpRight className="size-4 text-teal-700 transition-transform duration-200 group-hover:-translate-y-0.5 group-hover:translate-x-0.5" aria-hidden="true" />
            </div>
            <p className="mt-1.5 text-xs text-stone-500 tabular-nums">
              总计 {formatCreditAmount(credits.total)} · 已消耗 {formatCreditAmount(credits.used)}
            </p>
          </Link>

          <div className="glass animate-rise relative overflow-hidden p-5" style={{ "--stagger": 3 } as CSSProperties}>
            <span aria-hidden="true" className="absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r from-teal-600/85 via-teal-400/50 to-transparent" />
            <div className="flex items-center justify-between text-xs font-medium text-stone-500">
              <span>周期请求数</span>
              <span className="flex size-8 items-center justify-center rounded-xl bg-teal-700/10 text-teal-700">
                <Activity className="size-4" aria-hidden="true" />
              </span>
            </div>
            <div className="mt-3 font-display text-3xl font-semibold tracking-tight text-stone-950">
              <AnimatedCounter value={total.requests} compact />
            </div>
            <p className="mt-1.5 text-xs text-stone-500 tabular-nums">
              日均 {dailySummary.avgPerDay.toLocaleString("en-US", { maximumFractionDigits: 1 })} 次 · 活跃 {dailySummary.activeDays} 天
            </p>
          </div>

          <div className="glass animate-rise relative overflow-hidden p-5" style={{ "--stagger": 4 } as CSSProperties}>
            <span aria-hidden="true" className="absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r from-sky-600/80 via-teal-400/45 to-transparent" />
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="text-xs font-medium text-stone-500">路由成功率</div>
                <div className="mt-3 font-display text-3xl font-semibold tracking-tight text-stone-950 tabular-nums">
                  {successRate == null ? "—" : <AnimatedCounter value={successRate} decimals={1} suffix="%" />}
                </div>
                <p className="mt-1.5 text-xs text-stone-500 tabular-nums">
                  成功 {formatNumber(total.success)} / 失败 {formatNumber(Math.max(0, total.requests - total.success))}
                </p>
              </div>
              <SuccessRateRing rate={successRate} />
            </div>
          </div>

          <div className="glass animate-rise relative overflow-hidden p-5" style={{ "--stagger": 5 } as CSSProperties}>
            <span aria-hidden="true" className="absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r from-amber-600/85 via-orange-500/45 to-transparent" />
            <div className="flex items-center justify-between text-xs font-medium text-stone-500">
              <span>周期费用{baseCurrency ? `（${baseCurrency}）` : ""}</span>
              <span className="flex size-8 items-center justify-center rounded-xl bg-amber-600/12 text-amber-700">
                <Coins className="size-4" aria-hidden="true" />
              </span>
            </div>
            <div className="mt-3 font-display text-3xl font-semibold tracking-tight text-stone-950 tabular-nums">
              {formatMoney(total.cost, baseCurrency)}
            </div>
            <p className="mt-1.5 truncate text-xs text-stone-500 tabular-nums" title={`Tokens 入 ${formatNumber(total.inputTokens)} / 出 ${formatNumber(total.outputTokens)} · 缓存命中 ${formatNumber(total.cacheReadTokens)}`}>
              Tokens {formatNumber(total.inputTokens)} / {formatNumber(total.outputTokens)} · 缓存 {formatNumber(total.cacheReadTokens)}
            </p>
          </div>
        </div>

        {/* 核心数据可视化 Bento 网格：图表 1（积分仪表盘）+ 图表 2（产品消耗环形+排行条） */}
        <div className="grid gap-5 lg:grid-cols-12">
          <div className="lg:col-span-5">
            <CreditGaugeChart credits={credits} stagger={6} />
          </div>
          <div className="lg:col-span-7">
            <ProductConsumeChart products={products} baseCurrency={baseCurrency} stagger={7} />
          </div>
        </div>

        {/* 图表 3：每日请求量趋势图（面积折线 / 堆叠柱状双视图） */}
        <DailyRequestsChart daily={daily} baseCurrency={baseCurrency} stagger={8} />

        {/* 细项明细表：按 API Key 与按模型 */}
        <div className="space-y-5">
          <UsageTable
            title="按 API Key"
            empty="还没有 API Key"
            icon={<KeyRound className="size-5" />}
            baseCurrency={baseCurrency}
            totalCost={total.cost}
            rows={usage.keys.map((k) => ({
              key: k.id ?? "deleted",
              label: (
                <>
                  <div className="font-medium text-stone-900">{k.name}</div>
                  {k.keyPrefix ? <div className="font-mono text-xs text-stone-500">{k.keyPrefix}</div> : null}
                </>
              ),
              extra: k.creditBalance !== null ? formatCreditAmount(k.creditBalance) : "—",
              usage: k.usage,
              href: k.id ? `/workspace/logs${buildQuery({ ...rangeQuery, key: k.id })}` : null,
            }))}
            extraLabel="当前余额"
          />

          <UsageTable
            title="按模型"
            empty="所选时间内没有请求"
            icon={<Zap className="size-5" />}
            baseCurrency={baseCurrency}
            totalCost={total.cost}
            rows={usage.models.map((m) => ({
              key: m.model,
              label: <span className="font-mono text-xs text-stone-900">{m.model}</span>,
              usage: m.usage,
              href: `/workspace/logs${buildQuery({ ...rangeQuery, model: m.model })}`,
            }))}
          />
        </div>
      </section>
    </div>
  );
}

interface UsageRow {
  key: string;
  label: React.ReactNode;
  extra?: string;
  usage: UsageBucket;
  href: string | null;
}

function UsageTable({
  title,
  rows,
  empty,
  icon,
  baseCurrency,
  totalCost,
  extraLabel,
}: {
  title: string;
  rows: UsageRow[];
  empty: string;
  icon: React.ReactNode;
  baseCurrency: string | null;
  totalCost: string;
  extraLabel?: string;
}) {
  const total = Number(totalCost);
  return (
    <section className="glass animate-rise overflow-hidden" style={{ "--stagger": 9 } as CSSProperties}>
      <h3 className="border-b border-stone-900/10 px-5 py-3.5 font-display text-sm font-semibold text-stone-950">{title}</h3>
      {rows.length === 0 ? (
        <EmptyState icon={icon} title={empty} />
      ) : (
        <div className="overflow-x-auto">
          <table className="table">
            <thead>
              <tr>
                <th>{title.replace("按 ", "")}</th>
                <th className="text-right">请求</th>
                <th className="text-right">Tokens 入 / 出</th>
                <th className="text-right">缓存 命中 / 创建</th>
                <th className="text-right">费用{baseCurrency ? `（${baseCurrency}）` : ""}</th>
                <th className="w-40">占比</th>
                <th className="text-right">积分</th>
                {extraLabel ? <th className="text-right">{extraLabel}</th> : null}
                <th className="w-16" />
              </tr>
            </thead>
            <tbody>
              {rows.map((r, idx) => {
                const share = total > 0 ? Number(r.usage.cost) / total : 0;
                return (
                  <tr key={r.key}>
                    <td>{r.label}</td>
                    <td className="text-right tabular-nums">
                      {formatNumber(r.usage.requests)}
                      {r.usage.requests > r.usage.success ? <div className="text-[11px] text-rose-600">失败 {formatNumber(r.usage.requests - r.usage.success)}</div> : null}
                    </td>
                    <td className="text-right text-xs tabular-nums text-stone-600">
                      {formatNumber(r.usage.inputTokens)} / {formatNumber(r.usage.outputTokens)}
                    </td>
                    <td className="text-right text-xs tabular-nums text-stone-600">
                      {formatNumber(r.usage.cacheReadTokens)} / {formatNumber(r.usage.cacheWriteTokens)}
                    </td>
                    <td className="text-right font-mono text-sm tabular-nums">{formatMoney(r.usage.cost, baseCurrency)}</td>
                    <td>
                      <div className="flex items-center gap-2">
                        <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-stone-900/8">
                          <div
                            className="animate-bar h-full rounded-full bg-gradient-to-r from-teal-700 to-amber-500"
                            style={{ width: `${share * 100}%`, "--stagger": idx } as CSSProperties}
                          />
                        </div>
                        <span className="w-10 text-right font-mono text-[11px] tabular-nums text-stone-500">{Math.round(share * 100)}%</span>
                      </div>
                    </td>
                    <td className="text-right text-xs tabular-nums text-teal-800">{formatCreditAmount(r.usage.credits)}</td>
                    {extraLabel ? <td className="text-right font-mono text-xs tabular-nums">{r.extra}</td> : null}
                    <td className="text-right">
                      {r.href && r.usage.requests > 0 ? (
                        <Link href={r.href} className="text-xs font-medium text-teal-700 hover:text-teal-900">
                          明细
                        </Link>
                      ) : null}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
