"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { X } from "lucide-react";
import { BREAKDOWN_LABELS, type PriceSnapshot, type SnapshotBreakdownItem } from "@/lib/billing/pricing";
import { quantityUnitName, unitSuffix, type BillingMetric } from "@/lib/billing/rules";
import { formatCreditAmount, formatMoney, formatNumber } from "@/components/ui";

export interface BillingDetailProps {
  model: string;
  providerName: string | null;
  currency: string | null;
  costOriginal: string;
  creditsCharged: string;
  period: string | null;
  priorityTier: string | null;
  multiplier: string | null;
  /** 结算时写入的单价快照；有费用就一定有它（与日志回写在同一个 batch 里原子写入） */
  snapshot: PriceSnapshot | null;
  balanceAfter: string | null;
}

/**
 * 计费明细弹窗。
 *
 * 用原生 <dialog> 保持与 FormDialog 一致的交互（Esc 关闭、点遮罩关闭），
 * 但这里只是只读展示、没有表单提交，所以不复用带 useActionState 的 FormDialog。
 */
export function BillingDetail(props: BillingDetailProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className="cursor-pointer text-xs text-teal-700 underline decoration-dotted underline-offset-2 hover:text-teal-900">
        明细
      </button>
      <dialog
        ref={dialogRef}
        // 必须用 showModal()：直接写 open 属性不会进入 top-layer，弹窗会被当成普通元素内联撑在表格里
        className="glass-strong m-auto w-[calc(100%-2rem)] max-w-lg p-0 text-stone-900"
        onClick={(e) => {
          if (e.target === e.currentTarget) dialogRef.current?.close();
        }}
        onClose={() => setOpen(false)}
      >
        {/* key 保证每次打开都是全新的弹窗状态，与 FormDialog 的做法一致 */}
        {open ? <DetailBody key={`${props.model}-${props.costOriginal}`} {...props} onClose={() => dialogRef.current?.close()} /> : null}
      </dialog>
    </>
  );
}

function DetailBody(props: BillingDetailProps & { onClose: () => void }) {
  const { onClose, snapshot: snap } = props;
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    // 挂在 dialog 内部，向上找到它并打开模态层
    ref.current?.closest("dialog")?.showModal();
  }, []);

  const multiplier = snap ? snap.multiplier : props.multiplier ? Number(props.multiplier) : 1;
  // 旧快照没有折扣字段，视为无折扣
  const discount = snap?.discount ?? 1;
  // 按张计费的明细里没有 token 维度，表头与数量单位随之调整
  const imageBilling = snap?.breakdown.some((b) => b.kind === "image") ?? false;
  const isRuleBased = Boolean(snap?.matchedRules?.length || snap?.breakdown.some((b) => b.unit !== undefined));
  const money = (v: string | null | undefined, code?: string | null) => formatMoney(v, code ?? props.currency);

  const formatQty = (b: SnapshotBreakdownItem) => {
    if (b.unit === "flat") return "1 次";
    const suffix = b.unit ? ` ${quantityUnitName(b.kind as BillingMetric, b.unit)}` : "";
    if (b.freeAllowance && b.freeAllowance > 0 && b.rawQuantity !== undefined) {
      return `${formatNumber(b.rawQuantity)}${suffix}（免 ${formatNumber(b.freeAllowance)}，计 ${formatNumber(b.tokens)}）`;
    }
    return `${formatNumber(b.tokens)}${suffix}`;
  };

  const formatUnitPrice = (b: SnapshotBreakdownItem) => {
    if (!b.unit) return b.unitPrice;
    return `${b.unitPrice} ${unitSuffix(b.kind as BillingMetric, b.unit)}`;
  };

  return (
    <div ref={ref}>
      <div className="flex items-start justify-between gap-4 border-b border-stone-900/10 px-6 py-4">
        <div>
          <h2 className="text-base font-semibold">计费明细</h2>
          <p className="mt-0.5 font-mono text-xs text-stone-500">
            {props.model}
            {props.providerName ? <span className="text-stone-400"> · {props.providerName}</span> : null}
          </p>
        </div>
        <button type="button" onClick={onClose} className="btn-icon -mr-2" aria-label="关闭">
          <X className="size-4" />
        </button>
      </div>

      <div className="max-h-[65vh] space-y-4 overflow-y-auto px-6 py-5">
        {snap?.overflowed ? (
          <p className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-800">
            用量超出所有已配置的价格档，本次按该时段最贵的档兜底计费。请到模型上补充档位区间。
          </p>
        ) : null}

        {!snap ? (
          <p className="rounded-xl border border-dashed border-stone-900/15 px-3 py-6 text-center text-xs leading-relaxed text-stone-500">
            这条请求没有计费记录，因此没有单价明细。
            <br />
            常见原因：计费开关未开启、模型未配价格档，或主货币缺少积分汇率。
          </p>
        ) : (
          <>
            <div className="overflow-x-auto rounded-xl border border-stone-900/10">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-stone-900/10 text-stone-500">
                    <th className="px-3 py-2 text-left font-medium">计费维度</th>
                    <th className="px-3 py-2 text-right font-medium">{isRuleBased ? "用量" : imageBilling ? "张数" : "Token"}</th>
                    <th className="px-3 py-2 text-right font-medium">{isRuleBased ? "单价" : imageBilling ? "单价 / 张" : "单价 /M"}</th>
                    <th className="px-3 py-2 text-right font-medium">小计</th>
                  </tr>
                </thead>
                <tbody>
                  {snap.breakdown.map((b, idx) => (
                    <tr key={`${b.kind}-${idx}`} className={`border-b border-stone-900/5 last:border-0 ${b.tokens ? "" : "text-stone-400"}`}>
                      <td className="px-3 py-2">{b.label ?? BREAKDOWN_LABELS[b.kind] ?? b.kind}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{isRuleBased ? formatQty(b) : formatNumber(b.tokens)}</td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums">{isRuleBased ? formatUnitPrice(b) : b.unitPrice}</td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums">{money(b.amount, snap.currency ?? props.currency)}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="border-t border-stone-900/10 text-stone-800">
                    <td className="px-3 py-2" colSpan={3}>
                      合计
                      {multiplier !== 1 ? <span className="ml-1 text-amber-700">× {multiplier} 倍</span> : null}
                      {discount !== 1 ? <span className="ml-1 text-emerald-700">× {discount} 折扣</span> : null}
                    </td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums">{money(props.costOriginal, snap.currency ?? props.currency)}</td>
                  </tr>
                </tfoot>
              </table>
            </div>

            <dl className="space-y-2 text-xs">
              {snap.matchedRules?.length ? (
                <Line label="命中规则">
                  <span className="inline-flex flex-wrap justify-end gap-1">
                    {snap.matchedRules.map((r, i) => (
                      <span key={`${r}-${i}`} className="rounded-md bg-teal-700/10 px-1.5 py-0.5 text-[11px] text-teal-800">
                        {r}
                      </span>
                    ))}
                  </span>
                </Line>
              ) : null}
              <Line label="计费时段">{snap.period}</Line>
              <Line label="请求优先级档位">{snap.priorityTier ?? "未声明（按 1 倍）"}</Line>
              <Line label="供应商折扣">{discount === 1 ? "无" : `× ${discount}`}</Line>

              {/* 折算链路：token 计价模型才有，用来核对当时用的汇率 */}
              {snap.currency ? (
                <>
                  <Line label="原币费用">
                    {money(props.costOriginal, snap.currency)}
                    <span className="ml-1.5 text-stone-500">汇率 ×{snap.rateToBase ?? "—"}</span>
                  </Line>
                  <Line label="折主货币">{snap.amountBase ? money(snap.amountBase, snap.baseCurrency) : "—"}</Line>
                  <Line label="积分汇率">
                    {snap.creditRate ? (
                      <span>
                        1 {snap.baseCurrency ?? "主货币"} = {snap.creditRate} 积分
                      </span>
                    ) : (
                      "—"
                    )}
                  </Line>
                </>
              ) : null}

              <Line label="扣除积分">
                <span className="text-teal-800">{formatCreditAmount(props.creditsCharged)}</span>
                {props.balanceAfter !== null ? <span className="ml-1.5 text-stone-500">扣后余额 {formatCreditAmount(props.balanceAfter)}</span> : null}
              </Line>
            </dl>
          </>
        )}
      </div>

      <div className="flex justify-end border-t border-zinc-900/10 px-6 py-4">
        <button type="button" className="btn-ghost" onClick={onClose}>
          关闭
        </button>
      </div>
    </div>
  );
}

function Line({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-4 border-b border-zinc-900/5 pb-2 last:border-0">
      <dt className="shrink-0 text-zinc-500">{label}</dt>
      <dd className="text-right text-zinc-700">{children}</dd>
    </div>
  );
}
