import type { PriceTier } from "@/lib/billing/pricing";
import type { ModelOffer } from "@/lib/model-pricing";

const amount = new Intl.NumberFormat("zh-CN", { minimumFractionDigits: 2, maximumFractionDigits: 8 });
const credits = new Intl.NumberFormat("zh-CN", { maximumFractionDigits: 8 });

export function formatModelPrice(value: number, unit: ModelOffer) {
  const suffix = unit.billingUnit === "image" ? " / 张" : "";
  if (unit.billingMode === "credit") return `${credits.format(value)} 积分${suffix}`;
  const symbol = unit.currency === "USD" ? "$" : unit.currency === "CNY" ? "¥" : "";
  return `${symbol}${amount.format(value)}${suffix}`;
}

export function discountLabel(discount: number) {
  if (discount === 1) return "标准价";
  if (discount < 1) return `${Number((discount * 10).toFixed(2))} 折`;
  return `${Number(discount.toFixed(4))} 倍价格`;
}

const TOKEN_PRICES = [
  ["inputPrice", "输入"],
  ["outputPrice", "输出"],
  ["cacheReadPrice", "缓存命中"],
  ["cacheWritePrice", "缓存创建"],
] as const;
const IMAGE_PRICES = [["outputPrice", "每张图片"]] as const;

export function ModelPriceTiers({ offer, tiers }: { offer: ModelOffer; tiers: PriceTier[] }) {
  if (offer.conditional) {
    return <p className="p-5 text-sm text-zinc-600">条件计费 · 根据请求参数和实际用量匹配计费规则，无固定基础价。</p>;
  }
  if (!tiers.length) return <p className="p-5 text-sm text-zinc-500">暂未配置价格档。</p>;
  const image = offer.billingUnit === "image";
  const dimensions = image ? IMAGE_PRICES : TOKEN_PRICES;
  return (
    <div className="@container overflow-x-auto">
      <table className="table @max-2xl:block">
        <caption className="sr-only">{offer.name} 的价格档，单价为{image ? "每张图片" : "每百万 token"}</caption>
        <thead className="@max-2xl:sr-only">
          <tr className="whitespace-nowrap">
            <th>{image ? "时段" : "上下文 / 时段"}</th>
            {dimensions.map(([key, label]) => <th key={key} className="text-right">{label}</th>)}
          </tr>
        </thead>
        <tbody className="@max-2xl:block">
          {tiers.map((tier) => (
            <tr key={tier.id} className="@max-2xl:grid @max-2xl:grid-cols-2">
              <td className={image ? "" : "@max-2xl:col-span-2"}>
                {!image && (
                  <p className="tabular-nums @2xl:whitespace-nowrap">
                    {tier.contextMin.toLocaleString("en-US")} ≤ tokens {tier.contextMax === null ? "· 无上限" : `< ${tier.contextMax.toLocaleString("en-US")}`}
                  </p>
                )}
                <p className="text-xs text-zinc-500">{tier.period === "all" ? "默认时段" : tier.period}</p>
              </td>
              {dimensions.map(([key, label]) => (
                <td key={key} className="tabular-nums [overflow-wrap:anywhere] @2xl:text-right @2xl:whitespace-nowrap">
                  <span aria-hidden className="mb-1 block text-xs text-zinc-500 @2xl:hidden">{label}</span>
                  {offer.discount !== 1 && <del className="block text-xs text-zinc-500">{formatModelPrice(Number(tier[key]), offer)}</del>}
                  <span className="font-medium">{formatModelPrice(Number(tier[key]) * offer.discount, offer)}</span>
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
