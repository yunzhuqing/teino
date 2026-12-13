"use client";

import { useState } from "react";
import { Copy, Plus, Split, Trash2 } from "lucide-react";

/** 表单里的一行价格档，字段全是字符串（numeric 列直接接收） */
export interface PriceTierValue {
  contextMin: string;
  contextMax: string;
  period: string;
  inputPrice: string;
  outputPrice: string;
  cacheWritePrice: string;
  cacheReadPrice: string;
}

const EMPTY: PriceTierValue = {
  contextMin: "0",
  contextMax: "",
  period: "all",
  inputPrice: "0",
  outputPrice: "0",
  cacheWritePrice: "0",
  cacheReadPrice: "0",
};

const PRICES = [
  ["inputPrice", "输入"], ["outputPrice", "输出"], ["cacheWritePrice", "缓存创建"], ["cacheReadPrice", "缓存命中"],
] as const;

export function PriceTiersEditor({
  defaultValue, unit, currency,
}: {
  defaultValue?: PriceTierValue[];
  unit: "token" | "image";
  currency: string;
}) {
  const [drafts, setDrafts] = useState<Record<typeof unit, PriceTierValue[]>>(() => ({
    token: [], image: [], [unit]: defaultValue ?? [],
  }));
  const rows = drafts[unit];
  const setRows = (next: PriceTierValue[]) => setDrafts({ ...drafts, [unit]: next });
  const image = unit === "image";
  const [split, setSplit] = useState<number | null>(null);
  const [boundary, setBoundary] = useState("");
  const update = (index: number, key: keyof PriceTierValue, value: string) =>
    setRows(rows.map((r, i) => i === index ? { ...r, [key]: value } : r));
  const add = (source?: PriceTierValue) => {
    const last = rows.at(-1);
    const continued = !image && !source && last?.contextMax;
    const period = continued ? last.period : rows.length ? "" : "all";
    setRows([...rows, { ...(source ?? EMPTY), period, contextMin: continued ? last.contextMax : source?.contextMin ?? "0" }]);
    setSplit(null);
  };
  const columns = image ? [["period", "时段"], ["outputPrice", "每张单价"]] as const :
    [["period", "时段"], ["contextMin", "起点（含）"], ["contextMax", "终点（不含）"], ...PRICES] as const;

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-sm font-medium">标准价格 <span className="text-xs font-normal text-zinc-500">{currency ? `${currency} / ` : "每"}{image ? "张" : "100 万 Token"}</span></span>
        <button type="button" className="btn-ghost h-8 px-2.5 text-xs" onClick={() => add()}><Plus className="size-4" />添加档位</button>
      </div>
      {rows.length === 0 ? (
        <button type="button" onClick={() => add()} className="flex w-full flex-col items-center gap-1.5 rounded-xl border border-dashed border-violet-300 bg-violet-50/60 py-5 text-sm font-medium text-violet-700 hover:bg-violet-50">
          <span className="flex items-center gap-1"><Plus className="size-4" />设置{image ? "图片" : "Token"}单价</span>
          <span className="text-xs font-normal text-zinc-500">未配置价格档时，该模型不计费</span>
        </button>
      ) : rows.map((row, i) => {
        const canSplit = /^\d+$/.test(boundary) && Number(boundary) > Number(row.contextMin) && Number(boundary) < Number(row.contextMax || 100_000_001);
        const overlaps = rows.some((other, j) => i !== j && other.period.trim() === row.period.trim() &&
          (image || (Number(row.contextMin) < Number(other.contextMax || Infinity) && Number(other.contextMin) < Number(row.contextMax || Infinity))));
        const error = !image && row.contextMax && +row.contextMax <= +row.contextMin ? "终点必须大于起点" :
          row.period.trim() && overlaps ? image ? "每个时段只能有一个图片价格" : "同一时段的区间重叠，可拆分已有档位" : "";
        return (
          <div key={i} className="rounded-xl border border-zinc-900/10 bg-white/75 p-3">
            <div className="mb-2 flex flex-wrap items-center gap-1">
              <span className="mr-auto text-xs font-semibold text-zinc-700">第 {i + 1} 档</span>
              {!image && <button type="button" className="btn-ghost h-7 gap-1 px-2 text-xs" onClick={() => { setSplit(split === i ? null : i); setBoundary(""); }}><Split className="size-3.5" />拆分区间</button>}
              <button type="button" className="btn-ghost h-7 gap-1 px-2 text-xs" onClick={() => add(row)}><Copy className="size-3.5" />复制到新时段</button>
              <button type="button" className="btn-icon hover:text-rose-600" onClick={() => { setSplit(null); setRows(rows.filter((_, j) => j !== i)); }} aria-label={`删除第 ${i + 1} 档`}><Trash2 className="size-4" /></button>
            </div>
            <div className={`grid grid-cols-2 gap-2 ${image ? "" : "sm:grid-cols-4 md:grid-cols-7"}`}>
              {columns.map(([key, label]) => {
                const range = key === "contextMin" || key === "contextMax";
                return (
                  <label key={key} className="min-w-0">
                    <span className="label tracking-normal">{label}</span>
                    <input value={row[key]} onChange={(e) => update(i, key, e.target.value)} onFocus={(e) => e.target.select()}
                      required={key === "period" || key === "contextMin"}
                      ref={(node) => { if (key === "period") node?.setCustomValidity(error); }}
                      maxLength={key === "period" ? 60 : undefined}
                      pattern={key === "period" ? "[^.]*[^.\\s][^.]*" : range ? "[0-9]+" : "[0-9]+([.][0-9]{1,8})?"}
                      title={key === "period" ? "填写时段名，不含小数点" : range ? "填写非负整数" : "填写非负数，最多 8 位小数"}
                      inputMode={key === "period" ? undefined : range ? "numeric" : "decimal"}
                      className="input h-9 rounded-lg px-2 text-xs tabular-nums user-invalid:border-rose-400"
                      placeholder={key === "period" ? "时段名" : key === "contextMax" ? "不限" : "0"}
                      aria-label={`第 ${i + 1} 档 ${label}`} />
                  </label>
                );
              })}
            </div>
            {error && <p role="alert" className="mt-2 text-xs text-rose-600">{error}</p>}
            {!image && split === i && (
              <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-zinc-600">
                在<input className="input h-8 w-28 rounded-lg px-2 text-xs" inputMode="numeric" aria-label="拆分位置" placeholder="如 200000" value={boundary} onChange={(e) => setBoundary(e.target.value)} />Token 处拆分，沿用当前单价
                <button type="button" className="btn-primary h-8 px-3 text-xs" disabled={!canSplit} onClick={() => {
                  setRows(rows.flatMap((r, j) => i === j ? [{ ...r, contextMax: boundary }, { ...r, contextMin: boundary }] : [r]));
                  setSplit(null);
                }}>确认拆分</button>
              </div>
            )}
          </div>
        );
      })}
      <input type="hidden" name="prices" value={JSON.stringify(rows)} />
      {rows.length > 0 && <p className="text-xs leading-5 text-zinc-500">时段名与「计费」页一致，all 用于兜底。{!image && "上下文区间含起点、不含终点，终点留空表示不限。"}</p>}
    </div>
  );
}
