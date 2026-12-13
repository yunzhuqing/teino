import { useState } from "react";
import { Plus, SlidersHorizontal, Trash2 } from "lucide-react";
import {
  BILLING_METRICS, CHARGE_UNITS, METRIC_DEFAULT_UNIT, METRIC_LABELS, unitSuffix,
  type BillingChargeItem, type BillingMetric,
} from "@/lib/billing/rules";
import type { ChargeUnit } from "@/lib/billing/money";

export function newItem(metric: BillingMetric): BillingChargeItem {
  return { metric, unit: METRIC_DEFAULT_UNIT[metric], unitPrice: "0" };
}

function unitName(metric: BillingMetric, unit: ChargeUnit) {
  if (unit === "per_1m") return "每 100 万";
  if (unit === "per_1k") return "每千";
  if (unit === "flat") return "固定费用";
  return metric.endsWith("_tokens") ? "每 Token" : unitSuffix(metric, unit).replace("/", "每");
}

const control = "input h-9 min-w-0 rounded-lg px-2 py-1 text-[13px] tabular-nums user-invalid:border-rose-400";

export function ChargeItemsEditor({ items = [], currency, onChange }: {
  items?: BillingChargeItem[];
  currency: string;
  onChange: (items: BillingChargeItem[]) => void;
}) {
  const [expanded, setExpanded] = useState<number | null>(null);
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between text-xs font-medium">
        <span>计费项{items.length > 1 && <span className="ml-2 font-normal text-zinc-500">各项费用相加</span>}</span>
        <button type="button" className="flex items-center gap-1 py-1 text-violet-700 hover:underline" onClick={() => {
          const next = ["input_text_tokens", "output_text_tokens", "cache_read_tokens", "cache_write_tokens"] as const;
          onChange([...items, newItem(next.find((metric) => !items.some((it) => it.metric === metric)) ?? "requests")]);
        }}><Plus className="size-3.5" />添加计费项</button>
      </div>
      {items.map((item, i) => {
        const update = (patch: Partial<BillingChargeItem>) => onChange(items.map((old, j) => i === j ? { ...old, ...patch } : old));
        const limits = item.unit === "flat" ? "" : [
          item.freeAllowance ? `免费 ${item.freeAllowance}` : "",
          item.minBillable ? `最低 ${item.minBillable}` : "",
        ].filter(Boolean).join(" · ");
        return (
          <div key={i} className="grid grid-cols-[1fr_1fr_auto] items-end gap-1.5 sm:grid-cols-[1.45fr_1fr_1fr_auto_auto]">
            <label className="col-span-2 min-w-0 sm:col-span-1">
              <span className={`label ${i ? "sm:sr-only" : ""}`}>计量维度</span>
              <select className={control} value={item.metric} onChange={(e) => {
                const metric = e.target.value as BillingMetric;
                update({ metric, unit: METRIC_DEFAULT_UNIT[metric] });
              }}>
                {BILLING_METRICS.map((m) => <option key={m} value={m}>{METRIC_LABELS[m]}</option>)}
              </select>
            </label>
            <label className="min-w-0">
              <span className={`label ${i ? "sm:sr-only" : ""}`}>计价单位</span>
              <select className={control} value={item.unit} onChange={(e) => update({ unit: e.target.value as ChargeUnit })}>
                {CHARGE_UNITS.map((unit) => <option key={unit} value={unit}>{unitName(item.metric, unit)}</option>)}
              </select>
            </label>
            <label className="min-w-0">
              <span className={`label ${i ? "sm:sr-only" : ""}`}>单价{currency && ` (${currency})`}</span>
              <input required className={control} inputMode="decimal" pattern="[0-9]+([.][0-9]{1,8})?" title="填写非负数，最多 8 位小数" value={item.unitPrice}
                onFocus={(e) => e.target.select()} onChange={(e) => update({ unitPrice: e.target.value })} placeholder="单价" />
            </label>
            <button type="button" title="免费额度、最低计费量和名称" aria-label="计费项设置" aria-expanded={expanded === i}
              onClick={() => setExpanded(expanded === i ? null : i)}
              className={`btn-icon h-9 gap-1 aria-expanded:bg-violet-100 aria-expanded:text-violet-700 ${limits || item.label ? "bg-violet-50 text-violet-700" : ""} ${limits ? "sm:w-auto sm:px-2" : ""}`}>
              <SlidersHorizontal className="size-4" />
              {limits && <span className="hidden text-xs sm:inline">{limits}</span>}
            </button>
            <div hidden={expanded !== i} onInvalidCapture={() => setExpanded(i)} className="col-span-full row-start-3 grid grid-cols-2 gap-2 rounded-lg bg-zinc-50 p-2 sm:row-start-2 sm:grid-cols-3">
                {item.unit !== "flat" && (["freeAllowance", "minBillable"] as const).map((key) => (
                  <label key={key}>
                    <span className="label">{key === "freeAllowance" ? "免费额度" : "最低计费量"}</span>
                    <input type="number" min={0} step="any" className={control} value={item[key] ?? ""} placeholder="0" onChange={(e) => update({ [key]: e.target.value === "" ? undefined : Number(e.target.value) })} />
                  </label>
                ))}
                <label className="col-span-2 sm:col-span-1">
                  <span className="label">明细名称</span>
                  <input className={control} maxLength={80} value={item.label ?? ""} placeholder={METRIC_LABELS[item.metric]} onChange={(e) => update({ label: e.target.value })} />
                </label>
            </div>
            <button type="button" className="btn-icon col-start-3 row-start-1 h-9 hover:text-rose-600 sm:col-start-5" onClick={() => { setExpanded(null); onChange(items.filter((_, j) => i !== j)); }} aria-label="删除计费项"><Trash2 className="size-4" /></button>
          </div>
        );
      })}
    </div>
  );
}
