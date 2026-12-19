import "server-only";
import { count, desc, eq, gte, sql, sum } from "drizzle-orm";
import { requireAdmin } from "./auth";
import { db } from "./db";
import { apiKeys, creditLedger, currencies, models, providers, requestLogs, users } from "./db/schema";

export async function getRecentLogs(limit = 100) {
  await requireAdmin();
  return db
    .select({
      id: requestLogs.id,
      createdAt: requestLogs.createdAt,
      originalHost: requestLogs.originalHost,
      clientIp: requestLogs.clientIp,
      sourceHost: requestLogs.sourceHost,
      userAgent: requestLogs.userAgent,
      apiType: requestLogs.apiType,
      upstreamApiType: requestLogs.upstreamApiType,
      model: requestLogs.model,
      stream: requestLogs.stream,
      status: requestLogs.status,
      attempts: requestLogs.attempts,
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
      priceTierId: requestLogs.priceTierId,
      error: requestLogs.error,
      providerName: providers.name,
      userName: users.name,
      keyName: apiKeys.name,
      // 结算时的单价快照：明细的唯一凭据，价格档事后被改也不受影响
      priceSnapshot: creditLedger.priceSnapshot,
      balanceAfter: creditLedger.balanceAfter,
    })
    .from(requestLogs)
    .leftJoin(providers, eq(providers.id, requestLogs.providerId))
    .leftJoin(users, eq(users.id, requestLogs.userId))
    .leftJoin(apiKeys, eq(apiKeys.id, requestLogs.apiKeyId))
    .leftJoin(creditLedger, eq(creditLedger.requestLogId, requestLogs.id))
    .orderBy(desc(requestLogs.createdAt))
    .limit(limit);
}

export async function getDashboardStats() {
  await requireAdmin();
  const since = new Date(Date.now() - 24 * 60 * 60 * 1000);
  const [[counts], [traffic], byProvider, currencyRows] = await Promise.all([
    db
      .select({
        providers: sql<number>`(select count(*)::int from ${providers})`,
        models: sql<number>`(select count(*)::int from ${models})`,
        users: sql<number>`(select count(*)::int from ${users})`,
        keys: sql<number>`(select count(*)::int from ${apiKeys})`,
      })
      .from(sql`(select 1) as one`),
    db
      .select({
        total: count(),
        success: sql<number>`(count(*) filter (where ${requestLogs.status} between 200 and 399))::int`,
        avgLatency: sql<number>`coalesce(avg(${requestLogs.latencyMs}), 0)::int`,
        inputTokens: sum(requestLogs.inputTokens).mapWith(Number),
        outputTokens: sum(requestLogs.outputTokens).mapWith(Number),
        cacheReadTokens: sum(requestLogs.cacheReadTokens).mapWith(Number),
        cacheWriteTokens: sum(requestLogs.cacheWriteTokens).mapWith(Number),
        // 费用以原币记录，先按币种分组取回，折算放到应用层（汇率存在 currencies 表里）
        creditsCharged: sum(requestLogs.creditsCharged).mapWith(Number),
      })
      .from(requestLogs)
      .where(gte(requestLogs.createdAt, since)),
    db
      .select({ name: providers.name, n: count() })
      .from(requestLogs)
      .innerJoin(providers, eq(providers.id, requestLogs.providerId))
      .where(gte(requestLogs.createdAt, since))
      .groupBy(providers.name)
      .orderBy(desc(count()))
      .limit(6),
    db.select().from(currencies),
  ]);

  // 各币种分别汇总，再由调用方用 toBase 折算成主货币
  const costsByCurrency = await db
    .select({ currency: requestLogs.currency, total: sum(requestLogs.costOriginal).mapWith(String) })
    .from(requestLogs)
    .where(gte(requestLogs.createdAt, since))
    .groupBy(requestLogs.currency);

  const totalBalance = await db
    .select({ total: sum(apiKeys.creditBalance).mapWith(String) })
    .from(apiKeys);

  return { counts, traffic, byProvider, currencies: currencyRows, costsByCurrency, totalBalance: totalBalance[0]?.total ?? "0" };
}
