import "server-only";
import { and, asc, count, desc, eq, gte, inArray, lt, or, sql, sum, type SQL } from "drizzle-orm";
import { requireUserPage } from "./auth";
import { db } from "./db";
import { API_TYPES, apiKeys, creditLedger, currencies, entityTags, providers, requestLogs, type ApiType, type CurrencyCode } from "./db/schema";
import { formatAmount, parseAmount, toBase, type CurrencyRow } from "./billing/pricing";
import { summarizePricing } from "./model-pricing";
import { loadCatalog, visibleEntries } from "./gateway/catalog";
import { listUserImages } from "./gateway/image-storage";
import { getImagePlayground } from "./playground";
import type { DateRange } from "./date-range";
import { sanitizeError } from "./gateway/sanitize";
import { DEFAULT_TIMEZONE } from "./timezone";
import {
  buildCreditSummary,
  buildProductBreakdown,
  fillDailyRequestSeries,
  type ProductCategoryId,
} from "./workspace-analytics";

/**
 * 用户控制台的数据读取。所有查询都以 requireUser() 返回的用户 id 限定范围，
 * 不接受调用方传入 userId —— 防止越权读到他人的 Key 与日志。
 */

export async function getMyKeys() {
  const user = await requireUserPage();
  return db
    .select({
      id: apiKeys.id,
      name: apiKeys.name,
      keyPrefix: apiKeys.keyPrefix,
      canCopy: sql<boolean>`${apiKeys.keyEncrypted} is not null`,
      enabled: apiKeys.enabled,
      expiresAt: apiKeys.expiresAt,
      lastUsedAt: apiKeys.lastUsedAt,
      createdAt: apiKeys.createdAt,
      creditBalance: apiKeys.creditBalance,
    })
    .from(apiKeys)
    .where(eq(apiKeys.userId, user.id))
    .orderBy(desc(apiKeys.createdAt));
}

async function loadCurrencyRows(): Promise<CurrencyRow[]> {
  const rows = await db.select().from(currencies);
  return rows.map((c) => ({ code: c.code, rateToBase: c.rateToBase, isBase: c.isBase, creditRate: c.creditRate }));
}

export interface UsageBucket {
  requests: number;
  success: number;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  /** 折算成主货币后的费用（numeric 字符串） */
  cost: string;
  credits: number;
}

function zeroUsage(): UsageBucket {
  return { requests: 0, success: 0, inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, cost: "0", credits: 0 };
}

/** 用量聚合的列：同一维度可能跨多个币种，按 (维度, 币种) 分组取回，在应用层折算后再合并 */
const usageColumns = {
  currency: requestLogs.currency,
  requests: count(),
  success: sql<number>`(count(*) filter (where ${requestLogs.status} between 200 and 399))::int`,
  inputTokens: sum(requestLogs.inputTokens).mapWith(Number),
  outputTokens: sum(requestLogs.outputTokens).mapWith(Number),
  cacheReadTokens: sum(requestLogs.cacheReadTokens).mapWith(Number),
  cacheWriteTokens: sum(requestLogs.cacheWriteTokens).mapWith(Number),
  cost: sum(requestLogs.costOriginal).mapWith(String),
  credits: sum(requestLogs.creditsCharged).mapWith(Number),
};

interface UsageRow<K> {
  key: K;
  currency: CurrencyCode | null;
  requests: number;
  success: number;
  inputTokens: number | null;
  outputTokens: number | null;
  cacheReadTokens: number | null;
  cacheWriteTokens: number | null;
  cost: string | null;
  credits: number | null;
}

function mergeUsage<K>(rows: UsageRow<K>[], currencyRows: CurrencyRow[]): Map<K, UsageBucket> {
  const map = new Map<K, UsageBucket & { costScaled: bigint }>();
  for (const r of rows) {
    let b = map.get(r.key);
    if (!b) map.set(r.key, (b = { ...zeroUsage(), costScaled: 0n }));
    b.requests += r.requests;
    b.success += r.success;
    b.inputTokens += r.inputTokens ?? 0;
    b.outputTokens += r.outputTokens ?? 0;
    b.cacheReadTokens += r.cacheReadTokens ?? 0;
    b.cacheWriteTokens += r.cacheWriteTokens ?? 0;
    b.credits += r.credits ?? 0;
    b.costScaled += toBase(parseAmount(r.cost ?? "0"), r.currency, currencyRows);
  }
  return new Map([...map].map(([k, { costScaled, ...b }]) => [k, { ...b, cost: formatAmount(costScaled) }]));
}

/** 按请求协议与多模态产出归类到产品线：图片、视频、OpenAI / Claude / Gemini 网关 */
const productCategoryExpr = sql<ProductCategoryId>`case
  when ${requestLogs.apiType} = 'openai_images' or ${requestLogs.imageCount} > 0
    or coalesce((${requestLogs.usageDetail}->'metrics'->>'output_images')::numeric, 0) > 0 then 'image'
  when coalesce((${requestLogs.usageDetail}->'metrics'->>'output_videos')::numeric, 0) > 0
    or coalesce((${requestLogs.usageDetail}->'metrics'->>'output_video_sec')::numeric, 0) > 0 then 'video'
  when ${requestLogs.apiType} = 'anthropic_messages' then 'anthropic'
  when ${requestLogs.apiType} = 'gemini_generate_content' then 'gemini'
  else 'openai'
end`;

const localDayExpr = sql<string>`to_char(${requestLogs.createdAt} AT TIME ZONE ${sql.raw(`'${DEFAULT_TIMEZONE}'`)}, 'YYYY-MM-DD')`;

/** 工作台首页（快速入口）：仅查询当前用户、Key 剩余总积分、可用图片模型与近期创作，避免首页加载重型统计聚合 */
export async function getMyWorkspaceEntrance(recentLimit = 12) {
  const user = await requireUserPage();
  const [balanceRows, recentFolder, playground] = await Promise.all([
    db
      .select({ balance: sum(apiKeys.creditBalance).mapWith(Number) })
      .from(apiKeys)
      .where(eq(apiKeys.userId, user.id)),
    listUserImages({ userId: user.id, limit: recentLimit }).catch(() => ({
      items: [],
      nextCursor: null,
      storageAvailable: false,
    })),
    getImagePlayground().catch(() => ({ models: [], keys: [] })),
  ]);

  return {
    user: { id: user.id, name: user.name },
    balance: balanceRows[0]?.balance ?? 0,
    imageModels: playground.models,
    recentImages: recentFolder.items,
    hasMoreImages: Boolean(recentFolder.nextCursor),
    imageStorageAvailable: recentFolder.storageAvailable,
  };
}

/** 用量与费用：总计、积分概览、按产品、按日趋势、按 Key、按模型 */
export async function getMyUsage(range: DateRange) {
  const user = await requireUserPage();
  const where = and(eq(requestLogs.userId, user.id), gte(requestLogs.createdAt, range.start), lt(requestLogs.createdAt, range.end));

  const [byKeyRows, byModelRows, byProductRows, byDayRows, lifetimeUsedRows, keys, currencyRows] = await Promise.all([
    db
      .select({ ...usageColumns, key: requestLogs.apiKeyId })
      .from(requestLogs)
      .where(where)
      .groupBy(requestLogs.apiKeyId, requestLogs.currency),
    db
      .select({ ...usageColumns, key: requestLogs.model })
      .from(requestLogs)
      .where(where)
      .groupBy(requestLogs.model, requestLogs.currency),
    db
      .select({ ...usageColumns, key: productCategoryExpr })
      .from(requestLogs)
      .where(where)
      .groupBy(productCategoryExpr, requestLogs.currency),
    db
      .select({ ...usageColumns, key: localDayExpr })
      .from(requestLogs)
      .where(where)
      .groupBy(localDayExpr, requestLogs.currency),
    db
      .select({ used: sum(requestLogs.creditsCharged).mapWith(Number) })
      .from(requestLogs)
      .where(eq(requestLogs.userId, user.id)),
    db
      .select({ id: apiKeys.id, name: apiKeys.name, keyPrefix: apiKeys.keyPrefix, creditBalance: apiKeys.creditBalance })
      .from(apiKeys)
      .where(eq(apiKeys.userId, user.id))
      .orderBy(asc(apiKeys.createdAt)),
    loadCurrencyRows(),
  ]);

  const byKey = mergeUsage(byKeyRows, currencyRows);
  const byModel = mergeUsage(byModelRows, currencyRows);
  const byProduct = mergeUsage(byProductRows, currencyRows);
  const byDay = mergeUsage(byDayRows, currencyRows);
  const total = mergeUsage(
    byKeyRows.map((r) => ({ ...r, key: "all" })),
    currencyRows,
  ).get("all") ?? zeroUsage();

  const balance = keys.reduce((s, k) => s + Number(k.creditBalance), 0);
  const lifetimeUsed = Math.max(lifetimeUsedRows[0]?.used ?? 0, total.credits);
  const credits = buildCreditSummary({ left: balance, used: lifetimeUsed, periodUsed: total.credits });
  const products = buildProductBreakdown(byProduct);
  const daily = fillDailyRequestSeries(range.from, range.to, byDay);

  const keyById = new Map(keys.map((k) => [k.id, k]));
  const sortByCost = <T extends { usage: UsageBucket }>(a: T, b: T) => Number(b.usage.cost) - Number(a.usage.cost) || b.usage.requests - a.usage.requests;

  return {
    user: { id: user.id, name: user.name },
    baseCurrency: currencyRows.find((c) => c.isBase)?.code ?? null,
    total,
    balance,
    credits,
    products,
    daily,
    keys: [
      // 有余额但区间内无调用的 Key 也列出来，方便对照余额
      ...keys.map((k) => ({ id: k.id as string | null, name: k.name, keyPrefix: k.keyPrefix, creditBalance: k.creditBalance as string | null, usage: byKey.get(k.id) ?? zeroUsage() })),
      // Key 被删除后日志的 api_key_id 置空，但用量仍归属该用户
      ...[...byKey].filter(([id]) => !id || !keyById.has(id)).map(([, usage]) => ({ id: null, name: "已删除的 Key", keyPrefix: null, creditBalance: null, usage })),
    ].sort(sortByCost),
    models: [...byModel].map(([model, usage]) => ({ model, usage })).sort(sortByCost),
  };
}

export const LOGS_PAGE_SIZE = 50;

export interface LogFilters {
  apiKeyId?: string;
  model?: string;
  range: DateRange;
  page: number;
}

/** 请求明细（分页）。多取一行判断是否还有下一页，避免额外的 count(*) */
export async function getMyLogs({ apiKeyId, model, range, page }: LogFilters) {
  const user = await requireUserPage();
  const conditions: SQL[] = [eq(requestLogs.userId, user.id), gte(requestLogs.createdAt, range.start), lt(requestLogs.createdAt, range.end)];
  if (apiKeyId) conditions.push(eq(requestLogs.apiKeyId, apiKeyId));
  if (model) conditions.push(eq(requestLogs.model, model));

  const rows = await db
    .select({
      id: requestLogs.id,
      createdAt: requestLogs.createdAt,
      originalHost: requestLogs.originalHost,
      apiType: requestLogs.apiType,
      model: requestLogs.model,
      stream: requestLogs.stream,
      status: requestLogs.status,
      latencyMs: requestLogs.latencyMs,
      inputTokens: requestLogs.inputTokens,
      outputTokens: requestLogs.outputTokens,
      cacheReadTokens: requestLogs.cacheReadTokens,
      cacheWriteTokens: requestLogs.cacheWriteTokens,
      imageCount: requestLogs.imageCount,
      costOriginal: requestLogs.costOriginal,
      currency: requestLogs.currency,
      creditsCharged: requestLogs.creditsCharged,
      period: requestLogs.period,
      priorityTier: requestLogs.priorityTier,
      multiplier: requestLogs.multiplier,
      error: requestLogs.error,
      keyName: apiKeys.name,
      priceSnapshot: creditLedger.priceSnapshot,
      balanceAfter: creditLedger.balanceAfter,
    })
    .from(requestLogs)
    .leftJoin(apiKeys, eq(apiKeys.id, requestLogs.apiKeyId))
    .leftJoin(creditLedger, eq(creditLedger.requestLogId, requestLogs.id))
    .where(and(...conditions))
    .orderBy(desc(requestLogs.createdAt), desc(requestLogs.id))
    .limit(LOGS_PAGE_SIZE + 1)
    .offset((page - 1) * LOGS_PAGE_SIZE);

  const pageRows = rows.slice(0, LOGS_PAGE_SIZE);
  const providerNames = pageRows.some((r) => r.error) ? (await db.select({ name: providers.name }).from(providers)).map((p) => p.name) : [];
  return {
    rows: pageRows.map((r) => ({ ...r, error: r.error ? sanitizeError(r.error, providerNames) : null })),
    hasMore: rows.length > LOGS_PAGE_SIZE,
  };
}

/** 明细筛选下拉用：该用户在区间内调用过的模型名 */
export async function getMyLogModels(range: DateRange) {
  const user = await requireUserPage();
  const rows = await db
    .selectDistinct({ model: requestLogs.model })
    .from(requestLogs)
    .where(and(eq(requestLogs.userId, user.id), gte(requestLogs.createdAt, range.start), lt(requestLogs.createdAt, range.end)))
    .orderBy(asc(requestLogs.model));
  return rows.map((r) => r.model);
}

const TEXT_API_TYPES = API_TYPES.filter((t) => t !== "openai_images");

/**
 * 一个候选能接受的请求协议：
 * - 声明了图片协议 → 只能走图片接口
 * - 声明了文本协议 → 三种文本协议之间可互转
 * - 未声明 → 沿用供应商支持的协议
 */
function acceptedApiTypes(entry: { modelApiType: ApiType | null; provider: { apiTypes: readonly ApiType[] } }): ApiType[] {
  if (entry.modelApiType === "openai_images") return ["openai_images"];
  if (entry.modelApiType) return [...TEXT_API_TYPES];
  return [...entry.provider.apiTypes];
}

/** 该用户（经其任一 Key）能调用的模型，按模型名聚合各候选上游的价格 */
export async function getMyModels({ includeHealth = false }: { includeHealth?: boolean } = {}) {
  const user = await requireUserPage();
  const keyIds = db.select({ id: apiKeys.id }).from(apiKeys).where(eq(apiKeys.userId, user.id));
  const [catalog, tagRows, keys] = await Promise.all([
    loadCatalog(),
    db
      .select({ entityType: entityTags.entityType, entityId: entityTags.entityId, tagId: entityTags.tagId })
      .from(entityTags)
      .where(
        or(
          and(eq(entityTags.entityType, "user"), eq(entityTags.entityId, user.id)),
          and(eq(entityTags.entityType, "api_key"), inArray(entityTags.entityId, keyIds)),
        ),
      ),
    db.select({ id: apiKeys.id }).from(apiKeys).where(eq(apiKeys.userId, user.id)),
  ]);

  // 调用方标签 = Key 标签 ∪ 用户标签；还没有 Key 时按用户标签预览
  const userTags = tagRows.filter((r) => r.entityType === "user").map((r) => r.tagId);
  const tagSets = keys.length
    ? keys.map((k) => [...userTags, ...tagRows.filter((r) => r.entityType === "api_key" && r.entityId === k.id).map((r) => r.tagId)])
    : [userTags];

  const visible = visibleEntries(catalog, tagSets);
  const healthRows = includeHealth && visible.length
    ? await db
        .select({
          modelId: requestLogs.modelId,
          requests: count(),
          successfulRequests: sql<number>`count(*) filter (where ${requestLogs.status} between 200 and 399)::int`,
          avgLatencyMs: sql<number>`coalesce(avg(${requestLogs.latencyMs}), 0)::int`,
          lastRequestAt: sql<Date | null>`max(${requestLogs.createdAt})`.mapWith((value) => value === null ? null : value instanceof Date ? value : new Date(String(value))),
        })
        .from(requestLogs)
        .where(and(inArray(requestLogs.modelId, visible.map((entry) => entry.modelId)), gte(requestLogs.createdAt, new Date(Date.now() - 7 * 24 * 60 * 60 * 1000))))
        .groupBy(requestLogs.modelId)
    : [];
  const healthByModel = new Map(healthRows.filter((row) => row.modelId).map((row) => [row.modelId!, {
    requests: row.requests,
    successfulRequests: row.successfulRequests,
    avgLatencyMs: row.avgLatencyMs,
    lastRequestAt: row.lastRequestAt,
  }]));

  const byName = new Map<string, typeof catalog>();
  for (const c of visible) {
    const list = byName.get(c.modelName);
    if (list) list.push(c);
    else byName.set(c.modelName, [c]);
  }

  return {
    models: [...byName].map(([name, entries]) => {
      const top = Math.max(...entries.map((e) => e.priority));
      return {
        name,
        suppliers: entries.sort((a, b) => b.priority - a.priority).map((e) => ({
          id: e.modelId,
          upstreamModel: e.upstreamModel,
          modelApiType: e.modelApiType,
          supportsWebSearch: e.supportsWebSearch,
          priority: e.priority,
          weight: e.weight,
          providerId: e.provider.id,
          name: e.provider.name,
          primary: e.priority === top,
          ...summarizePricing(e, e.conditional),
          apiTypes: acceptedApiTypes(e),
          health: healthByModel.get(e.modelId) ?? null,
          tiers: [...e.prices].sort((a, b) => a.period.localeCompare(b.period) || a.contextMin - b.contextMin),
        })),
      };
    }),
  };
}
