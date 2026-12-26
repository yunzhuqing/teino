import { Boxes } from "lucide-react";
import { ModelCatalog } from "@/components/model-catalog";
import { EmptyState, PageHeader } from "@/components/ui";
import { getMyModels } from "@/lib/console";

export default async function MyModelsPage() {
  const { models } = await getMyModels();
  const providers = new Map<string, string>();
  const rows = models.map(({ name, suppliers }) => ({
    id: name,
    name,
    offers: suppliers.map(({ id, tiers, apiTypes, ...offer }) => {
      providers.set(offer.providerId, offer.name);
      return offer;
    }),
  }));
  return (
    <>
      <PageHeader title="模型广场" description="按供应商对比基础价格，点击模型查看协议、折扣和完整价格档。" />
      {rows.length ? (
        <ModelCatalog rows={rows} providers={providers} />
      ) : (
        <section className="glass">
          <EmptyState icon={<Boxes className="size-5" />} title="暂无可用模型" hint="请联系管理员开通模型访问权限。" />
        </section>
      )}
    </>
  );
}
