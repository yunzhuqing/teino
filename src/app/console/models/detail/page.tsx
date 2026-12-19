import Link from "next/link";
import { notFound } from "next/navigation";
import { Activity, ArrowLeft, BadgeCheck, Clock3, Gauge, ImageIcon, MessageSquareText, Radio, Search, Server, Sparkles, Zap } from "lucide-react";
import { discountLabel, ModelPriceTiers } from "@/components/model-pricing";
import { Pill, formatDate, formatNumber } from "@/components/ui";
import { getMyModels } from "@/lib/console";
import { API_TYPE_LABELS } from "@/lib/gateway/upstream";

type Params = { model?: string; provider?: string; q?: string };

function healthState(health: { requests: number; successfulRequests: number } | null) {
  if (!health || health.requests === 0) return { label: "暂无观测", tone: "neutral" as const, rate: null };
  const rate = (health.successfulRequests / health.requests) * 100;
  if (health.requests < 5) return { label: "样本较少", tone: "neutral" as const, rate };
  if (rate >= 95) return { label: "运行良好", tone: "good" as const, rate };
  if (rate >= 80) return { label: "存在波动", tone: "warn" as const, rate };
  return { label: "异常较多", tone: "bad" as const, rate };
}

const healthTone = {
  neutral: "border-zinc-900/8 bg-zinc-900/[0.03] text-zinc-600",
  good: "border-emerald-600/15 bg-emerald-500/8 text-emerald-700",
  warn: "border-amber-600/15 bg-amber-500/8 text-amber-700",
  bad: "border-rose-600/15 bg-rose-500/8 text-rose-700",
};

export default async function ModelDetailPage({ searchParams }: { searchParams: Promise<Params> }) {
  const [{ model: name, provider, q }, { models }] = await Promise.all([searchParams, getMyModels({ includeHealth: true })]);
  const model = models.find((item) => item.name === name);
  if (!model) notFound();
  const suppliers = [...model.suppliers].sort((a, b) => Number(b.providerId === provider) - Number(a.providerId === provider) || b.priority - a.priority);
  const protocols = [...new Set(suppliers.flatMap((supplier) => supplier.apiTypes))];
  const image = suppliers.every((supplier) => supplier.billingUnit === "image");
  const category = image ? "图像生成模型" : "语言模型";

  return (
    <div className="mx-auto max-w-6xl">
      <Link href={{ pathname: "/console/models", query: { ...(provider && { provider }), ...(q && { q }) } }} className="mb-5 inline-flex items-center gap-2 rounded-lg px-2 py-1.5 text-sm text-zinc-500 transition hover:bg-white/70 hover:text-violet-700">
        <ArrowLeft className="size-4" />返回模型广场
      </Link>

      <section className="relative isolate mb-6 overflow-hidden rounded-3xl border border-violet-900/8 bg-gradient-to-br from-white via-violet-50/75 to-sky-50/70 p-6 shadow-[0_12px_40px_rgba(76,29,149,0.06)] sm:p-8">
        <div aria-hidden className="pointer-events-none absolute -top-24 -right-16 -z-10 size-72 rounded-full bg-violet-300/15 blur-3xl" />
        <div className="flex flex-wrap items-start justify-between gap-6">
          <div className="flex min-w-0 items-start gap-4">
            <div className={`flex size-14 shrink-0 items-center justify-center rounded-2xl ${image ? "bg-sky-500/10 text-sky-700" : "bg-violet-500/10 text-violet-700"}`}>
              {image ? <ImageIcon className="size-6" /> : <MessageSquareText className="size-6" />}
            </div>
            <div className="min-w-0">
              <div className="mb-2 flex flex-wrap items-center gap-2">
                <Pill className="border-violet-600/15 bg-white/75 text-violet-700">{category}</Pill>
                {suppliers.some((supplier) => supplier.supportsWebSearch) && <Pill className="border-sky-600/15 bg-white/75 text-sky-700"><Search className="mr-1 inline size-3" />支持联网搜索</Pill>}
              </div>
              <h1 className="break-all text-2xl font-semibold tracking-tight text-zinc-950 sm:text-3xl">{model.name}</h1>
              <p className="mt-2 max-w-2xl text-sm leading-6 text-zinc-600">统一模型名称，可由网关按路由策略选择可用供应商。不同供应商的上游模型、计费方式和折扣可能不同。</p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2 sm:ml-auto sm:justify-end">
            {protocols.map((type) => <Pill key={type} className="border-white/80 bg-white/75 px-2.5 py-1 text-xs">{API_TYPE_LABELS[type]}</Pill>)}
          </div>
        </div>

        <div className="mt-7 grid grid-cols-2 gap-3 border-t border-violet-950/8 pt-5 sm:grid-cols-4">
          <div className="rounded-2xl border border-white/80 bg-white/65 p-4"><p className="text-xs text-zinc-500">可用供应商</p><p className="mt-1 text-xl font-semibold tabular-nums text-zinc-900">{suppliers.length}<span className="ml-1 text-sm font-normal text-zinc-500">家</span></p></div>
          <div className="rounded-2xl border border-white/80 bg-white/65 p-4"><p className="text-xs text-zinc-500">计费类型</p><p className="mt-1 text-sm font-semibold text-zinc-900">{image ? "按图片张数" : "按 Token / 规则"}</p></div>
          <div className="rounded-2xl border border-white/80 bg-white/65 p-4"><p className="text-xs text-zinc-500">支持协议</p><p className="mt-1 text-xl font-semibold tabular-nums text-zinc-900">{protocols.length}<span className="ml-1 text-sm font-normal text-zinc-500">种</span></p></div>
          <div className="rounded-2xl border border-white/80 bg-white/65 p-4"><p className="text-xs text-zinc-500">路由策略</p><p className="mt-1 inline-flex items-center gap-1.5 text-sm font-semibold text-zinc-900"><Zap className="size-4 text-amber-500" />自动选择</p></div>
        </div>
      </section>

      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold tracking-tight text-zinc-900">供应商与报价</h2>
          <p className="mt-1 text-sm text-zinc-500">对比上游映射、折扣、价格档及近期调用表现。</p>
        </div>
        <span className="inline-flex items-center gap-1.5 text-xs text-zinc-500"><Server className="size-3.5" />{suppliers.length} 家供应商</span>
      </div>

      <div className="space-y-5">
        {suppliers.map((supplier) => {
          const health = healthState(supplier.health);
          const rateLabel = health.rate === null ? "—" : `${health.rate.toFixed(1)}%`;
          return (
            <section key={supplier.id} className={`glass overflow-hidden transition ${supplier.providerId === provider ? "ring-2 ring-violet-400/50" : ""}`}>
              <header className="flex flex-col gap-5 border-b border-zinc-900/8 p-5 sm:p-6 lg:flex-row lg:items-start lg:justify-between">
                <div className="flex min-w-0 items-start gap-3.5">
                  <div className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-violet-500/12 to-sky-500/12 text-violet-700"><Server className="size-5" /></div>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="break-all text-base font-semibold text-zinc-900">{supplier.name}</h3>
                      {supplier.primary && <Pill className="border-violet-600/15 bg-violet-500/8 text-violet-700"><BadgeCheck className="mr-1 inline size-3" />优先路由</Pill>}
                      {!supplier.primary && <Pill>备用路由</Pill>}
                    </div>
                    <p className="mt-1.5 break-all text-xs text-zinc-500">上游模型 <code className="rounded bg-zinc-900/5 px-1.5 py-0.5 text-zinc-700">{supplier.upstreamModel}</code></p>
                    <div className="mt-3 flex flex-wrap gap-1.5">{supplier.apiTypes.map((type) => <Pill key={type}>{API_TYPE_LABELS[type]}</Pill>)}</div>
                    <p className="mt-3 text-xs text-zinc-500">优先级 {supplier.priority} <span className="mx-1 text-zinc-300">·</span> 流量权重 {supplier.weight || "兜底"}</p>
                  </div>
                </div>

                <div className="grid gap-3 sm:grid-cols-2 lg:w-[370px] lg:shrink-0">
                  <div className="rounded-2xl border border-zinc-900/8 bg-white/65 p-4">
                    <div className="flex items-center justify-between gap-2">
                      <p className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-500"><Activity className="size-3.5" />近 7 天调用</p>
                      <span className={`rounded-full border px-2 py-0.5 text-[11px] font-medium ${healthTone[health.tone]}`}><span aria-hidden className="mr-1">●</span>{health.label}</span>
                    </div>
                    <div className="mt-3 flex items-end justify-between gap-2">
                      <div><p className="text-2xl font-semibold tabular-nums tracking-tight text-zinc-900">{rateLabel}</p><p className="mt-0.5 text-[11px] text-zinc-500">请求成功率</p></div>
                      <div className="text-right"><p className="text-sm font-semibold tabular-nums text-zinc-800">{formatNumber(supplier.health?.requests ?? 0)}</p><p className="mt-0.5 text-[11px] text-zinc-500">次请求</p></div>
                    </div>
                    <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-zinc-900/8 pt-2.5 text-[11px] text-zinc-500">
                      <span className="inline-flex items-center gap-1"><Gauge className="size-3" />均延迟 {supplier.health?.requests ? `${formatNumber(supplier.health.avgLatencyMs)} ms` : "—"}</span>
                      <span className="inline-flex items-center gap-1"><Clock3 className="size-3" />{supplier.health?.lastRequestAt ? formatDate(supplier.health.lastRequestAt) : "暂无请求"}</span>
                    </div>
                  </div>

                  <div className="flex flex-col justify-between rounded-2xl border border-emerald-700/10 bg-gradient-to-br from-emerald-50/80 to-white/70 p-4">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-xs font-medium text-zinc-500">本供应商折扣</p>
                      <Sparkles className={`size-4 ${supplier.discount < 1 ? "text-emerald-600" : "text-zinc-300"}`} />
                    </div>
                    <p className={`mt-2 text-2xl font-semibold tracking-tight ${supplier.discount < 1 ? "text-emerald-700" : "text-zinc-800"}`}>{discountLabel(supplier.discount)}</p>
                    <p className="mt-1 text-[11px] text-zinc-500">{supplier.discount < 1 ? `原价的 ${(supplier.discount * 100).toFixed(2)}% · 已反映在下方价格` : "无额外折扣 · 下方显示当前价格"}</p>
                    <p className="mt-3 border-t border-emerald-900/8 pt-2.5 text-[11px] text-zinc-500">{supplier.billingMode === "credit" ? "积分计价" : `${supplier.currency ?? "未配置币种"} 计价`} <span className="mx-1 text-zinc-300">·</span> {supplier.conditional ? "按规则计费" : supplier.billingUnit === "image" ? "按张计费" : "按百万 Token 计费"}</p>
                  </div>
                </div>
              </header>

              <div className="p-5 sm:p-6">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <div><h4 className="text-sm font-semibold text-zinc-800">供应商价格</h4><p className="mt-0.5 text-xs text-zinc-500">{supplier.billingUnit === "image" ? "单位：每张图片" : "单位：每百万 Token"} · 已应用供应商折扣</p></div>
                  {supplier.modelApiType && <Pill>模型协议：{API_TYPE_LABELS[supplier.modelApiType]}</Pill>}
                </div>
                <div className="overflow-hidden rounded-xl border border-zinc-900/8 bg-white/55">
                  <ModelPriceTiers offer={supplier} tiers={supplier.tiers} />
                </div>
              </div>
            </section>
          );
        })}
      </div>

      <p className="mt-6 flex items-start gap-2 rounded-xl border border-sky-700/10 bg-sky-50/65 px-4 py-3 text-xs leading-5 text-sky-900/70"><Radio className="mt-0.5 size-4 shrink-0 text-sky-700" />健康状态根据最近 7 天实际请求日志估算，并非主动探测；没有近期流量时显示“暂无观测”。实际路由与费用还会受 Key 权限、标签和请求优先级影响，以请求明细为准。</p>
    </div>
  );
}
