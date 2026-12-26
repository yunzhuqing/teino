import type { CSSProperties } from "react";
import Link from "next/link";
import { Activity, ArrowUpRight, BarChart3, Coins, KeyRound, Wallet, Zap } from "lucide-react";
import { AnimatedCounter, SuccessRateRing } from "@/components/home-motion";
import { StudioLaunchpad } from "@/components/studio-launchpad";
import { EmptyState, formatCreditAmount, formatMoney, formatNumber, PageHeader } from "@/components/ui";
import { getMyUsage, type UsageBucket } from "@/lib/console";
import { parseDateRange } from "@/lib/date-range";
import { buildQuery, FilterBar, firstParam } from "./filters";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default async function UsagePage({ searchParams }: { searchParams: SearchParams }) {
  const sp = await searchParams;
  const range = parseDateRange({ from: firstParam(sp.from), to: firstParam(sp.to) }, 30);
  const usage = await getMyUsage(range);
  const { total, baseCurrency } = usage;
  const successRate = total.requests ? Math.round((total.success / total.requests) * 1000) / 10 : null;
  const rangeQuery = { from: range.from, to: range.to };

  const secondaryMetrics = [
    { label: "扣除积分", value: formatCreditAmount(total.credits), icon: Coins, tone: "text-amber-700 bg-amber-600/12" },
    { label: "Tokens（入 / 出）", value: `${formatNumber(total.inputTokens)} / ${formatNumber(total.outputTokens)}`, icon: BarChart3, tone: "text-teal-700 bg-teal-700/10" },
    { label: "缓存（命中 / 创建）", value: `${formatNumber(total.cacheReadTokens)} / ${formatNumber(total.cacheWriteTokens)}`, icon: BarChart3, tone: "text-sky-700 bg-sky-700/10" },
    { label: "Key 余额合计（积分）", value: formatCreditAmount(usage.balance), icon: Wallet, tone: "text-emerald-700 bg-emerald-700/10", href: "/workspace/keys" },
  ];

  return (
    <>
      <PageHeader title="工作台与用量" description="进入 AI 创作工坊，或查看按 API Key 与模型统计的费用和 token 用量（日期按北京时间）" />
      <div className="mb-6">
        <StudioLaunchpad prefix="/workspace" staggerStart={0} />
      </div>
      <FilterBar action="/workspace" range={range} resetHref="/workspace" />

      <div className="grid gap-4 sm:grid-cols-3">
        <div className="glass animate-rise relative overflow-hidden p-5" style={{ "--stagger": 0 } as CSSProperties}>
          <span aria-hidden className="absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r from-amber-600/80 via-orange-500/45 to-transparent" />
          <div className="flex items-center justify-between text-xs font-medium text-stone-500">
            <span>费用{baseCurrency ? `（${baseCurrency}）` : ""}</span>
            <span className="flex size-8 items-center justify-center rounded-xl bg-amber-600/12 text-amber-700">
              <Coins className="size-4" />
            </span>
          </div>
          <div className="mt-3 font-display text-3xl font-semibold tracking-tight text-stone-950 tabular-nums">
            {formatMoney(total.cost, baseCurrency)}
          </div>
        </div>

        <div className="glass animate-rise relative overflow-hidden p-5" style={{ "--stagger": 1 } as CSSProperties}>
          <span aria-hidden className="absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r from-teal-600/80 via-teal-400/45 to-transparent" />
          <div className="flex items-center justify-between text-xs font-medium text-stone-500">
            <span>请求数</span>
            <span className="flex size-8 items-center justify-center rounded-xl bg-teal-700/10 text-teal-700">
              <Activity className="size-4" />
            </span>
          </div>
          <div className="mt-3 font-display text-3xl font-semibold tracking-tight text-stone-950">
            <AnimatedCounter value={total.requests} compact />
          </div>
        </div>

        <div className="glass animate-rise relative overflow-hidden p-5" style={{ "--stagger": 2 } as CSSProperties}>
          <span aria-hidden className="absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r from-emerald-600/80 via-teal-400/45 to-transparent" />
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="text-xs font-medium text-stone-500">成功率</div>
              <div className="mt-3 font-display text-3xl font-semibold tracking-tight text-stone-950 tabular-nums">
                {successRate == null ? "—" : <AnimatedCounter value={successRate} decimals={1} suffix="%" />}
              </div>
            </div>
            <SuccessRateRing rate={successRate} />
          </div>
        </div>
      </div>

      <div className="mt-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {secondaryMetrics.map(({ label, value, icon: Icon, tone, href }, idx) => {
          const body = (
            <>
              <div className="flex items-center justify-between text-xs text-stone-500">
                <span>{label}</span>
                <span className={`flex size-7 items-center justify-center rounded-lg ${tone}`}>
                  <Icon className="size-3.5" />
                </span>
              </div>
              <div className="mt-2.5 flex items-baseline justify-between gap-2">
                <span className="font-mono text-lg font-semibold tracking-tight text-stone-900 tabular-nums">{value}</span>
                {href ? (
                  <ArrowUpRight className="size-4 text-teal-700 transition-transform duration-200 group-hover:-translate-y-0.5 group-hover:translate-x-0.5" />
                ) : null}
              </div>
            </>
          );
          const style = { "--stagger": idx + 3 } as CSSProperties;
          return href ? (
            <Link
              key={label}
              href={href}
              style={style}
              className="glass group animate-rise block p-4 transition duration-200 hover:-translate-y-0.5 hover:border-teal-700/25 hover:bg-white/90"
            >
              {body}
            </Link>
          ) : (
            <div key={label} style={style} className="glass animate-rise p-4">
              {body}
            </div>
          );
        })}
      </div>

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
    </>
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
    <section className="glass animate-rise mt-5 overflow-hidden" style={{ "--stagger": 7 } as CSSProperties}>
      <h2 className="border-b border-stone-900/10 px-5 py-3.5 font-display text-sm font-semibold text-stone-950">{title}</h2>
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
