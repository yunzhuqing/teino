"use client";

import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { ChevronDown, Layers, ListFilter, Settings2 } from "lucide-react";
import type { TagLite } from "@/components/tag-badge";
import { TagPicker } from "@/components/tag-picker";
import { API_TYPES, BILLING_UNITS, CURRENCY_CODES, type ApiType, type BillingMode, type BillingUnit, type CurrencyCode } from "@/lib/db/schema";
import { API_TYPE_LABELS } from "@/lib/gateway/upstream";
import type { BillingConfig } from "@/lib/billing/rules";
import { BillingRulesEditor } from "./billing-rules-editor";
import { PriceTiersEditor } from "./price-tiers-editor";
import { PriorityMultipliersEditor } from "./priority-multipliers-editor";

const BILLING_UNIT_LABELS: Record<BillingUnit, string> = {
  token: "每 100 万 Token",
  image: "每张图片",
};

const CURRENCY_LABELS: Record<CurrencyCode, string> = {
  USD: "USD（美元）",
  CNY: "CNY（人民币）",
};

const API_TYPE_HINTS: Record<ApiType, string> = {
  openai_chat: "POST {base}/chat/completions",
  openai_responses: "POST {base}/responses",
  anthropic_messages: "POST {base}/messages",
  openai_images: "POST {base}/images/generations、/images/edits",
  gemini_generate_content: "POST {base}/models/{model}:generateContent",
};

interface ProviderValue {
  name: string;
  baseUrl: string;
  apiKeyHint: string;
  apiTypes: ApiType[];
  extraHeaders: Record<string, string>;
  enabled: boolean;
  tagIds: string[];
}

export function ProviderFields({ provider, tags }: { provider?: ProviderValue; tags: TagLite[] }) {
  const headers = provider && Object.keys(provider.extraHeaders).length ? JSON.stringify(provider.extraHeaders, null, 2) : "";
  return (
    <>
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label className="label" htmlFor="p-name">
            名称
          </label>
          <input id="p-name" name="name" required defaultValue={provider?.name} className="input" placeholder="如 OpenAI 官方" />
        </div>
        <div>
          <label className="label" htmlFor="p-url">
            Base URL
          </label>
          <input id="p-url" name="baseUrl" required type="url" defaultValue={provider?.baseUrl} className="input font-mono" placeholder="https://api.openai.com/v1" />
        </div>
      </div>
      <div>
        <label className="label" htmlFor="p-key">
          API Key {provider ? <span className="text-zinc-500">（当前 {provider.apiKeyHint}，留空则不修改）</span> : null}
        </label>
        <input id="p-key" name="apiKey" type="password" autoComplete="off" required={!provider} className="input font-mono" placeholder="sk-..." />
      </div>
      <div>
        <span className="label">支持的 API 类型</span>
        <div className="grid gap-2 sm:grid-cols-3">
          {API_TYPES.map((t) => (
            <label key={t} className="flex cursor-pointer flex-col gap-1 rounded-xl border border-zinc-900/10 bg-white/60 p-3 transition has-checked:border-violet-500/40 has-checked:bg-violet-500/10">
              <span className="flex items-center gap-2 text-sm">
                <input type="checkbox" name="apiTypes" value={t} defaultChecked={provider ? provider.apiTypes.includes(t) : t === "openai_chat"} className="size-4 accent-violet-500" />
                {API_TYPE_LABELS[t]}
              </span>
              <span className="font-mono text-[10px] text-zinc-500">{API_TYPE_HINTS[t]}</span>
            </label>
          ))}
        </div>
      </div>
      <div>
        <label className="label" htmlFor="p-headers">
          附加请求头（JSON，可选）
        </label>
        <textarea id="p-headers" name="extraHeaders" rows={3} defaultValue={headers} className="input font-mono text-xs" placeholder='{"OpenAI-Organization": "org-xxx"}' />
      </div>
      <div>
        <span className="label">标签</span>
        <TagPicker tags={tags} defaultValue={provider?.tagIds} />
      </div>
      <label className="flex items-center gap-2 text-sm text-zinc-700">
        <input type="checkbox" name="enabled" defaultChecked={provider?.enabled ?? true} className="size-4 accent-violet-500" />
        启用
      </label>
    </>
  );
}

interface ModelValue {
  name: string;
  upstreamModel: string | null;
  apiType: ApiType | null;
  supportsWebSearch: boolean;
  defaultMaxTokens: number | null;
  priority: number;
  weight: number;
  billingMode: BillingMode;
  billingUnit: BillingUnit;
  currency: CurrencyCode | null;
  priorityMultipliers: Record<string, number>;
  /** numeric 字符串，1 = 无折扣 */
  discount: string;
  enabled: boolean;
  tagIds: string[];
  billingRules?: BillingConfig | null;
  /** 数据库行：金额是 numeric 字符串，区间是整数 */
  prices: Array<{
    contextMin: number;
    contextMax: number | null;
    period: string;
    inputPrice: string;
    outputPrice: string;
    cacheWritePrice: string;
    cacheReadPrice: string;
  }>;
}

export function AddModelFields({ providers, tags }: {
  providers: { id: string; name: string; apiTypes: ApiType[] }[];
  tags: TagLite[];
}) {
  const params = useSearchParams();
  const [id, setId] = useState(params.get("provider"));
  const provider = providers.find((p) => p.id === id) ?? providers[0];
  return (
    <>
      <label className="block">
        <span className="label">供应商</span>
        <select className="input" value={provider.id} onChange={(event) => setId(event.target.value)}>
          {providers.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
      </label>
      <ModelFields providerId={provider.id} providerApiTypes={provider.apiTypes} tags={tags} />
    </>
  );
}

export function ModelFields({
  providerId,
  providerApiTypes,
  model,
  tags,
}: {
  providerId: string;
  providerApiTypes: readonly ApiType[];
  model?: ModelValue;
  tags: TagLite[];
}) {
  const [settlement, setSettlement] = useState(model?.billingMode === "credit" ? "credit" : model?.currency ?? "");
  const [billingUnit, setBillingUnit] = useState<BillingUnit>(model?.billingUnit ?? "token");
  const [useRules, setUseRules] = useState(Boolean(model?.billingRules));
  const currency = settlement === "credit" ? "积分" : settlement;

  return (
    <>
      <input type="hidden" name="providerId" value={providerId} />
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-semibold">基本信息</h3>
        <label className="flex items-center gap-2 text-sm text-zinc-700">
          <input type="checkbox" name="enabled" defaultChecked={model?.enabled ?? true} className="size-4 accent-violet-500" />
          启用模型
        </label>
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        <label className="min-w-0">
          <span className="label">模型名（对外）</span>
          <input name="name" required maxLength={120} defaultValue={model?.name} className="input font-mono" placeholder="gpt-4o" />
        </label>
        <label className="min-w-0">
          <span className="label">上游模型名</span>
          <input name="upstreamModel" maxLength={120} defaultValue={model?.upstreamModel ?? ""} className="input font-mono" placeholder="默认与模型名相同" />
        </label>
        <label className="min-w-0">
          <span className="label">上游协议</span>
          <select key={providerId} name="apiType" defaultValue={model?.apiType ?? ""} className="input">
            <option value="">沿用请求协议（透传）</option>
            {API_TYPES.map((t) => (
              <option key={t} value={t} disabled={!providerApiTypes.includes(t) && model?.apiType !== t}>
                {API_TYPE_LABELS[t]}{providerApiTypes.includes(t) ? "" : "（供应商未声明）"}
              </option>
            ))}
          </select>
        </label>
      </div>
      <label className="flex cursor-pointer items-start gap-2 rounded-xl border border-zinc-900/10 bg-white/60 p-3 transition has-checked:border-violet-500/40 has-checked:bg-violet-500/10">
        <input
          name="supportsWebSearch"
          type="checkbox"
          defaultChecked={model?.supportsWebSearch ?? false}
          className="mt-0.5 size-4 accent-violet-500"
        />
        <span>
          <span className="block text-sm text-zinc-800">支持联网搜索</span>
          <span className="block text-xs leading-5 text-zinc-500">
            请求显式启用搜索时才生效；跨协议时自动转换为当前上游协议的搜索参数。
          </span>
        </span>
      </label>

      <section className="space-y-4 border-y border-zinc-900/10 py-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold">计费设置</h3>
          <div className="flex rounded-xl bg-zinc-900/5 p-1" role="group" aria-label="计价模式">
            {[{ rules: false, label: "标准价格档", Icon: Layers }, { rules: true, label: "条件计费", Icon: ListFilter }].map(({ rules, label, Icon }) => (
              <button key={label} type="button" aria-pressed={useRules === rules} onClick={() => setUseRules(rules)}
                className="inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-medium text-zinc-600 transition hover:text-violet-700 aria-pressed:bg-white aria-pressed:text-violet-700 aria-pressed:shadow-sm">
                <Icon className="size-4" />{label}
              </button>
            ))}
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          <label className="col-span-2 min-w-0 sm:col-span-1">
            <span className="label">结算方式</span>
            <select required value={settlement} onChange={(e) => setSettlement(e.target.value)} className="input">
              <option value="">选择币种或积分</option>
              {CURRENCY_CODES.map((c) => <option key={c} value={c}>{CURRENCY_LABELS[c]}</option>)}
              <option value="credit">积分</option>
            </select>
          </label>
          <input type="hidden" name="billingMode" value={settlement === "credit" ? "credit" : "token"} />
          <input type="hidden" name="currency" value={settlement === "credit" ? "" : settlement} />
          <label className="min-w-0">
            <span className="label">{useRules ? "基础计量单位" : "计价单位"}</span>
            <select name="billingUnit" value={billingUnit} onChange={(e) => setBillingUnit(e.target.value as BillingUnit)} className="input">
              {BILLING_UNITS.map((u) => <option key={u} value={u}>{BILLING_UNIT_LABELS[u]}</option>)}
            </select>
          </label>
          <label className="min-w-0">
            <span className="label">供应商折扣 <span className="font-normal tracking-normal">（0.85 为 85 折）</span></span>
            <input name="discount" type="number" min="0.0001" max="1" step="0.0001" defaultValue={model ? Number(model.discount).toString() : "1"} className="input tabular-nums" placeholder="1" />
          </label>
        </div>
        {useRules !== Boolean(model?.billingRules) && model && (model.billingRules || model.prices.length > 0) ? (
          <p className="text-xs text-amber-700">保存后将替换原有的{useRules ? "标准价格档" : "条件计费规则"}。保存前可切回查看原配置。</p>
        ) : null}
        {!useRules && model?.prices.length && model.billingUnit !== billingUnit ? (
          <p className="text-xs text-amber-700">不同计价单位分别设置价格。保存后将替换原有价格档，切回原单位可继续编辑。</p>
        ) : null}
        {/* 保留两份草稿，只校验和提交当前选中的计价方式。 */}
        <fieldset disabled={useRules} hidden={useRules} className="min-w-0">
          <input type="hidden" name="billingRules" value="null" />
          <PriceTiersEditor unit={billingUnit} currency={currency} defaultValue={model?.prices.map((p) => ({
            contextMin: String(p.contextMin), contextMax: p.contextMax === null ? "" : String(p.contextMax),
            period: p.period, inputPrice: p.inputPrice, outputPrice: p.outputPrice,
            cacheWritePrice: p.cacheWritePrice, cacheReadPrice: p.cacheReadPrice,
          }))} />
        </fieldset>
        <fieldset disabled={!useRules} hidden={!useRules} className="min-w-0">
          <BillingRulesEditor defaultValue={model?.billingRules} currency={currency} />
        </fieldset>
        <PriorityMultipliersEditor defaultValue={model?.priorityMultipliers} />
      </section>

      <details className="group/routing">
        <summary className="flex cursor-pointer items-center gap-2 text-sm font-medium text-zinc-700">
          <Settings2 className="size-4" />路由与协议设置
          <ChevronDown className="ml-auto size-4 transition group-open/routing:rotate-180" />
        </summary>
        <div className="mt-3 grid gap-3 sm:grid-cols-3">
          <label>
            <span className="label">优先级（越大越优先）</span>
            <input name="priority" type="number" step={1} min={-1000} max={1000} required defaultValue={model?.priority ?? 0} className="input tabular-nums" />
          </label>
          <label>
            <span className="label">流量权重（同优先级内按比例）</span>
            <input name="weight" type="number" step={1} min={0} max={10000} required defaultValue={model?.weight ?? 100} className="input tabular-nums" />
          </label>
          <label>
            <span className="label">默认 max_tokens（可选）</span>
            <input name="defaultMaxTokens" type="number" step={1} min={1} max={1000000} defaultValue={model?.defaultMaxTokens ?? ""} className="input tabular-nums" placeholder="4096" />
          </label>
        </div>
        <p className="mt-2 text-xs leading-5 text-zinc-500">权重为 0 时仅用于同层兜底。指定上游协议后自动转换请求，默认 max_tokens 仅在转为 Anthropic Messages 且请求未传时使用。</p>
      </details>
      <div>
        <span className="label">标签</span>
        <TagPicker tags={tags} defaultValue={model?.tagIds} />
      </div>
    </>
  );
}
