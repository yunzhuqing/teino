import { Suspense, type CSSProperties } from "react";
import Link from "next/link";
import {
  Activity,
  ArrowRight,
  ArrowUpRight,
  Boxes,
  Coins,
  Database,
  Gauge,
  KeyRound,
  Layers,
  Server,
  Users,
  Wallet,
  Zap,
} from "lucide-react";
import { GatewayFlowVisual } from "@/components/gateway-flow-visual";
import { AnimatedCounter, SuccessRateRing } from "@/components/home-motion";
import { formatCreditAmount, formatMoney, formatNumber } from "@/components/ui";
import { formatAmount, parseAmount, toBase, type CurrencyRow } from "@/lib/billing/pricing";
import { getDashboardStats } from "@/lib/stats";

export default function DashboardPage() {
  return (
    <div className="space-y-6">
      <Suspense fallback={<DashboardSkeleton />}>
        <DashboardOverview />
      </Suspense>
      <QuickStart />
    </div>
  );
}

async function DashboardOverview() {
  const { counts, traffic, byProvider, currencies, costsByCurrency, totalBalance } = await getDashboardStats();
  const successRate = traffic.total ? Math.round((traffic.success / traffic.total) * 1000) / 10 : null;
  const maxN = byProvider[0]?.n ?? 0;

  // 费用按原币记录，这里统一折算到主货币再汇总展示
  const currencyRows: CurrencyRow[] = currencies.map((c) => ({
    code: c.code,
    rateToBase: c.rateToBase,
    isBase: c.isBase,
    creditRate: c.creditRate,
  }));
  const base = currencyRows.find((c) => c.isBase) ?? null;
  const costBase = costsByCurrency.reduce(
    (sum, row) => sum + toBase(parseAmount(row.total ?? "0"), row.currency, currencyRows),
    0n,
  );

  const flowProviders = byProvider.slice(0, 3).map((p) => ({
    name: p.name,
    requests: p.n,
    share: traffic.total > 0 ? Math.round((p.n / traffic.total) * 100) : 0,
  }));

  const resources = [
    { label: "供应商", sub: "上游接入点", value: counts.providers, icon: Server, href: "/console/providers" },
    { label: "模型", sub: "已配置映射", value: counts.models, icon: Boxes, href: "/console/providers?view=models" },
    { label: "用户", sub: "工作台账号", value: counts.users, icon: Users, href: "/console/users" },
    { label: "API Keys", sub: "签发密钥", value: counts.keys, icon: KeyRound, href: "/console/keys" },
  ];

  const secondaryMetrics = [
    {
      label: "Tokens（入 / 出）",
      value: `${formatNumber(traffic.inputTokens ?? 0)} / ${formatNumber(traffic.outputTokens ?? 0)}`,
      icon: ArrowUpRight,
      tone: "text-teal-700 bg-teal-700/10",
    },
    {
      label: "24h 缓存（命中 / 创建）",
      value: `${formatNumber(traffic.cacheReadTokens ?? 0)} / ${formatNumber(traffic.cacheWriteTokens ?? 0)}`,
      icon: Database,
      tone: "text-sky-700 bg-sky-700/10",
    },
    {
      label: "24h 扣减积分",
      value: formatCreditAmount(traffic.creditsCharged ?? 0),
      icon: Coins,
      tone: "text-amber-700 bg-amber-600/12",
    },
    {
      label: "Key 余额合计",
      value: formatCreditAmount(totalBalance),
      icon: Wallet,
      tone: "text-emerald-700 bg-emerald-700/10",
      href: "/console/keys",
    },
  ];

  return (
    <div className="space-y-6">
      {/* 管理控制台顶部：网关状态总览与实时路由拓扑 */}
      <section
        className="glass animate-rise grid items-center gap-6 overflow-hidden p-6 sm:p-7 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]"
        style={{ "--stagger": 0 } as CSSProperties}
      >
        <div className="min-w-0 space-y-4">
          <div className="inline-flex items-center gap-2 rounded-full border border-teal-700/15 bg-teal-700/8 px-3 py-1 font-mono text-[11px] font-medium tracking-[0.16em] text-teal-800 uppercase">
            <span className="size-1.5 rounded-full bg-teal-600 shadow-[0_0_8px_#0d9488]" />
            RAREWING CONSOLE
          </div>
          <div>
            <h1 className="font-display text-2xl font-semibold tracking-tight text-stone-950 sm:text-3xl">
              管理控制台
            </h1>
            <p className="mt-2 max-w-lg text-sm leading-relaxed text-stone-600">
              集中管理全部工作台用户、上游供应商、模型映射、标签路由与计费规则，实时观测网关转发状态。
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] text-stone-500 tabular-nums">
            <span className="rounded-lg border border-stone-900/8 bg-white/75 px-2.5 py-1">{counts.users} USERS</span>
            <span className="rounded-lg border border-stone-900/8 bg-white/75 px-2.5 py-1">{counts.providers} PROVIDERS</span>
            <span className="rounded-lg border border-stone-900/8 bg-white/75 px-2.5 py-1">{counts.models} MODELS</span>
            <span className="rounded-lg border border-stone-900/8 bg-white/75 px-2.5 py-1">{formatNumber(traffic.total)} REQ / 24H</span>
          </div>
          <div className="flex flex-wrap items-center gap-2.5 pt-1">
            <Link href="/console/providers" className="btn-primary text-xs sm:text-sm">
              <Server className="size-4" />
              供应商与模型
              <ArrowRight className="size-3.5" />
            </Link>
            <Link href="/console/users" className="btn-ghost text-xs sm:text-sm">
              <Users className="size-4 text-teal-700" />
              用户管理
            </Link>
            <Link href="/console/logs" className="btn-ghost text-xs sm:text-sm">
              <Activity className="size-4 text-amber-700" />
              请求日志
            </Link>
          </div>
        </div>

        <div className="min-w-0">
          <GatewayFlowVisual
            mode="dashboard"
            providers={flowProviders}
            totalRequests={traffic.total}
            successRate={successRate}
            avgLatency={traffic.avgLatency}
          />
        </div>
      </section>

      {/* 核心四项 24h 遥测指标 */}
      <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4" aria-label="核心运行指标">
        <div
          className="glass animate-rise relative overflow-hidden p-5 transition duration-200 hover:-translate-y-0.5 hover:border-teal-700/20"
          style={{ "--stagger": 1 } as CSSProperties}
        >
          <span aria-hidden className="absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r from-teal-600/80 via-teal-400/50 to-transparent" />
          <div className="flex items-center justify-between text-xs font-medium text-stone-500">
            <span>24h 请求量</span>
            <span className="flex size-8 items-center justify-center rounded-xl bg-teal-700/10 text-teal-700">
              <Activity className="size-4" />
            </span>
          </div>
          <div className="mt-3 font-display text-3xl font-semibold tracking-tight text-stone-950">
            <AnimatedCounter value={traffic.total} compact />
          </div>
          <p className="mt-1.5 text-xs text-stone-500">
            成功 <span className="font-mono text-stone-700 tabular-nums">{formatNumber(traffic.success)}</span> 次
          </p>
        </div>

        <div
          className="glass animate-rise relative overflow-hidden p-5 transition duration-200 hover:-translate-y-0.5 hover:border-emerald-700/20"
          style={{ "--stagger": 2 } as CSSProperties}
        >
          <span aria-hidden className="absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r from-emerald-600/80 via-emerald-400/50 to-transparent" />
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="text-xs font-medium text-stone-500">路由成功率</div>
              <div className="mt-3 font-display text-3xl font-semibold tracking-tight text-stone-950 tabular-nums">
                {successRate == null ? "—" : <AnimatedCounter value={successRate} decimals={1} suffix="%" />}
              </div>
              <p className="mt-1.5 text-xs text-stone-500">
                {traffic.total > 0 ? "含自动故障转移结算" : "等待首条网关请求"}
              </p>
            </div>
            <SuccessRateRing rate={successRate} />
          </div>
        </div>

        <div
          className="glass animate-rise relative overflow-hidden p-5 transition duration-200 hover:-translate-y-0.5 hover:border-sky-700/20"
          style={{ "--stagger": 3 } as CSSProperties}
        >
          <span aria-hidden className="absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r from-sky-600/80 via-teal-400/50 to-transparent" />
          <div className="flex items-center justify-between text-xs font-medium text-stone-500">
            <span>平均响应延迟</span>
            <span className="flex size-8 items-center justify-center rounded-xl bg-sky-700/10 text-sky-700">
              <Gauge className="size-4" />
            </span>
          </div>
          <div className="mt-3 font-display text-3xl font-semibold tracking-tight text-stone-950 tabular-nums">
            {traffic.total ? <AnimatedCounter value={traffic.avgLatency} suffix=" ms" /> : "—"}
          </div>
          <p className="mt-1.5 text-xs text-stone-500">端到端上游平均耗时</p>
        </div>

        <div
          className="glass animate-rise relative overflow-hidden p-5 transition duration-200 hover:-translate-y-0.5 hover:border-amber-700/20"
          style={{ "--stagger": 4 } as CSSProperties}
        >
          <span aria-hidden className="absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r from-amber-600/85 via-orange-500/50 to-transparent" />
          <div className="flex items-center justify-between text-xs font-medium text-stone-500">
            <span>24h 费用{base ? `（${base.code}）` : ""}</span>
            <span className="flex size-8 items-center justify-center rounded-xl bg-amber-600/12 text-amber-700">
              <Coins className="size-4" />
            </span>
          </div>
          <div className="mt-3 font-display text-3xl font-semibold tracking-tight text-stone-950 tabular-nums">
            {formatMoney(formatAmount(costBase), base?.code)}
          </div>
          <p className="mt-1.5 text-xs text-stone-500">已按主货币折算汇总</p>
        </div>
      </section>

      {/* 次级 Token、缓存与积分条带 */}
      <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4" aria-label="用量与余额细项">
        {secondaryMetrics.map(({ label, value, icon: Icon, tone, href }, idx) => {
          const inner = (
            <>
              <div className="flex items-center justify-between gap-2 text-xs text-stone-500">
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
          const style = { "--stagger": idx + 5 } as CSSProperties;
          return href ? (
            <Link
              key={label}
              href={href}
              style={style}
              className="glass group animate-rise block p-4 transition duration-200 hover:-translate-y-0.5 hover:border-teal-700/25 hover:bg-white/90"
            >
              {inner}
            </Link>
          ) : (
            <div key={label} style={style} className="glass animate-rise p-4">
              {inner}
            </div>
          );
        })}
      </section>

      {/* 供应商流量分布 + 网关资源矩阵 */}
      <section className="grid gap-5 lg:grid-cols-3">
        <div className="glass animate-rise p-6 lg:col-span-2" style={{ "--stagger": 9 } as CSSProperties}>
          <div className="mb-5 flex items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-base font-semibold text-stone-950">24h 供应商流量分布</h2>
              <p className="mt-0.5 text-xs text-stone-500">按实际命中上游统计的请求占比与吞吐量</p>
            </div>
            <Link
              href="/console/providers"
              className="inline-flex items-center gap-1 text-xs font-medium text-teal-700 transition hover:text-teal-900"
            >
              路由配置
              <ArrowUpRight className="size-3.5" />
            </Link>
          </div>

          {byProvider.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-stone-900/12 bg-stone-900/[0.02] px-6 py-11 text-center">
              <div className="flex size-11 items-center justify-center rounded-2xl bg-teal-700/10 text-teal-700">
                <Layers className="size-5" />
              </div>
              <p className="mt-3 text-sm font-medium text-stone-800">最近 24 小时暂无转发流量</p>
              <p className="mt-1 max-w-sm text-xs text-stone-500">
                完成供应商与模型配置后，将 SDK 的 Base URL 指向本网关即可在这里观察实时流量配比。
              </p>
              <Link href="/console/docs" className="btn-ghost mt-4 text-xs">
                查看接入示例
              </Link>
            </div>
          ) : (
            <div className="space-y-4">
              {byProvider.map((p, idx) => {
                const widthPct = maxN > 0 ? Math.max(4, (p.n / maxN) * 100) : 0;
                const sharePct = traffic.total > 0 ? Math.round((p.n / traffic.total) * 100) : 0;
                return (
                  <div
                    key={p.name}
                    className="group rounded-xl border border-transparent px-2.5 py-2 transition hover:border-stone-900/8 hover:bg-white/65"
                  >
                    <div className="mb-1.5 flex items-center justify-between gap-3 text-xs">
                      <div className="flex items-center gap-2 font-medium text-stone-800">
                        <span className="font-mono text-[11px] text-stone-400">{String(idx + 1).padStart(2, "0")}</span>
                        <span>{p.name}</span>
                      </div>
                      <div className="flex items-center gap-2.5 font-mono tabular-nums">
                        <span className="rounded-md bg-teal-700/8 px-1.5 py-0.5 text-[11px] text-teal-800">
                          {sharePct}%
                        </span>
                        <span className="text-stone-500">{formatNumber(p.n)} req</span>
                      </div>
                    </div>
                    <div className="h-2.5 overflow-hidden rounded-full bg-stone-900/8">
                      <div
                        className="animate-bar h-full rounded-full bg-gradient-to-r from-teal-700 via-teal-500 to-amber-500"
                        style={{ width: `${widthPct}%`, "--stagger": idx } as CSSProperties}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="glass animate-rise p-6" style={{ "--stagger": 10 } as CSSProperties}>
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h2 className="font-display text-base font-semibold text-stone-950">资源总览</h2>
              <p className="mt-0.5 text-xs text-stone-500">核心配置实体</p>
            </div>
            <Zap className="size-4 text-amber-600" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            {resources.map(({ label, sub, value, icon: Icon, href }) => (
              <Link
                key={label}
                href={href}
                className="group flex flex-col justify-between rounded-xl border border-stone-900/8 bg-white/75 p-4 transition duration-200 hover:-translate-y-0.5 hover:border-teal-700/25 hover:bg-white hover:shadow-[0_12px_24px_-16px_rgba(15,118,110,0.4)]"
              >
                <div className="flex items-center justify-between">
                  <span className="flex size-8 items-center justify-center rounded-lg bg-stone-900/[0.04] text-stone-600 transition group-hover:bg-teal-700/10 group-hover:text-teal-700">
                    <Icon className="size-4" />
                  </span>
                  <ArrowUpRight className="size-3.5 text-stone-400 transition duration-200 group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-teal-700" />
                </div>
                <div className="mt-4">
                  <div className="font-display text-2xl font-semibold text-stone-950">
                    <AnimatedCounter value={value} />
                  </div>
                  <div className="mt-0.5 text-xs font-medium text-stone-700">{label}</div>
                  <div className="text-[11px] text-stone-400">{sub}</div>
                </div>
              </Link>
            ))}
          </div>
        </div>
      </section>
    </div>
  );
}

function DashboardSkeleton() {
  return (
    <div className="space-y-6">
      <div className="glass h-[320px] animate-pulse" />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="glass h-[126px] animate-pulse" />
        ))}
      </div>
      <div className="grid gap-5 lg:grid-cols-3">
        <div className="glass h-[260px] animate-pulse lg:col-span-2" />
        <div className="glass h-[260px] animate-pulse" />
      </div>
    </div>
  );
}

const STEPS = [
  ["创建标签（可选）", "如 vip / internal，用于限定可访问的上游", "/console/tags"],
  ["添加供应商与模型", "配置 Base URL、API 类型，设置模型优先级与权重", "/console/providers"],
  ["创建用户并签发 Key", "为用户或 Key 打标签以控制路由范围", "/console/users"],
  ["接入网关", "将 SDK 的 Base URL 指向本网关即可调用", "/console/docs"],
] as const;

function QuickStart() {
  return (
    <section className="glass animate-rise p-6" style={{ "--stagger": 11 } as CSSProperties}>
      <div className="mb-5 flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <h2 className="font-display text-base font-semibold text-stone-950">快速开始</h2>
          <p className="mt-0.5 text-xs text-stone-500">四步完成多供应商 AI 网关初始化</p>
        </div>
        <span className="font-mono text-[11px] text-stone-400">ONBOARDING FLOW</span>
      </div>
      <ol className="relative grid gap-3.5 md:grid-cols-4">
        {STEPS.map(([title, desc, href], i) => (
          <li key={title}>
            <Link
              href={href}
              className="group flex h-full flex-col justify-between gap-3 rounded-xl border border-stone-900/8 bg-white/70 p-4 transition duration-200 hover:-translate-y-0.5 hover:border-teal-700/25 hover:bg-white hover:shadow-[0_12px_26px_-18px_rgba(15,118,110,0.45)]"
            >
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center justify-center rounded-lg bg-teal-700/10 px-2 py-0.5 font-mono text-xs font-semibold text-teal-800 transition group-hover:bg-teal-700 group-hover:text-white">
                  {String(i + 1).padStart(2, "0")}
                </span>
                <ArrowUpRight className="size-3.5 text-stone-400 transition duration-200 group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-teal-700" />
              </div>
              <div>
                <span className="block text-sm font-semibold text-stone-900 group-hover:text-teal-900">{title}</span>
                <span className="mt-1 block text-xs leading-relaxed text-stone-500">{desc}</span>
              </div>
            </Link>
          </li>
        ))}
      </ol>
    </section>
  );
}
