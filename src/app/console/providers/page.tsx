import Link from "next/link";
import { Boxes, GitBranch, Pencil, Plus, Server } from "lucide-react";
import { FormDialog } from "@/components/form-dialog";
import { DeleteButton, ToggleSwitch } from "@/components/row-actions";
import { TagList } from "@/components/tag-badge";
import { EmptyState, PageHeader, Pill } from "@/components/ui";
import { createModel } from "@/lib/actions/models";
import { createProvider, deleteProvider, toggleProvider, updateProvider } from "@/lib/actions/providers";
import { API_TYPE_LABELS } from "@/lib/gateway/upstream";
import { getProvidersWithModels, getTags } from "@/lib/queries";
import { AddModelFields, ModelFields, ProviderFields } from "./fields";
import { ModelTable } from "./model-table";
import { RoutingOverview } from "./routing-overview";

const views = [
  { key: "models", title: "模型列表", Icon: Boxes },
  { key: "providers", title: "供应商管理", Icon: Server },
  { key: "routing", title: "路由总览", Icon: GitBranch },
];

export default async function ProvidersPage({ searchParams }: { searchParams: Promise<{ view?: string }> }) {
  const [providers, tags, { view }] = await Promise.all([getProvidersWithModels(), getTags(), searchParams]);
  const active = view === "providers" || view === "routing" ? view : "models";
  const tagMap = new Map(tags.map((t) => [t.id, t]));

  return (
    <>
      <PageHeader
        title="供应商与模型"
        description="管理上游服务，查看各供应商的模型价格和路由配置。"
        action={
          <div className="flex flex-wrap gap-2">
            <FormDialog title="添加供应商" wide action={createProvider} triggerClassName={providers.length && active === "models" ? "btn-ghost" : "btn-primary"} trigger={<><Plus className="size-4" />添加供应商</>}>
              <ProviderFields tags={tags} />
            </FormDialog>
            {providers.length > 0 && active === "models" && (
              <FormDialog title="添加模型" size="xl" preserveDraft action={createModel} trigger={<><Plus className="size-4" />添加模型</>}>
                <AddModelFields providers={providers.map(({ id, name, apiTypes }) => ({ id, name, apiTypes }))} tags={tags} />
              </FormDialog>
            )}
          </div>
        }
      />
      <nav aria-label="供应商与模型" className="mb-5 flex w-fit max-w-full gap-1 overflow-x-auto rounded-xl bg-zinc-900/5 p-1">
        {views.map(({ key, title, Icon }) => (
          <Link key={key} href={key === "models" ? "/console/providers" : `/console/providers?view=${key}`} aria-current={active === key ? "page" : undefined}
            className="inline-flex shrink-0 items-center gap-2 rounded-lg px-3 py-2 text-xs font-medium text-zinc-600 hover:text-teal-700 aria-[current=page]:bg-white aria-[current=page]:text-teal-700 aria-[current=page]:shadow-sm sm:px-4 sm:text-sm">
            <Icon className="hidden size-4 sm:block" />{title}
          </Link>
        ))}
      </nav>
      {providers.length === 0 ? (
        <section className="glass">
          <EmptyState icon={<Server className="size-5" />} title="还没有供应商" hint="添加 OpenAI、Anthropic 或任何兼容 API 的上游服务。" />
        </section>
      ) : active === "models" ? (
        <ModelTable providers={providers} />
      ) : active === "routing" ? (
        <RoutingOverview providers={providers} />
      ) : (
        <div className="space-y-5">
          {providers.map((p) => (
            <section key={p.id} className={`glass overflow-hidden transition ${p.enabled ? "" : "opacity-60"}`}>
              <header className="flex flex-wrap items-start justify-between gap-4 p-5">
                <div className="min-w-0 space-y-2">
                  <div className="flex items-center gap-3">
                    <h2 className="break-all text-base font-semibold">{p.name}</h2>
                    <ToggleSwitch enabled={p.enabled} onToggle={toggleProvider.bind(null, p.id)} label="启用供应商" />
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-500">
                    <code className="font-mono break-all">{p.baseUrl}</code>
                    <span className="text-zinc-400">·</span>
                    <code className="font-mono">{p.apiKeyHint}</code>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {p.apiTypes.map((t) => (
                      <Pill key={t} className="border-sky-500/25 bg-sky-500/10 text-sky-700">
                        {API_TYPE_LABELS[t]}
                      </Pill>
                    ))}
                    {p.tagIds.length > 0 ? <TagList ids={p.tagIds} tags={tagMap} /> : null}
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-1">
                  <Link href={{ pathname: "/console/providers", query: { provider: p.id } }} className="btn-ghost py-1.5 text-xs">
                    <Boxes className="size-3.5" />查看模型 ({p.models.length})
                  </Link>
                  <FormDialog title={`添加模型 · ${p.name}`} size="xl" preserveDraft action={createModel} triggerClassName="btn-ghost py-1.5 text-xs" trigger={<><Plus className="size-3.5" />模型</>}>
                    <ModelFields providerId={p.id} providerApiTypes={p.apiTypes} tags={tags} />
                  </FormDialog>
                  <FormDialog title="编辑供应商" wide action={updateProvider.bind(null, p.id)} triggerClassName="btn-icon" triggerLabel="编辑" trigger={<Pencil className="size-4" />}>
                    <ProviderFields provider={p} tags={tags} />
                  </FormDialog>
                  <DeleteButton onDelete={deleteProvider.bind(null, p.id)} confirmText={`删除供应商「${p.name}」及其全部模型？`} />
                </div>
              </header>
            </section>
          ))}
        </div>
      )}
    </>
  );
}
