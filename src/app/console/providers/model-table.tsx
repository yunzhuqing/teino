import { ModelCatalog } from "@/components/model-catalog";
import { summarizePricing } from "@/lib/model-pricing";
import type { getProvidersWithModels } from "@/lib/queries";

type Providers = Awaited<ReturnType<typeof getProvidersWithModels>>;

export function ModelTable({ providers }: { providers: Providers }) {
  const grouped = new Map<string, { offers: Array<ReturnType<typeof summarizePricing> & { providerId: string; name: string; primary: boolean }>; statuses: string[] }>();
  for (const provider of providers) {
    for (const model of provider.models) {
      const tiers = model.prices.filter((tier) => tier.enabled);
      const entry = grouped.get(model.name) ?? { offers: [], statuses: [] };
      entry.offers.push({
        providerId: provider.id,
        name: provider.name,
        primary: true,
        ...summarizePricing({ ...model, prices: tiers }, !!model.billingRules),
      });
      if (!provider.enabled) entry.statuses.push("含停用供应商");
      if (!model.enabled) entry.statuses.push("含停用模型");
      grouped.set(model.name, entry);
    }
  }

  const rows = [...grouped].map(([name, entry]) => ({
    id: name,
    name,
    offers: entry.offers,
    status: [...new Set(entry.statuses)].join(" · ") || undefined,
  })).sort((a, b) => a.name.localeCompare(b.name));

  return <ModelCatalog admin rows={rows} providers={new Map(providers.map((provider) => [provider.id, provider.name]))} />;
}
