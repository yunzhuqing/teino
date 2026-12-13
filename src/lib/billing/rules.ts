import { z } from "zod";
import { chargeQuantity, parseAmount, type ChargeUnit, type Scaled } from "./money";

/**
 * 通用多模态计费规则引擎（纯函数，无 IO，可直接单测）。
 *
 * 核心模型：
 * 1. BillingFacts：一次请求的属性事实（时段、上下文长度、分辨率、质量、视频秒数、是否含参考视频、自定义字段等），
 *    用于条件匹配；模型可在 defaultFacts 中声明缺省值，请求未传时自动补齐。
 * 2. UsageMetrics：多模态计量维度（文本/图片/音频/视频 token、图片张数、音视频秒数、搜索次数等），
 *    用于按单价逐项计费。
 * 3. BillingConfig：
 *    - groups：多个规则组按顺序累加（支持「基础计费 + 附加费」自由组合）。
 *    - 每组支持两种模式：
 *      · first_match（if / else-if / else）：自上而下命中第一条条件为真的分支，都不命中走 elseBranch。
 *      · all_match（组合累加）：所有条件为真的分支全部生效累加，都不命中走 elseBranch。
 *    - 每个分支既可产出计费项 items，也可继续嵌套子规则组 children（支持任意深度 if-else 嵌套）。
 *    - defaultItems：当所有规则组都未产出任何计费项时的模型默认兜底计费配置。
 */

export const BILLING_METRICS = [
  "input_text_tokens",
  "input_image_tokens",
  "input_audio_tokens",
  "input_video_tokens",
  "input_tokens",
  "cache_read_tokens",
  "cache_write_tokens",
  "output_text_tokens",
  "output_reasoning_tokens",
  "output_image_tokens",
  "output_audio_tokens",
  "output_tokens",
  "input_images",
  "output_images",
  "input_audio_sec",
  "input_video_sec",
  "output_video_sec",
  "output_videos",
  "web_search_calls",
  "requests",
] as const;
export type BillingMetric = (typeof BILLING_METRICS)[number];

export const CHARGE_UNITS = ["per_1m", "per_1k", "per_unit", "flat"] as const;

export const CONDITION_OPS = ["eq", "neq", "gt", "gte", "lt", "lte", "in", "not_in", "exists", "not_exists"] as const;
export type ConditionOp = (typeof CONDITION_OPS)[number];

export type FactPrimitive = string | number | boolean;
export type ConditionValue = FactPrimitive | FactPrimitive[];

export type BillingCondition =
  | { all: BillingCondition[] }
  | { any: BillingCondition[] }
  | { not: BillingCondition }
  | { field: string; op: ConditionOp; value?: ConditionValue };

export interface BillingChargeItem {
  metric: BillingMetric;
  unit: ChargeUnit;
  /** 单价字符串（1e-8 标度），币种或积分由模型决定 */
  unitPrice: string;
  /** 免费额度：例如输入图片前 2 张免费 -> freeAllowance: 2 */
  freeAllowance?: number;
  /** 最低计费量（扣减免费额度后且 > 0 时生效）：例如视频不足 5 秒按 5 秒计 -> minBillable: 5 */
  minBillable?: number;
  /** 自定义展示名（不填则使用 METRIC_LABELS[metric]） */
  label?: string;
}

export interface BillingBranchBody {
  label?: string;
  items?: BillingChargeItem[];
  children?: BillingRuleGroup[];
}

export interface BillingBranch extends BillingBranchBody {
  id?: string;
  /** 省略表示无条件命中 */
  when?: BillingCondition;
}

export interface BillingRuleGroup {
  id?: string;
  name?: string;
  /** first_match = if / else-if / else；all_match = 满足条件的分支全部累加 */
  mode: "first_match" | "all_match";
  branches: BillingBranch[];
  elseBranch?: BillingBranchBody;
}

export interface BillingConfig {
  version: 1;
  /** 模型默认请求事实：当请求未提供某参数（如 resolution / quality / durationSec）时补齐 */
  defaultFacts?: Record<string, FactPrimitive>;
  /** 规则组列表：多组之间累加，组内支持 if-else 或全部匹配 */
  groups: BillingRuleGroup[];
  /** 模型默认兜底计费项：没有任何规则分支产出计费项时生效 */
  defaultItems?: BillingChargeItem[];
}

/** 请求事实：用于条件求值 */
export interface BillingFacts {
  period?: string;
  contextTokens?: number;
  priorityTier?: string | null;
  operation?: string;
  resolution?: string;
  size?: string;
  quality?: string;
  aspectRatio?: string;
  durationSec?: number;
  hasReferenceVideo?: boolean;
  hasReferenceImage?: boolean;
  hasAudio?: boolean;
  generateAudio?: boolean;
  webSearch?: boolean;
  thinking?: boolean;
  inputImages?: number;
  outputImages?: number;
  /** 任意扩展条件（模型特定参数） */
  extras?: Record<string, FactPrimitive>;
  [key: string]: unknown;
}

/** 多模态用量：用于逐项计费 */
export type UsageMetrics = Partial<Record<BillingMetric, number>>;

/** 写入 request_logs.usage_detail 的结构 */
export interface UsageDetail {
  metrics: UsageMetrics;
  facts?: Record<string, FactPrimitive>;
}

export interface RuleBreakdownItem {
  metric: BillingMetric;
  label: string;
  unit: ChargeUnit;
  /** 原始用量 */
  rawQuantity: number;
  /** 免费抵扣量 */
  freeAllowance: number;
  /** 实际参与计费的量（扣减免费额度并套用最低计费量后） */
  billableQuantity: number;
  unitPrice: string;
  amount: Scaled;
}

export interface RuleEvalResult {
  breakdown: RuleBreakdownItem[];
  totalScaled: Scaled;
  matchedRules: string[];
  usedDefault: boolean;
  effectiveFacts: Record<string, FactPrimitive>;
}

export const METRIC_LABELS: Record<BillingMetric, string> = {
  input_text_tokens: "输入文本 Token",
  input_image_tokens: "输入图片 Token",
  input_audio_tokens: "输入音频 Token",
  input_video_tokens: "输入视频 Token",
  input_tokens: "输入 Token",
  cache_read_tokens: "缓存命中 Token",
  cache_write_tokens: "缓存创建 Token",
  output_text_tokens: "输出文本 Token",
  output_reasoning_tokens: "输出思考 Token",
  output_image_tokens: "输出图片 Token",
  output_audio_tokens: "输出音频 Token",
  output_tokens: "输出 Token",
  input_images: "输入图片张数",
  output_images: "输出图片张数",
  input_audio_sec: "输入音频秒数",
  input_video_sec: "输入视频秒数",
  output_video_sec: "输出视频秒数",
  output_videos: "输出视频条数",
  web_search_calls: "联网搜索次数",
  requests: "按次计费",
};

export const METRIC_DEFAULT_UNIT: Record<BillingMetric, ChargeUnit> = {
  input_text_tokens: "per_1m",
  input_image_tokens: "per_1m",
  input_audio_tokens: "per_1m",
  input_video_tokens: "per_1m",
  input_tokens: "per_1m",
  cache_read_tokens: "per_1m",
  cache_write_tokens: "per_1m",
  output_text_tokens: "per_1m",
  output_reasoning_tokens: "per_1m",
  output_image_tokens: "per_1m",
  output_audio_tokens: "per_1m",
  output_tokens: "per_1m",
  input_images: "per_unit",
  output_images: "per_unit",
  input_audio_sec: "per_unit",
  input_video_sec: "per_unit",
  output_video_sec: "per_unit",
  output_videos: "per_unit",
  web_search_calls: "per_unit",
  requests: "flat",
};

export const CHARGE_UNIT_LABELS: Record<ChargeUnit, string> = {
  per_1m: "/M",
  per_1k: "/K",
  per_unit: "/单位",
  flat: "固定",
};

export function unitSuffix(metric: BillingMetric, unit: ChargeUnit): string {
  if (unit === "per_1m") return "/M";
  if (unit === "per_1k") return "/K";
  if (unit === "flat") return "次(固定)";
  if (metric === "input_images" || metric === "output_images") return "/张";
  if (metric === "input_audio_sec" || metric === "input_video_sec" || metric === "output_video_sec") return "/秒";
  if (metric === "output_videos") return "/条";
  if (metric === "web_search_calls" || metric === "requests") return "/次";
  return "/单位";
}

export function quantityUnitName(metric: BillingMetric, unit: ChargeUnit): string {
  if (unit === "per_1m" || unit === "per_1k") return "Token";
  if (metric === "input_images" || metric === "output_images") return "张";
  if (metric === "input_audio_sec" || metric === "input_video_sec" || metric === "output_video_sec") return "秒";
  if (metric === "output_videos") return "条";
  return "次";
}

export const CONDITION_OP_LABELS: Record<ConditionOp, string> = {
  eq: "等于 (=)",
  neq: "不等于 (≠)",
  gt: "大于 (>)",
  gte: "大于等于 (≥)",
  lt: "小于 (<)",
  lte: "小于等于 (≤)",
  in: "属于 (in)",
  not_in: "不属于 (not in)",
  exists: "存在",
  not_exists: "不存在",
};

/** 常用条件字段建议（编辑器下拉可用，也支持输入任意自定义字段名） */
export const FACT_FIELD_SUGGESTIONS: Array<{ key: string; label: string; hint: string }> = [
  { key: "period", label: "时段 (period)", hint: "all / peak / off-peak" },
  { key: "contextTokens", label: "上下文 Token (contextTokens)", hint: "如 200000" },
  { key: "operation", label: "操作类型 (operation)", hint: "chat / image_generate / image_edit / video_generate" },
  { key: "resolution", label: "分辨率 (resolution)", hint: "480p / 720p / 1080p / 1K / 2K / 4K" },
  { key: "size", label: "图片尺寸 (size)", hint: "1024x1024 / 1536x1024" },
  { key: "quality", label: "图片质量 (quality)", hint: "low / medium / high / hd" },
  { key: "aspectRatio", label: "宽高比 (aspectRatio)", hint: "16:9 / 1:1 / 9:16" },
  { key: "durationSec", label: "视频时长秒 (durationSec)", hint: "如 5 / 10" },
  { key: "hasReferenceVideo", label: "含参考视频 (hasReferenceVideo)", hint: "true / false" },
  { key: "hasReferenceImage", label: "含参考图片 (hasReferenceImage)", hint: "true / false" },
  { key: "hasAudio", label: "含输入音频 (hasAudio)", hint: "true / false" },
  { key: "generateAudio", label: "生成音频 (generateAudio)", hint: "true / false" },
  { key: "webSearch", label: "启用联网搜索 (webSearch)", hint: "true / false" },
  { key: "thinking", label: "启用思考模式 (thinking)", hint: "true / false" },
  { key: "inputImages", label: "输入图片张数 (inputImages)", hint: "如 3" },
  { key: "outputImages", label: "输出图片张数 (outputImages)", hint: "如 1" },
];

/** 将模型 defaultFacts 与本次请求 facts 合并，扁平化为可查询的原始值表 */
export function mergeFacts(defaultFacts: Record<string, FactPrimitive> | undefined, facts: BillingFacts): Record<string, FactPrimitive> {
  const out: Record<string, FactPrimitive> = {};
  if (defaultFacts) {
    for (const [k, v] of Object.entries(defaultFacts)) {
      if (typeof v === "string" || typeof v === "number" || typeof v === "boolean") out[k] = v;
    }
  }
  const put = (k: string, v: unknown) => {
    if (v === undefined || v === null || v === "") return;
    if (typeof v === "string" || typeof v === "number" || typeof v === "boolean") out[k] = v;
  };
  if (facts.extras) {
    for (const [k, v] of Object.entries(facts.extras)) put(k, v);
  }
  for (const [k, v] of Object.entries(facts)) {
    if (k === "extras") continue;
    put(k, v);
  }
  return out;
}

/** 按字段名读取事实值，支持 extras.foo 或直接 foo */
function readFact(facts: Record<string, FactPrimitive>, field: string): FactPrimitive | undefined {
  if (field in facts) return facts[field];
  if (field.startsWith("extras.")) {
    const sub = field.slice(7);
    if (sub in facts) return facts[sub];
  }
  return undefined;
}

function toNum(v: unknown): number | null {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string" && v.trim() !== "") {
    const n = Number(v);
    if (Number.isFinite(n)) return n;
  }
  return null;
}

function looseEqual(a: FactPrimitive | undefined, b: FactPrimitive | undefined): boolean {
  if (a === b) return true;
  if (a === undefined || b === undefined) return false;
  if (typeof a === "boolean" || typeof b === "boolean") {
    return String(a).toLowerCase() === String(b).toLowerCase();
  }
  const na = toNum(a);
  const nb = toNum(b);
  if (na !== null && nb !== null) return na === nb;
  return String(a).toLowerCase() === String(b).toLowerCase();
}

const MAX_DEPTH = 12;

/** 递归求值条件表达式 */
export function evalCondition(cond: BillingCondition | undefined, facts: Record<string, FactPrimitive>, depth = 0): boolean {
  if (!cond) return true;
  if (depth > MAX_DEPTH) return false;
  if ("all" in cond) return cond.all.every((c) => evalCondition(c, facts, depth + 1));
  if ("any" in cond) return cond.any.length === 0 ? true : cond.any.some((c) => evalCondition(c, facts, depth + 1));
  if ("not" in cond) return !evalCondition(cond.not, facts, depth + 1);

  const actual = readFact(facts, cond.field);
  switch (cond.op) {
    case "exists":
      return actual !== undefined;
    case "not_exists":
      return actual === undefined;
    case "eq":
      return !Array.isArray(cond.value) && looseEqual(actual, cond.value);
    case "neq":
      return !Array.isArray(cond.value) && !looseEqual(actual, cond.value);
    case "gt":
    case "gte":
    case "lt":
    case "lte": {
      const a = toNum(actual);
      const b = toNum(Array.isArray(cond.value) ? undefined : cond.value);
      if (a === null || b === null) return false;
      if (cond.op === "gt") return a > b;
      if (cond.op === "gte") return a >= b;
      if (cond.op === "lt") return a < b;
      return a <= b;
    }
    case "in": {
      if (actual === undefined) return false;
      const list = Array.isArray(cond.value) ? cond.value : cond.value !== undefined ? [cond.value] : [];
      return list.some((item) => looseEqual(actual, item));
    }
    case "not_in": {
      if (actual === undefined) return true;
      const list = Array.isArray(cond.value) ? cond.value : cond.value !== undefined ? [cond.value] : [];
      return !list.some((item) => looseEqual(actual, item));
    }
    default:
      return false;
  }
}

/** 解析单个计量维度的数值（当上游未拆分文本/多模态 token 时自动从总量回退） */
export function resolveMetricQuantity(metrics: UsageMetrics, metric: BillingMetric): number {
  if (metric === "requests") return 1;
  const direct = metrics[metric];
  if (direct !== undefined && Number.isFinite(direct)) return Math.max(0, direct);

  if (metric === "input_text_tokens") {
    const total = metrics.input_tokens ?? 0;
    const nonText = (metrics.input_image_tokens ?? 0) + (metrics.input_audio_tokens ?? 0) + (metrics.input_video_tokens ?? 0);
    return Math.max(0, total - nonText);
  }
  if (metric === "output_text_tokens") {
    const total = metrics.output_tokens ?? 0;
    const nonText = (metrics.output_image_tokens ?? 0) + (metrics.output_audio_tokens ?? 0) + (metrics.output_reasoning_tokens ?? 0);
    return Math.max(0, total - nonText);
  }
  if (metric === "input_tokens") {
    return (metrics.input_text_tokens ?? 0) + (metrics.input_image_tokens ?? 0) + (metrics.input_audio_tokens ?? 0) + (metrics.input_video_tokens ?? 0);
  }
  if (metric === "output_tokens") {
    return (metrics.output_text_tokens ?? 0) + (metrics.output_reasoning_tokens ?? 0) + (metrics.output_image_tokens ?? 0) + (metrics.output_audio_tokens ?? 0);
  }
  return 0;
}

/** 执行单条计费项 */
function evalChargeItem(item: BillingChargeItem, metrics: UsageMetrics): RuleBreakdownItem {
  const rawQuantity = item.unit === "flat" ? 1 : resolveMetricQuantity(metrics, item.metric);
  const freeAllowance = item.unit === "flat" ? 0 : Math.max(0, item.freeAllowance ?? 0);
  const afterFree = item.unit === "flat" ? 1 : Math.max(0, rawQuantity - freeAllowance);
  const minBillable = item.unit === "flat" ? 0 : Math.max(0, item.minBillable ?? 0);
  const billableQuantity = item.unit === "flat" ? 1 : afterFree > 0 && minBillable > 0 ? Math.max(afterFree, minBillable) : afterFree;
  const amount = chargeQuantity(billableQuantity, parseAmount(item.unitPrice), item.unit);

  return {
    metric: item.metric,
    label: item.label?.trim() || METRIC_LABELS[item.metric],
    unit: item.unit,
    rawQuantity,
    freeAllowance: rawQuantity > 0 ? Math.min(rawQuantity, freeAllowance) : 0,
    billableQuantity,
    unitPrice: item.unitPrice,
    amount,
  };
}

/** 递归执行规则组列表 */
function collectGroupItems(
  groups: readonly BillingRuleGroup[],
  facts: Record<string, FactPrimitive>,
  outItems: BillingChargeItem[],
  matchedRules: string[],
  depth = 0,
): void {
  if (depth > MAX_DEPTH) return;
  for (const group of groups) {
    const prefix = group.name?.trim() ? `${group.name.trim()}: ` : "";
    let matchedAny = false;

    for (const branch of group.branches) {
      if (!evalCondition(branch.when, facts)) continue;
      matchedAny = true;
      if (branch.label?.trim()) matchedRules.push(`${prefix}${branch.label.trim()}`);
      if (branch.items?.length) outItems.push(...branch.items);
      if (branch.children?.length) collectGroupItems(branch.children, facts, outItems, matchedRules, depth + 1);
      if (group.mode === "first_match") break;
    }

    if (!matchedAny && group.elseBranch) {
      if (group.elseBranch.label?.trim()) matchedRules.push(`${prefix}${group.elseBranch.label.trim()}`);
      else if (group.name?.trim()) matchedRules.push(`${group.name.trim()}: else`);
      if (group.elseBranch.items?.length) outItems.push(...group.elseBranch.items);
      if (group.elseBranch.children?.length) collectGroupItems(group.elseBranch.children, facts, outItems, matchedRules, depth + 1);
    }
  }
}

/**
 * 对给定请求事实与多模态用量执行通用计费规则。
 * 若所有规则组都未产出任何计费项，自动回退到模型的 defaultItems；若仍为空则返回 null。
 */
export function evaluateBillingRules(config: BillingConfig, facts: BillingFacts, metrics: UsageMetrics): RuleEvalResult | null {
  const effectiveFacts = mergeFacts(config.defaultFacts, facts);
  const collected: BillingChargeItem[] = [];
  const matchedRules: string[] = [];

  collectGroupItems(config.groups, effectiveFacts, collected, matchedRules);

  let usedDefault = false;
  if (collected.length === 0 && config.defaultItems && config.defaultItems.length > 0) {
    collected.push(...config.defaultItems);
    matchedRules.push("默认计费");
    usedDefault = true;
  }

  if (collected.length === 0) return null;

  const breakdown: RuleBreakdownItem[] = [];
  let totalScaled = 0n;
  for (const item of collected) {
    const row = evalChargeItem(item, metrics);
    totalScaled += row.amount;
    breakdown.push(row);
  }

  return { breakdown, totalScaled, matchedRules, usedDefault, effectiveFacts };
}

/* ---------------- Zod 校验（供 server action 与编辑器共用） ---------------- */

const primitiveSchema = z.union([z.string(), z.number().finite(), z.boolean()]);

const priceStringSchema = z
  .string()
  .trim()
  .refine((v) => /^\d+(\.\d{1,8})?$/.test(v), "单价必须是不超过 8 位小数的非负数");

export const billingConditionSchema: z.ZodType<BillingCondition> = z.lazy(() =>
  z.union([
    z.object({ all: z.array(billingConditionSchema) }),
    z.object({ any: z.array(billingConditionSchema) }),
    z.object({ not: billingConditionSchema }),
    z.object({
      field: z.string().trim().min(1, "条件字段不能为空").max(80),
      op: z.enum(CONDITION_OPS),
      value: z.union([primitiveSchema, z.array(primitiveSchema)]).optional(),
    }),
  ]),
);

export const billingChargeItemSchema: z.ZodType<BillingChargeItem> = z.object({
  metric: z.enum(BILLING_METRICS),
  unit: z.enum(CHARGE_UNITS),
  unitPrice: priceStringSchema,
  freeAllowance: z.number().min(0).optional(),
  minBillable: z.number().min(0).optional(),
  label: z.string().trim().max(80).optional(),
});

export const billingRuleGroupSchema: z.ZodType<BillingRuleGroup> = z.lazy(() =>
  z.object({
    id: z.string().max(60).optional(),
    name: z.string().trim().max(80).optional(),
    mode: z.enum(["first_match", "all_match"]).default("first_match"),
    branches: z.array(
      z.object({
        id: z.string().max(60).optional(),
        label: z.string().trim().max(80).optional(),
        when: billingConditionSchema.optional(),
        items: z.array(billingChargeItemSchema).optional(),
        children: z.array(billingRuleGroupSchema).optional(),
      }),
    ),
    elseBranch: z
      .object({
        label: z.string().trim().max(80).optional(),
        items: z.array(billingChargeItemSchema).optional(),
        children: z.array(billingRuleGroupSchema).optional(),
      })
      .optional(),
  }),
);

export const billingConfigSchema: z.ZodType<BillingConfig> = z.object({
  version: z.literal(1),
  defaultFacts: z.record(z.string().trim().min(1).max(80), primitiveSchema).optional(),
  groups: z.array(billingRuleGroupSchema),
  defaultItems: z.array(billingChargeItemSchema).optional(),
});

/** 内置场景模板（供后台编辑器一键套用） */
export const BILLING_PRESETS: Record<"multimodal_llm" | "image_gen" | "video_gen", { name: string; description: string; config: BillingConfig }> = {
  multimodal_llm: {
    name: "多模态 LLM（文本/图片/音频/视频 + 搜索附加费）",
    description: "按上下文长度 if-else 分档，细算文本/图片/音频/视频与缓存 token，命中联网搜索时额外累加按次费用",
    config: {
      version: 1,
      groups: [
        {
          id: "ctx-tier",
          name: "上下文分档",
          mode: "first_match",
          branches: [
            {
              id: "short",
              label: "上下文 < 200K",
              when: { field: "contextTokens", op: "lt", value: 200_000 },
              items: [
                { metric: "input_text_tokens", unit: "per_1m", unitPrice: "2" },
                { metric: "input_image_tokens", unit: "per_1m", unitPrice: "2" },
                { metric: "input_audio_tokens", unit: "per_1m", unitPrice: "10" },
                { metric: "input_video_sec", unit: "per_unit", unitPrice: "0.01" },
                { metric: "cache_read_tokens", unit: "per_1m", unitPrice: "0.2" },
                { metric: "output_text_tokens", unit: "per_1m", unitPrice: "10" },
                { metric: "output_image_tokens", unit: "per_1m", unitPrice: "30" },
              ],
            },
          ],
          elseBranch: {
            label: "长上下文 ≥ 200K",
            items: [
              { metric: "input_text_tokens", unit: "per_1m", unitPrice: "4" },
              { metric: "input_image_tokens", unit: "per_1m", unitPrice: "4" },
              { metric: "input_audio_tokens", unit: "per_1m", unitPrice: "20" },
              { metric: "input_video_sec", unit: "per_unit", unitPrice: "0.02" },
              { metric: "cache_read_tokens", unit: "per_1m", unitPrice: "0.4" },
              { metric: "output_text_tokens", unit: "per_1m", unitPrice: "15" },
              { metric: "output_image_tokens", unit: "per_1m", unitPrice: "30" },
            ],
          },
        },
        {
          id: "search-addon",
          name: "联网搜索附加费",
          mode: "all_match",
          branches: [
            {
              id: "web-search",
              label: "Google / Web Search",
              when: { field: "webSearch", op: "eq", value: true },
              items: [{ metric: "web_search_calls", unit: "per_unit", unitPrice: "0.035" }],
            },
          ],
        },
      ],
    },
  },
  image_gen: {
    name: "图片生成 / 编辑（按分辨率与质量 if-else + 输入图前 2 张免费）",
    description: "不同分辨率/质量走不同输出单价，叠加输入文本 token 与超出免费额度的参考图费用",
    config: {
      version: 1,
      defaultFacts: { quality: "medium", resolution: "1K", size: "1024x1024" },
      groups: [
        {
          id: "image-output",
          name: "输出图片分档",
          mode: "first_match",
          branches: [
            {
              id: "4k-or-high",
              label: "高画质 / 4K",
              when: {
                any: [
                  { field: "resolution", op: "eq", value: "4K" },
                  { field: "quality", op: "in", value: ["high", "hd"] },
                ],
              },
              items: [{ metric: "output_images", unit: "per_unit", unitPrice: "0.16" }],
            },
            {
              id: "2k",
              label: "2K 分辨率",
              when: { field: "resolution", op: "eq", value: "2K" },
              items: [{ metric: "output_images", unit: "per_unit", unitPrice: "0.08" }],
            },
          ],
          elseBranch: {
            label: "标准分辨率",
            items: [{ metric: "output_images", unit: "per_unit", unitPrice: "0.04" }],
          },
        },
        {
          id: "image-input",
          name: "输入消耗",
          mode: "all_match",
          branches: [
            {
              id: "prompt-and-ref",
              label: "文本与参考图",
              items: [
                { metric: "input_text_tokens", unit: "per_1m", unitPrice: "5" },
                { metric: "input_images", unit: "per_unit", unitPrice: "0.01", freeAllowance: 2, label: "参考图（前 2 张免费）" },
              ],
            },
          ],
        },
      ],
    },
  },
  video_gen: {
    name: "视频生成（分辨率 × 秒数 × 是否含参考视频 if-else）",
    description: "按 1080p/720p 及是否携带参考视频、是否生成音频组合计费，支持最低秒数",
    config: {
      version: 1,
      defaultFacts: { resolution: "720p", durationSec: 5, hasReferenceVideo: false, generateAudio: false },
      groups: [
        {
          id: "video-main",
          name: "视频输出分档",
          mode: "first_match",
          branches: [
            {
              id: "1080p-ref",
              label: "1080p + 参考视频",
              when: {
                all: [
                  { field: "resolution", op: "eq", value: "1080p" },
                  { field: "hasReferenceVideo", op: "eq", value: true },
                ],
              },
              items: [
                { metric: "output_video_sec", unit: "per_unit", unitPrice: "0.18", minBillable: 5 },
                { metric: "input_video_sec", unit: "per_unit", unitPrice: "0.02" },
              ],
            },
            {
              id: "1080p",
              label: "1080p 常规",
              when: { field: "resolution", op: "eq", value: "1080p" },
              items: [{ metric: "output_video_sec", unit: "per_unit", unitPrice: "0.12", minBillable: 5 }],
            },
          ],
          elseBranch: {
            label: "720p 及以下",
            items: [{ metric: "output_video_sec", unit: "per_unit", unitPrice: "0.08", minBillable: 5 }],
          },
        },
        {
          id: "audio-addon",
          name: "音频生成附加费",
          mode: "all_match",
          branches: [
            {
              id: "with-audio",
              label: "带原生音频",
              when: { field: "generateAudio", op: "eq", value: true },
              items: [{ metric: "output_video_sec", unit: "per_unit", unitPrice: "0.04", label: "生成音频附加" }],
            },
          ],
        },
      ],
    },
  },
};
