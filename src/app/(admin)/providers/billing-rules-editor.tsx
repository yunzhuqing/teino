"use client";

import { useState } from "react";
import { ArrowDown, ArrowUp, ChevronDown, Code2, Copy, Image, Layers, Plus, Search, Trash2, Video, Zap } from "lucide-react";
import {
  BILLING_PRESETS, METRIC_LABELS, billingConfigSchema, unitSuffix,
  type BillingBranch, type BillingConfig, type BillingRuleGroup,
} from "@/lib/billing/rules";
import { Conditions, DefaultFacts, conditionSummary, type FactEntry } from "./billing-conditions";
import { ChargeItemsEditor, newItem } from "./charge-items-editor";

const templates = [
  { key: "multimodal_llm", label: "多模态对话", icon: Layers },
  { key: "image_gen", label: "图片生成 / 编辑", icon: Image },
  { key: "video_gen", label: "视频生成", icon: Video },
] as const;

const starters: { name: string; branch: BillingBranch }[] = [
  { name: "上下文分档", branch: { when: { field: "contextTokens", op: "gte", value: 200000 }, items: [newItem("input_tokens"), newItem("output_tokens")] } },
  { name: "分辨率", branch: { when: { field: "resolution", op: "eq", value: "2K" }, items: [newItem("output_images")] } },
  { name: "按秒计费", branch: { items: [newItem("output_video_sec")] } },
  { name: "联网搜索", branch: { when: { field: "webSearch", op: "eq", value: true }, items: [newItem("web_search_calls")] } },
  { name: "按次计费", branch: { items: [newItem("requests")] } },
];
const small = "btn-ghost h-8 gap-1.5 px-2.5 text-xs";
const field = "input h-9 min-w-0 rounded-lg px-2.5 py-1 text-[13px]";

function RuleGroup({ group, index, currency, onChange, onDelete }: {
  group: BillingRuleGroup;
  index: number;
  currency: string;
  onChange: (group: BillingRuleGroup) => void;
  onDelete: () => void;
}) {
  const [active, setActive] = useState<number | null>(0);
  const branches = group.branches;
  const fallback = group.elseBranch;
  const firstOnly = group.mode === "first_match";
  const unconditional = branches.findIndex((b) => !b.when);
  const seen = new Set<string | undefined>();
  const duplicate = branches.findIndex((branch) => {
    const key = JSON.stringify(branch.when);
    if (seen.has(key)) return true;
    seen.add(key);
    return false;
  });
  const update = (patch: Partial<BillingRuleGroup>) => onChange({ ...group, ...patch });
  const insert = (at: number, branch: BillingBranch) => {
    const next = [...branches];
    next.splice(at, 0, branch);
    update({ branches: next });
    setActive(at);
  };
  const move = (from: number, to: number) => {
    const next = [...branches];
    next.splice(to, 0, ...next.splice(from, 1));
    update({ branches: next });
    setActive(to);
  };
  const rows: BillingBranch[] = fallback ? [...branches, fallback] : branches;
  return (
    <section className="overflow-hidden rounded-xl border border-zinc-900/10 bg-white/80">
      <div className="flex flex-wrap items-center gap-2 bg-zinc-50/90 p-3">
        <span className="flex size-6 shrink-0 items-center justify-center rounded-md bg-violet-100 text-xs font-semibold text-violet-700">{index + 1}</span>
        <input className={`${field} flex-1 font-medium`} maxLength={80} aria-label="规则组名称" placeholder="规则组名称" value={group.name ?? ""} onChange={(e) => update({ name: e.target.value })} />
        <select className={`${field} max-sm:order-last sm:w-auto`} value={group.mode} aria-label="组内匹配方式" onChange={(e) => update({ mode: e.target.value as BillingRuleGroup["mode"] })}>
          <option value="first_match">从上到下，只计首条匹配</option>
          <option value="all_match">所有匹配的规则累加</option>
        </select>
        <button type="button" className="btn-icon hover:text-rose-600" aria-label="删除规则组" title="删除规则组" onClick={onDelete}><Trash2 className="size-4" /></button>
      </div>
      {duplicate >= 0 && (
        <p className="bg-amber-50 px-3 py-2 text-xs text-amber-800">第 {duplicate + 1} 条与前面的条件相同，{firstOnly ? "当前顺序下不会生效" : "匹配时会重复累加费用"}。</p>
      )}
      {unconditional >= 0 && ((firstOnly && unconditional < rows.length - 1) || (!firstOnly && fallback)) && (
        <p className="bg-amber-50 px-3 py-2 text-xs text-amber-800">第 {unconditional + 1} 条适用于所有请求，{firstOnly ? "后续规则" : "兜底规则"}将不会生效。请检查条件。</p>
      )}
      {rows.map((branch, i) => {
        const isFallback = i === branches.length;
        const open = active === i;
        const items = branch.items ?? [];
        const first = items[0];
        const summary = isFallback ? "本组其他规则均未匹配" : conditionSummary(branch.when);
        const edit = (patch: Partial<BillingBranch>) => {
          const next = { ...branch, ...patch };
          if (isFallback) update({ elseBranch: next });
          else update({ branches: branches.map((r, j) => i === j ? next : r) });
        };
        return (
          <div key={isFallback ? "fallback" : i} className="border-t border-zinc-900/10">
            <div className={`flex flex-wrap items-center gap-1 px-2 py-1.5 ${open ? "bg-violet-50/80" : ""}`}>
              <button type="button" aria-expanded={open} className="flex min-w-0 flex-1 items-center gap-2 rounded-md px-1 py-1 text-left text-xs hover:text-violet-700 max-sm:basis-full" onClick={() => setActive(open ? null : i)}>
                <ChevronDown className={`size-4 shrink-0 text-zinc-500 transition ${open ? "" : "-rotate-90"}`} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium text-zinc-800">{isFallback ? "兜底" : `规则 ${i + 1}`}{branch.label && ` · ${branch.label}`}</span>
                  <span className="mt-0.5 block truncate text-zinc-500" title={summary}>{summary}</span>
                </span>
                <span className="max-w-[42%] truncate font-medium tabular-nums text-violet-700">
                  {items.length > 1 ? `${items.length} 项计费` : first ? `${first.unit === "flat" ? "固定费用" : METRIC_LABELS[first.metric]} ${first.unitPrice}${first.unit === "flat" ? "/次" : unitSuffix(first.metric, first.unit)}` : branch.children?.length ? "子规则组" : "无计费项"}
                </span>
              </button>
              {!isFallback && <>
                <button type="button" className="btn-icon disabled:opacity-25" aria-label="上移规则" title="上移" disabled={i === 0} onClick={() => move(i, i - 1)}><ArrowUp className="size-4" /></button>
                <button type="button" className="btn-icon disabled:opacity-25" aria-label="下移规则" title="下移" disabled={i === branches.length - 1} onClick={() => move(i, i + 1)}><ArrowDown className="size-4" /></button>
                <button type="button" className="btn-icon" aria-label="复制规则" title="复制规则" onClick={() => insert(i + 1, { ...branch, id: undefined, label: `${(branch.label || `规则 ${i + 1}`).slice(0, 75)} 副本` })}><Copy className="size-4" /></button>
              </>}
              <button type="button" className="btn-icon hover:text-rose-600" aria-label={isFallback ? "删除兜底规则" : "删除规则"} title="删除" onClick={() => {
                if (isFallback) update({ elseBranch: undefined });
                else update({ branches: branches.filter((_, j) => i !== j) });
                setActive(Math.max(0, Math.min(i, rows.length - 2)));
              }}><Trash2 className="size-4" /></button>
            </div>
            <div hidden={!open} className="space-y-3 p-3 sm:px-4" onInvalidCapture={() => setActive(i)}>
              <label className="flex items-center gap-2 text-xs text-zinc-600">
                <span className="shrink-0">规则名称</span>
                <input className={field} maxLength={80} value={branch.label ?? ""} placeholder="可选，用于计费明细" onChange={(e) => edit({ label: e.target.value })} />
              </label>
              {!isFallback && <Conditions when={branch.when} onChange={(when) => edit({ when })} />}
              <div className="border-t border-dashed border-zinc-900/10 pt-2">
                <ChargeItemsEditor items={items} currency={currency} onChange={(items) => edit({ items })} />
              </div>
              {!!branch.children?.length && <p className="text-xs text-violet-700">另含 {branch.children.length} 个子规则组，可在 JSON 中编辑。</p>}
            </div>
          </div>
        );
      })}
      <div className="flex flex-wrap gap-2 border-t border-zinc-900/10 p-3">
        <button type="button" className={`${small} text-violet-700`} onClick={() => insert(firstOnly && unconditional >= 0 ? unconditional : branches.length, {
          when: { field: "resolution", op: "eq", value: "" }, items: [newItem(branches[0]?.items?.[0]?.metric ?? "input_text_tokens")],
        })}><Plus className="size-3.5" />添加规则</button>
        {!fallback && <button type="button" className={small} onClick={() => {
          update({ elseBranch: { label: "其他情况", items: [newItem(branches[0]?.items?.[0]?.metric ?? "input_text_tokens")] } });
          setActive(branches.length);
        }}><Plus className="size-3.5" />添加兜底规则</button>}
      </div>
    </section>
  );
}

function readJson(raw: string) {
  try {
    const result = billingConfigSchema.safeParse(JSON.parse(raw));
    if (result.success) return { config: result.data, error: "" };
    const issue = result.error.issues[0];
    return { error: `请检查 ${issue.path.join(".") || "计费配置"} · ${issue.message}` };
  } catch {
    return { error: "JSON 格式错误，请检查括号、引号和逗号。" };
  }
}

export function BillingRulesEditor({ defaultValue, currency }: { defaultValue?: BillingConfig | null; currency: string }) {
  const [groups, setGroups] = useState(defaultValue?.groups ?? []);
  const [facts, setFacts] = useState<FactEntry[]>(() => Object.entries(defaultValue?.defaultFacts ?? {}));
  const [defaultItems, setDefaultItems] = useState(defaultValue?.defaultItems ?? []);
  const [json, setJson] = useState<string | null>(null);
  const [revision, setRevision] = useState(0);
  const config: BillingConfig = {
    version: 1, groups,
    defaultFacts: facts.length ? Object.fromEntries(facts) : undefined,
    defaultItems: defaultItems.length ? defaultItems : undefined,
  };
  const parsed = json === null ? null : readJson(json);
  const current = parsed ? parsed.config : config;
  const empty = !current?.groups.length && !current?.defaultItems?.length;
  const hasCharges = current?.defaultItems?.length || current?.groups.some((g) =>
    [...g.branches, g.elseBranch].some((b) => b?.items?.length || b?.children?.length),
  );
  const error = parsed?.error || (!hasCharges ? "请添加计费项或切回标准价格档。" : "");
  const load = (next: BillingConfig) => {
    setGroups(next.groups);
    setFacts(Object.entries(next.defaultFacts ?? {}));
    setDefaultItems(next.defaultItems ?? []);
    setJson(null);
    setRevision((n) => n + 1);
  };
  const addGroup = (starter?: typeof starters[number]) => {
    setGroups([...groups, {
      name: starter?.name ?? `规则组 ${groups.length + 1}`,
      mode: "first_match",
      branches: [starter?.branch ?? { items: [newItem("input_text_tokens")] }],
    }]);
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        {json === null && templates.map(({ key, label, icon: Icon }) => (
          <button type="button" key={key} className={small} title={BILLING_PRESETS[key].description} onClick={() => {
            if ((!empty || facts.length) && !window.confirm(`使用「${label}」模板将替换当前规则、默认参数和默认计费项。确定替换？`)) return;
            load(BILLING_PRESETS[key].config);
          }}><Icon className="size-3.5 text-violet-600" />{label}</button>
        ))}
        <button type="button" className={`${small} ml-auto`} onClick={(event) => {
          if (json === null) {
            // 默认参数以键值对存储，进入 JSON 前先阻止空键或重名覆盖。
            const invalid = event.currentTarget.closest("fieldset")?.querySelector<HTMLInputElement>("[data-default-facts] :invalid");
            if (invalid) {
              invalid.reportValidity();
              return;
            }
            setJson(JSON.stringify(config, null, 2));
          }
          else if (parsed?.config) load(parsed.config);
        }}><Code2 className="size-4" />{json === null ? "JSON" : "返回可视化"}</button>
      </div>
      {json !== null ? (
        <div className="space-y-2">
          <textarea className="input font-mono text-xs" aria-label="计费规则 JSON" rows={16} spellCheck={false} value={json}
            ref={(node) => { node?.setCustomValidity(error); }} onChange={(e) => setJson(e.target.value)} />
          {error && <p className="text-xs text-rose-600" role="alert">{error}</p>}
          <button type="button" className={small} onClick={() => setJson(null)}>放弃 JSON 修改</button>
        </div>
      ) : (
        <div className="space-y-3" key={revision}>
          <p className="text-xs leading-5 text-zinc-500">模板含示例单价，请按供应商报价修改。每项单独选单位，各组费用相加后乘请求倍率和折扣。</p>
          {groups.map((group, i) => (
            <RuleGroup key={i} group={group} index={i} currency={currency}
              onChange={(next) => setGroups(groups.map((g, j) => i === j ? next : g))}
              onDelete={() => {
                if (window.confirm(`确定删除「${group.name || `规则组 ${i + 1}`}」及其全部规则？`)) setGroups(groups.filter((_, j) => i !== j));
              }} />
          ))}
          <div className="flex flex-wrap items-center gap-2 rounded-xl border border-dashed border-violet-300 bg-violet-50/50 p-3">
            <span className="inline-flex items-center gap-1 text-xs font-medium text-violet-800"><Zap className="size-3.5" />快速添加</span>
            {starters.map((s) => <button type="button" className={small} key={s.name} onClick={() => addGroup(s)}>{s.name === "联网搜索" && <Search className="size-3.5" />}{s.name}</button>)}
            <button type="button" className={`${small} text-violet-700`} onClick={() => addGroup()}><Plus className="size-3.5" />自定义规则组</button>
            {error && <input className="sr-only" aria-label="计费规则" required tabIndex={-1} ref={(node) => { node?.setCustomValidity(error); }} />}
            {!empty && error && <p className="w-full text-xs text-rose-600" role="alert">{error}</p>}
          </div>
          <details className="group/default rounded-xl border border-zinc-900/10 bg-white/60 px-3">
            <summary className="flex cursor-pointer items-center gap-2 py-3 text-xs font-medium text-zinc-700">
              <ChevronDown className="size-4 -rotate-90 transition group-open/default:rotate-0" />默认参数（{facts.length}）与默认计费项（{defaultItems.length}）
            </summary>
            <div className="space-y-3 pb-3 text-xs text-zinc-500">
              <p>请求未传对应字段时，使用以下默认参数匹配条件。</p>
              <div data-default-facts><DefaultFacts entries={facts} onChange={setFacts} /></div>
              <p className="border-t border-zinc-900/10 pt-3">所有规则组都未产生计费项时，使用以下默认计费项。</p>
              <ChargeItemsEditor items={defaultItems} currency={currency} onChange={setDefaultItems} />
            </div>
          </details>
        </div>
      )}
      <input type="hidden" name="billingRules" value={JSON.stringify(current ?? null)} />
    </div>
  );
}
