"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useRef, type ReactNode } from "react";
import { ArrowUpRight, Boxes, ChevronDown, ImageIcon, MessageSquareText, Search, SearchX, Server, Sparkles } from "lucide-react";
import { displayedOffers, priceRanges } from "@/lib/model-catalog";
import type { ModelOffer } from "@/lib/model-pricing";
import { discountLabel, formatModelPrice } from "./model-pricing";
import { EmptyState, Pill } from "./ui";

type CatalogRow = {
  id: string;
  name: string;
  offers: ModelOffer[];
  status?: string;
  details?: ReactNode;
};

type Props = {
  rows: CatalogRow[];
  providers: Map<string, string>;
  admin?: boolean;
};

function Price({ offers, dimension }: { offers: ModelOffer[]; dimension: "input" | "output" }) {
  const ranges = priceRanges(offers, dimension);
  if (!ranges.size) return <span className="text-sm text-zinc-400">未定价</span>;
  return (
    <span className="space-y-1 text-sm font-semibold tabular-nums [overflow-wrap:anywhere]">
      {[...ranges].map(([key, { low, high, unit }]) => (
        <span key={key} className="block">
          {formatModelPrice(low, unit)}{low !== high ? <span className="font-normal text-zinc-500"> – {formatModelPrice(high, unit)}</span> : null}
        </span>
      ))}
    </span>
  );
}

function ModelCard({ row, offers, providerFiltered, admin, q, provider }: {
  row: CatalogRow;
  offers: ModelOffer[];
  providerFiltered: boolean;
  admin: boolean;
  q: string;
  provider: string;
}) {
  const image = offers.every((offer) => offer.billingUnit === "image");
  const hasPrice = offers.some((offer) => offer.base);
  const conditional = offers.some((offer) => offer.conditional);
  const providerOffers = providerFiltered ? offers : row.offers;
  const uniqueProviders = [...new Map(providerOffers.map((offer) => [offer.providerId, offer])).values()];
  const shownProviders = uniqueProviders.slice(0, 3);
  const extraProviders = Math.max(0, uniqueProviders.length - shownProviders.length);
  const hasDiscount = offers.some((offer) => offer.discount < 1);
  const content = (
    <>
      <div className="flex items-start justify-between gap-3">
        <div className={`flex size-12 shrink-0 items-center justify-center rounded-2xl ring-1 ring-inset ${image ? "bg-sky-500/10 text-sky-700 ring-sky-600/10" : "bg-violet-500/10 text-violet-700 ring-violet-600/10"}`}>
          {image ? <ImageIcon className="size-5" /> : <MessageSquareText className="size-5" />}
        </div>
        <div className="flex flex-wrap justify-end gap-1.5">
          {offers.some((offer) => offer.tiered) && <Pill>阶梯定价</Pill>}
          {conditional && <Pill>条件计费</Pill>}
          {hasDiscount && <Pill className="border-emerald-600/15 bg-emerald-500/8 text-emerald-700">{offers.length === 1 ? discountLabel(offers[0].discount) : "含优惠"}</Pill>}
          {row.status && <Pill className="border-amber-500/20 bg-amber-500/8 text-amber-700">{row.status}</Pill>}
        </div>
      </div>

      <div className="mt-4 min-w-0">
        <h2 className="break-all font-mono text-base font-semibold tracking-tight text-zinc-950 group-hover:text-violet-700">{row.name}</h2>
        <p className="mt-1 text-xs text-zinc-500">{conditional && !hasPrice ? "按规则计费" : image ? "图像生成 · 按张计价" : "语言模型 · 每百万 token"}</p>
      </div>

      <div className="mt-4 flex min-h-7 flex-wrap items-center gap-1.5" aria-label="可用供应商">
        {shownProviders.map((offer) => (
          <span key={offer.providerId} title={offer.name} className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-zinc-900/8 bg-white/75 px-2.5 py-1 text-[11px] font-medium text-zinc-600">
            <span className="flex size-4 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-violet-500/20 to-sky-500/20 text-[8px] font-bold text-violet-800">{offer.name.trim().slice(0, 1).toUpperCase()}</span>
            <span className="max-w-28 truncate">{offer.name}</span>
          </span>
        ))}
        {extraProviders > 0 && <span className="rounded-full bg-zinc-900/5 px-2.5 py-1 text-[11px] font-medium text-zinc-500">+{extraProviders}</span>}
        {!providerOffers.length && <span className="text-xs text-zinc-400">暂无供应商</span>}
      </div>

      <div className="mt-5 grid grid-cols-2 gap-3 border-t border-zinc-900/8 pt-4">
        {hasPrice ? <>
          <div className="min-w-0"><p className="mb-1 text-[11px] text-zinc-500">输入 {image ? "" : "· 基础档"}</p><Price offers={offers} dimension="input" /></div>
          <div className="min-w-0"><p className="mb-1 text-[11px] text-zinc-500">输出 {image ? "· 每张" : "· 基础档"}</p><Price offers={offers} dimension="output" /></div>
        </> : <div className="col-span-2 text-sm text-zinc-500">{conditional ? "费用按请求参数与实际用量计算" : "暂未配置价格"}</div>}
      </div>

      <div className="mt-4 flex items-center justify-between border-t border-zinc-900/8 pt-3 text-xs">
        <span className="inline-flex items-center gap-1.5 text-zinc-500"><Server className="size-3.5" />{providerFiltered ? "供应商报价" : `${new Set(row.offers.map((offer) => offer.providerId)).size} 家供应商`}</span>
        <span className="inline-flex items-center gap-1 font-medium text-violet-700">查看详情 <ArrowUpRight className="size-3.5 transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5" /></span>
      </div>
    </>
  );

  const cardClass = "group block h-full rounded-2xl border border-zinc-900/8 bg-white/75 p-5 text-left shadow-[0_2px_10px_rgba(24,24,27,0.025)] transition duration-200 hover:-translate-y-0.5 hover:border-violet-500/25 hover:bg-white hover:shadow-[0_14px_36px_rgba(76,29,149,0.09)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet-500";
  const href = admin
    ? { pathname: "/providers/models/detail", query: { model: row.name, ...(provider && { provider }), ...(q && { q }) } }
    : { pathname: "/console/models/detail", query: { model: row.name, ...(provider && { provider }), ...(q && { q }) } };
  return <Link className={cardClass} href={href}>{content}</Link>;
}

export function ModelCatalog({ rows, providers, admin = false }: Props) {
  const params = useSearchParams();
  const search = useRef<HTMLInputElement>(null);
  const q = params.get("q") ?? "";
  const term = q.trim().toLowerCase();
  const selected = params.get("provider") ?? "";
  const provider = providers.has(selected) ? selected : "";
  const visible = rows.flatMap((row) => {
    if (!row.name.toLowerCase().includes(term)) return [];
    const offers = displayedOffers(row.offers, provider);
    return offers.length ? [{ row, offers }] : [];
  });

  function filter(changes: { provider?: string; q?: string }) {
    const url = new URL(window.location.href);
    for (const [key, value] of Object.entries(changes)) {
      if (value) url.searchParams.set(key, value);
      else url.searchParams.delete(key);
    }
    window.history.replaceState(null, "", url);
  }

  return (
    <section className="@container">
      <div className="glass mb-5 flex flex-wrap items-center gap-3 p-4 @lg:p-5">
        <label className="relative min-w-0 basis-full @lg:max-w-sm @lg:flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-zinc-400" />
          <input ref={search} type="search" defaultValue={q} onChange={(e) => filter({ q: e.target.value })} placeholder="搜索模型名称" aria-label="搜索模型名称" className="input pl-10" />
        </label>
        <label className="relative min-w-0 flex-1 @lg:max-w-56">
          <Server className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-zinc-500" />
          <select aria-label="供应商" className="input cursor-pointer appearance-none truncate pr-9 pl-10" value={provider} onChange={(e) => filter({ provider: e.target.value })}>
            <option value="">全部供应商 ({providers.size})</option>
            {[...providers].map(([id, name]) => <option key={id} value={id}>{name}</option>)}
          </select>
          <ChevronDown className="pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 text-zinc-500" />
        </label>
        {(q || provider) && <button type="button" className="text-xs font-medium text-violet-700 hover:underline" onClick={() => {
          if (search.current) search.current.value = "";
          filter({ provider: "", q: "" });
        }}>清除筛选</button>}
        <span aria-live="polite" className="ml-auto inline-flex items-center gap-1.5 text-xs whitespace-nowrap text-zinc-500"><Sparkles className="size-3.5 text-violet-500" />共 <b className="font-semibold tabular-nums text-zinc-800">{visible.length}</b> 个模型</span>
      </div>

      {visible.length ? (
        <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
          {visible.map(({ row, offers }) => <li key={row.id} className="min-w-0"><ModelCard row={row} offers={offers} providerFiltered={!!provider} admin={admin} q={q} provider={provider} /></li>)}
        </ul>
      ) : rows.length ? (
        <section className="glass"><EmptyState icon={<SearchX className="size-5" />} title="没有匹配的模型" hint="请更换供应商或清除筛选条件。" /></section>
      ) : (
        <section className="glass"><EmptyState icon={<Boxes className="size-5" />} title="暂无模型" hint="请先为供应商添加模型。" /></section>
      )}
      <p className="mt-5 text-center text-xs leading-5 text-zinc-500">
        基础档折后价 · 每百万 token 或每张图片。{!admin && (provider ? "当前仅展示所选供应商报价，筛选不改变实际路由。" : "默认展示优先路由的价格；同名模型已合并，可在详情中比较供应商。")}
      </p>
    </section>
  );
}
