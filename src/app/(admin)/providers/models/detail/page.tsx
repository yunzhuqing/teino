import Link from "next/link";
import { and, count, gte, inArray, sql } from "drizzle-orm";
import { notFound } from "next/navigation";
import { Activity, ArrowLeft, BadgeCheck, Clock3, Gauge, ImageIcon, MessageSquareText, Radio, Search, Server, Sparkles } from "lucide-react";
import { ModelPriceTiers, discountLabel } from "@/components/model-pricing";
import { DeleteButton, ToggleSwitch } from "@/components/row-actions";
import { TagList } from "@/components/tag-badge";
import { PageHeader, Pill, formatDate, formatNumber } from "@/components/ui";
import { FormDialog } from "@/components/form-dialog";
import { createModel, deleteModel, toggleModel, updateModel } from "@/lib/actions/models";
import { db } from "@/lib/db";
import { requestLogs } from "@/lib/db/schema";
import { API_TYPE_LABELS } from "@/lib/gateway/upstream";
import { getProvidersWithModels, getTags } from "@/lib/queries";
import { summarizePricing } from "@/lib/model-pricing";
import { AddModelFields, ModelFields } from "../../fields";

type Params = { model?: string; provider?: string; q?: string };

function healthState(health: { requests: number; successfulRequests: number } | undefined) {
  if (!health || health.requests === 0) return { label: "暂无观测", tone: "neutral" as const, rate: null };
  const rate = health.successfulRequests / health.requests * 100;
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

export default async function AdminModelDetailPage({ searchParams }: { searchParams: Promise<Params> }) {
  const [{ model: name, provider: selectedProvider, q }, providers, tags] = await Promise.all([searchParams, getProvidersWithModels(), getTags()]);
  if (!name) notFound();
  const suppliers = providers.flatMap((provider) => provider.models
    .filter((model) => model.name === name)
    .map((model) => ({ provider, model })))
    .sort((a, b) => Number(b.provider.id === selectedProvider) - Number(a.provider.id === selectedProvider) || b.model.priority - a.model.priority);
  if (!suppliers.length) notFound();

  const modelIds = suppliers.map(({ model }) => model.id);
  const healthRows = await db.select({
    modelId: requestLogs.modelId,
    requests: count(),
    successfulRequests: sql<number>`count(*) filter (where ${requestLogs.status} between 200 and 399)::int`,
    avgLatencyMs: sql<number>`coalesce(avg(${requestLogs.latencyMs}), 0)::int`,
    lastRequestAt: sql<Date | null>`max(${requestLogs.createdAt})`.mapWith((value) => value === null ? null : value instanceof Date ? value : new Date(String(value))),
  }).from(requestLogs)
    .where(and(inArray(requestLogs.modelId, modelIds), gte(requestLogs.createdAt, new Date(Date.now() - 7 * 24 * 60 * 60 * 1000))))
    .groupBy(requestLogs.modelId);
  const healthByModel = new Map(healthRows.filter((row) => row.modelId).map((row) => [row.modelId!, row]));
  const tagMap = new Map(tags.map((tag) => [tag.id, tag]));
  const apiTypes = [...new Set(suppliers.flatMap(({ provider, model }) => model.apiType ? [model.apiType] : provider.apiTypes))];
  const image = suppliers.every(({ model }) => model.billingUnit === "image");
  const statusList = [...new Set(suppliers.flatMap(({ provider, model }) => [
    !provider.enabled ? "供应商停用" : null,
    !model.enabled ? "模型停用" : null,
  ].filter((value): value is string => value !== null)))];

  return (
    <div className="mx-auto max-w-6xl">
      <Link href={{ pathname: "/providers", query: { view: "models", ...(selectedProvider && { provider: selectedProvider }), ...(q && { q }) } }} className="mb-5 inline-flex items-center gap-2 rounded-lg px-2 py-1.5 text-sm text-zinc-500 transition hover:bg-white/70 hover:text-violet-700">
        <ArrowLeft className="size-4" />返回模型列表
      </Link>
      <section className="relative isolate mb-6 overflow-hidden rounded-3xl border border-violet-900/8 bg-gradient-to-br from-white via-violet-50/75 to-sky-50/70 p-6 shadow-[0_12px_40px_rgba(76,29,149,0.06)] sm:p-8">
        <div aria-hidden className="pointer-events-none absolute -top-24 -right-16 -z-10 size-72 rounded-full bg-violet-300/15 blur-3xl" />
        <div className="flex flex-wrap items-start justify-between gap-5">
          <div className="flex min-w-0 items-start gap-4">
            <div className={`flex size-14 shrink-0 items-center justify-center rounded-2xl ${image ? "bg-sky-500/10 text-sky-700" : "bg-violet-500/10 text-violet-700"}`}>{image ? <ImageIcon className="size-6" /> : <MessageSquareText className="size-6" />}</div>
            <div className="min-w-0">
              <div className="mb-2 flex flex-wrap gap-2"><Pill>{image ? "图像生成模型" : "语言模型"}</Pill>{statusList.map((status) => <Pill key={status} className="border-amber-500/20 bg-amber-500/8 text-amber-700">{status}</Pill>)}{suppliers.some(({ model }) => model.supportsWebSearch) && <Pill className="border-sky-600/15 bg-white/75 text-sky-700"><Search className="mr-1 inline size-3" />联网搜索</Pill>}</div>
              <h1 className="break-all text-2xl font-semibold tracking-tight text-zinc-950 sm:text-3xl">{name}</h1>
              <p className="mt-2 text-sm leading-6 text-zinc-600">统一对外模型名，按供应商映射至各自上游模型。管理端可在下方查看并编辑各路由报价与状态。</p>
            </div>
          </div>
          <FormDialog title="添加供应商模型" size="xl" preserveDraft action={createModel} triggerClassName="btn-primary shrink-0" trigger={<><Sparkles className="size-4" />添加供应商报价</>}>
            <div className="space-y-4">
              <p className="text-sm text-zinc-500">新增一个供应商的模型映射，与现有同名模型合并展示。</p>
              <AddModelFields providers={providers.map(({ id, name: providerName, apiTypes }) => ({ id, name: providerName, apiTypes }))} tags={tags} />
            </div>
          </FormDialog>
        </div>
        <div className="mt-7 grid grid-cols-2 gap-3 border-t border-violet-950/8 pt-5 sm:grid-cols-4">
          <div className="rounded-2xl border border-white/80 bg-white/65 p-4"><p className="text-xs text-zinc-500">供应商映射</p><p className="mt-1 text-xl font-semibold tabular-nums">{suppliers.length}<span className="ml-1 text-sm font-normal text-zinc-500">家</span></p></div>
          <div className="rounded-2xl border border-white/80 bg-white/65 p-4"><p className="text-xs text-zinc-500">支持协议</p><p className="mt-1 text-xl font-semibold tabular-nums">{apiTypes.length}<span className="ml-1 text-sm font-normal text-zinc-500">种</span></p></div>
          <div className="col-span-2 rounded-2xl border border-white/80 bg-white/65 p-4 sm:col-span-2"><p className="mb-2 text-xs text-zinc-500">协议适配</p><div className="flex flex-wrap gap-1.5">{apiTypes.map((type) => <Pill key={type}>{API_TYPE_LABELS[type]}</Pill>)}</div></div>
        </div>
      </section>

      <div className="mb-4 flex flex-wrap items-end justify-between gap-3"><div><PageHeader title="供应商报价与健康" description="按供应商查看上游模型、折扣、价格档和近 7 天实际调用表现。" /></div><span className="inline-flex items-center gap-1.5 text-xs text-zinc-500"><Server className="size-3.5" />{suppliers.length} 家供应商</span></div>

      <div className="space-y-5">
        {suppliers.map(({ provider, model }) => {
          const tiers = model.prices.filter((tier) => tier.enabled);
          const offer = { providerId: provider.id, name: provider.name, primary: model.priority === Math.max(...suppliers.map((item) => item.model.priority)), ...summarizePricing({ ...model, prices: tiers }, !!model.billingRules) };
          const health = healthByModel.get(model.id);
          const state = healthState(health);
          return (
            <section key={model.id} className="glass overflow-hidden">
              <header className="flex flex-col gap-5 border-b border-zinc-900/8 p-5 sm:p-6 lg:flex-row lg:items-start lg:justify-between">
                <div className="flex min-w-0 items-start gap-3.5">
                  <div className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-violet-500/12 to-sky-500/12 text-violet-700"><Server className="size-5" /></div>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2"><h2 className="break-all text-base font-semibold">{provider.name}</h2><Pill className={provider.enabled ? "border-emerald-600/15 bg-emerald-500/8 text-emerald-700" : "border-amber-500/20 bg-amber-500/8 text-amber-700"}>{provider.enabled ? "供应商启用" : "供应商停用"}</Pill><Pill className={model.enabled ? "border-emerald-600/15 bg-emerald-500/8 text-emerald-700" : "border-amber-500/20 bg-amber-500/8 text-amber-700"}>{model.enabled ? "模型启用" : "模型停用"}</Pill>{offer.primary && <Pill className="border-violet-600/15 bg-violet-500/8 text-violet-700"><BadgeCheck className="mr-1 inline size-3" />优先路由</Pill>}</div>
                    <p className="mt-1.5 break-all text-xs text-zinc-500">上游模型 <code className="rounded bg-zinc-900/5 px-1.5 py-0.5 text-zinc-700">{model.upstreamModel || model.name}</code></p>
                    <div className="mt-3 flex flex-wrap gap-1.5">{(model.apiType ? [model.apiType] : provider.apiTypes).map((type) => <Pill key={type}>{API_TYPE_LABELS[type]}</Pill>)}{model.supportsWebSearch && <Pill>联网搜索</Pill>}{model.tagIds.length > 0 && <TagList ids={model.tagIds} tags={tagMap} />}</div>
                    <p className="mt-3 text-xs text-zinc-500">优先级 {model.priority} <span className="mx-1 text-zinc-300">·</span> 流量权重 {model.weight || "兜底"} <span className="mx-1 text-zinc-300">·</span> {model.billingMode === "credit" ? "积分" : `${model.currency ?? "未配置币种"} 计价`}</p>
                    <div className="mt-4 flex flex-wrap items-center gap-2">
                      <ToggleSwitch enabled={model.enabled} onToggle={toggleModel.bind(null, model.id)} label={`启用模型 ${model.name}`} />
                      <FormDialog title={`编辑模型 · ${model.name} · ${provider.name}`} size="xl" preserveDraft action={updateModel.bind(null, model.id)} triggerClassName="btn-ghost py-1.5 text-xs" trigger={<><Sparkles className="size-3.5" />编辑映射</>}><ModelFields providerId={provider.id} providerApiTypes={provider.apiTypes} model={model} tags={tags} /></FormDialog>
                      <DeleteButton onDelete={deleteModel.bind(null, model.id)} confirmText={`删除「${provider.name}」的模型「${model.name}」？`} />
                    </div>
                  </div>
                </div>
                <div className="grid gap-3 sm:grid-cols-2 lg:w-[370px] lg:shrink-0">
                  <div className="rounded-2xl border border-zinc-900/8 bg-white/65 p-4">
                    <div className="flex items-center justify-between gap-2"><p className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-500"><Activity className="size-3.5" />近 7 天调用</p><span className={`rounded-full border px-2 py-0.5 text-[11px] font-medium ${healthTone[state.tone]}`}>● {state.label}</span></div>
                    <div className="mt-3 flex items-end justify-between gap-2"><div><p className="text-2xl font-semibold tabular-nums">{state.rate === null ? "—" : `${state.rate.toFixed(1)}%`}</p><p className="mt-0.5 text-[11px] text-zinc-500">请求成功率</p></div><div className="text-right"><p className="text-sm font-semibold tabular-nums">{formatNumber(health?.requests ?? 0)}</p><p className="mt-0.5 text-[11px] text-zinc-500">次请求</p></div></div>
                    <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-zinc-900/8 pt-2.5 text-[11px] text-zinc-500"><span className="inline-flex items-center gap-1"><Gauge className="size-3" />均延迟 {health?.requests ? `${formatNumber(health.avgLatencyMs)} ms` : "—"}</span><span className="inline-flex items-center gap-1"><Clock3 className="size-3" />{health?.lastRequestAt ? formatDate(health.lastRequestAt) : "暂无请求"}</span></div>
                  </div>
                  <div className="flex flex-col justify-between rounded-2xl border border-emerald-700/10 bg-gradient-to-br from-emerald-50/80 to-white/70 p-4"><div className="flex items-center justify-between gap-2"><p className="text-xs font-medium text-zinc-500">供应商折扣</p><Sparkles className="size-4 text-emerald-600" /></div><p className="mt-2 text-2xl font-semibold text-emerald-700">{discountLabel(Number(model.discount))}</p><p className="mt-1 text-[11px] text-zinc-500">{Number(model.discount) < 1 ? `原价的 ${(Number(model.discount) * 100).toFixed(2)}% · 折后价格见下方` : "无额外折扣 · 下方为当前价格"}</p><p className="mt-3 border-t border-emerald-900/8 pt-2.5 text-[11px] text-zinc-500">{model.billingUnit === "image" ? "按图片张数计费" : model.billingRules ? "条件规则计费" : "按百万 Token 计费"}</p></div>
                </div>
              </header>
              <div className="p-5 sm:p-6"><div className="mb-3 flex flex-wrap items-center justify-between gap-2"><div><h3 className="text-sm font-semibold">价格档</h3><p className="mt-0.5 text-xs text-zinc-500">已应用供应商折扣 · 价格单位按计费类型确定</p></div></div><div className="overflow-hidden rounded-xl border border-zinc-900/8 bg-white/55"><ModelPriceTiers offer={offer} tiers={tiers} /></div></div>
            </section>
          );
        })}
      </div>
      <p className="mt-6 flex items-start gap-2 rounded-xl border border-sky-700/10 bg-sky-50/65 px-4 py-3 text-xs leading-5 text-sky-900/70"><Radio className="mt-0.5 size-4 shrink-0 text-sky-700" />健康状态按最近 7 天实际请求日志汇总，不是主动探测；暂无流量时显示“暂无观测”。</p>
    </div>
  );
}
