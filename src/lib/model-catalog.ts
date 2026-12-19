import type { ModelOffer } from "./model-pricing";

/** Without a filter only the highest-priority routes set the advertised price. */
export function displayedOffers(offers: ModelOffer[], provider: string) {
  return offers.filter((offer) => provider ? offer.providerId === provider : offer.primary);
}

export function priceRanges(offers: ModelOffer[], dimension: "input" | "output") {
  const ranges = new Map<string, { unit: ModelOffer; low: number; high: number }>();
  for (const offer of offers) {
    if (!offer.base || (dimension === "input" && offer.billingUnit === "image")) continue;
    const key = `${offer.billingUnit}:${offer.billingMode}:${offer.currency}`;
    const value = offer.base[dimension];
    const range = ranges.get(key);
    if (range) {
      range.low = Math.min(range.low, value);
      range.high = Math.max(range.high, value);
    } else {
      ranges.set(key, { unit: offer, low: value, high: value });
    }
  }
  return ranges;
}
