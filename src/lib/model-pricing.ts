import { ALL_PERIOD, type PriceTier } from "./billing/pricing";
import type { BillingMode, BillingUnit, CurrencyCode } from "./db/schema";

type Pricing = {
  billingMode: BillingMode;
  billingUnit: BillingUnit;
  currency: CurrencyCode | null;
  discount: string;
  prices: readonly PriceTier[];
};

/** Use the default period's first context band, even if another period sorts first. */
export function summarizePricing(model: Pricing, conditional: boolean) {
  const tiers = conditional ? [] : [...model.prices].sort((a, b) =>
    Number(a.period !== ALL_PERIOD) - Number(b.period !== ALL_PERIOD) || a.contextMin - b.contextMin,
  );
  const base = tiers[0];
  const discount = Number(model.discount);
  return {
    billingMode: model.billingMode,
    billingUnit: model.billingUnit,
    currency: model.currency,
    discount,
    conditional,
    tiered: tiers.length > 1,
    base: base ? { input: Number(base.inputPrice) * discount, output: Number(base.outputPrice) * discount } : null,
  };
}

export type ModelOffer = ReturnType<typeof summarizePricing> & {
  providerId: string;
  name: string;
  primary: boolean;
};
