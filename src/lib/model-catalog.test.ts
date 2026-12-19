import assert from "node:assert/strict";
import test from "node:test";
import type { PriceTier } from "./billing/pricing";
import { displayedOffers, priceRanges } from "./model-catalog";
import { summarizePricing, type ModelOffer } from "./model-pricing";

const tier: PriceTier = {
  id: "base", modelId: "m", period: "all", contextMin: 0, contextMax: null,
  inputPrice: "2", outputPrice: "10", cacheReadPrice: "0", cacheWritePrice: "0",
};
const model = { billingMode: "token", billingUnit: "token", currency: "USD", discount: "0.75", prices: [tier] } as const;
const primary: ModelOffer = { ...summarizePricing(model, false), providerId: "p1", name: "Provider", primary: true };

test("基础价取默认时段的首档，输入和输出均计入折扣", () => {
  const prices = [
    { ...tier, period: "a", outputPrice: "90" },
    { ...tier, contextMin: 128000, inputPrice: "5" },
    tier,
  ];
  const offer = summarizePricing({ ...model, prices }, false);
  assert.equal(offer.tiered, true);
  assert.deepEqual(offer.base, { input: 1.5, output: 7.5 });
});

test("默认价格只含优先路由，按供应商 ID 筛选也能显示同名备用供应商的价格", () => {
  const backup = { ...primary, providerId: "p2", primary: false, base: { input: 1, output: 3 } };
  const offers = [primary, backup];
  assert.deepEqual(displayedOffers(offers, ""), [primary]);
  assert.deepEqual(displayedOffers(offers, "p2"), [backup]);
  assert.deepEqual(displayedOffers(offers, "p3"), []);
});

test("价格区间不混合币种、积分或按张价格，按张计费不显示输入价格", () => {
  const offers: ModelOffer[] = [
    primary,
    { ...primary, base: { input: 0, output: 12 } },
    { ...primary, currency: "CNY" },
    { ...primary, currency: null, billingMode: "credit" },
    { ...primary, billingUnit: "image" },
  ];
  const output = [...priceRanges(offers, "output").values()];
  assert.equal(output.length, 4);
  assert.equal(output[0].low, 7.5);
  assert.equal(output[0].high, 12);
  const input = [...priceRanges(offers, "input").values()];
  assert.equal(input.length, 3);
  assert.equal(input[0].low, 0);
});

test("条件计费或无价格档时不将旧价格或零价作为基础价", () => {
  assert.equal(summarizePricing(model, true).base, null);
  assert.equal(summarizePricing({ ...model, prices: [] }, false).base, null);
});
