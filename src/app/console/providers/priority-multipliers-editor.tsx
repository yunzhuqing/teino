"use client";

import { useState } from "react";
import { ChevronDown, Plus, Trash2 } from "lucide-react";

interface Row {
  tier: string;
  multiplier: string;
}

/**
 * 请求优先级档位 → 价格倍率。
 *
 * 这里的「优先级」指请求声明的档位（body 的 service_tier / priority，或 x-gateway-priority 头），
 * 与模型表单里的「优先级」（路由用的数值）是两个不同概念，UI 文案上要区分清楚。
 */
export function PriorityMultipliersEditor({ name = "priorityMultipliers", defaultValue }: { name?: string; defaultValue?: Record<string, number> }) {
  const [rows, setRows] = useState<Row[]>(() =>
    Object.entries(defaultValue ?? {}).map(([tier, multiplier]) => ({ tier, multiplier: String(multiplier) })),
  );

  const update = (i: number, key: keyof Row, value: string) => setRows((rs) => rs.map((r, j) => (j === i ? { ...r, [key]: value } : r)));

  // 未填写的行不提交，重复档位在表单中提示。
  const serialized = JSON.stringify(
    Object.fromEntries(rows.filter((r) => r.tier.trim()).map((r) => [r.tier.trim(), r.multiplier === "" ? 1 : Number(r.multiplier)])),
  );

  return (
    <details className="group/multiplier">
      <summary className="flex cursor-pointer items-center gap-2 text-xs font-medium text-zinc-600">
        <ChevronDown className="size-4 -rotate-90 transition group-open/multiplier:rotate-0" />
        请求优先级倍率 · {rows.length ? `${rows.length} 个档位` : "默认 1 倍"}
      </summary>
      <div className="mt-3 mb-2 flex items-center justify-between">
        <span className="text-xs text-zinc-500">未声明的档位按 1 倍计价</span>
        <button type="button" className="btn-ghost h-7 px-2 text-xs" onClick={() => setRows((rs) => [...rs, { tier: "", multiplier: "1" }])}>
          <Plus className="size-3.5" />
          添加倍率
        </button>
      </div>

      {rows.length > 0 && (
        <div className="space-y-2">
          {rows.map((row, i) => (
            <div key={i} className="flex items-center gap-2">
              <input
                value={row.tier}
                required maxLength={60} pattern=".*\S.*"
                ref={(node) => { node?.setCustomValidity(rows.some((other, j) => j !== i && row.tier.trim() === other.tier.trim()) ? "请求档位名重复" : ""); }}
                onChange={(e) => update(i, "tier", e.target.value)}
                className="input h-8 min-w-0 flex-1 !px-2 text-xs"
                placeholder="档位名，如 priority / batch / standard"
                aria-label={`第 ${i + 1} 个档位名`}
              />
              <span className="text-xs text-zinc-500">×</span>
              <input
                value={row.multiplier}
                type="number" min={0} max={1000} step="any"
                onChange={(e) => update(i, "multiplier", e.target.value)}
                inputMode="decimal"
                className="input h-8 w-20 !px-2 text-xs tabular-nums"
                placeholder="1"
                aria-label={`第 ${i + 1} 个倍率`}
              />
              <button type="button" className="btn-icon size-7 text-rose-500/80 hover:bg-rose-500/10 hover:text-rose-600" onClick={() => setRows((rs) => rs.filter((_, j) => j !== i))} aria-label={`删除第 ${i + 1} 个档位`}>
                <Trash2 className="size-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}

      <input type="hidden" name={name} value={serialized} />
      <p className="mt-1.5 text-xs text-zinc-500">
        档位取自请求体的 <code className="font-mono">service_tier</code> / <code className="font-mono">priority</code> 字段或 <code className="font-mono">x-gateway-priority</code> 头，与路由优先级无关。
      </p>
    </details>
  );
}
