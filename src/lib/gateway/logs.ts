import "server-only";
import { eq } from "drizzle-orm";
import { db } from "../db";
import { apiKeys, requestLogs, type ApiType } from "../db/schema";

export interface LogEntry {
  apiKeyId: string | null;
  userId: string | null;
  providerId: string | null;
  modelId: string | null;
  originalHost: string | null;
  clientIp: string | null;
  sourceHost: string | null;
  userAgent: string | null;
  apiType: ApiType;
  /** 发生协议转换时的上游协议 */
  upstreamApiType?: ApiType | null;
  model: string;
  stream: boolean;
  status: number;
  attempts: number;
  latencyMs: number;
  inputTokens?: number;
  outputTokens?: number;
  cacheReadTokens?: number;
  cacheWriteTokens?: number;
  /** 图片接口返回的图片张数 */
  imageCount?: number;
  error?: string;
}

/** 写入请求日志，失败不影响主流程；返回新日志 id（供积分流水关联），失败返回 null */
export async function writeLog(entry: LogEntry): Promise<string | null> {
  try {
    const [row] = await Promise.all([
      db
        .insert(requestLogs)
        .values({ ...entry, error: entry.error?.slice(0, 2000) })
        .returning({ id: requestLogs.id }),
      entry.apiKeyId
        ? db.update(apiKeys).set({ lastUsedAt: new Date() }).where(eq(apiKeys.id, entry.apiKeyId))
        : Promise.resolve(),
    ]);
    return row[0]?.id ?? null;
  } catch (err) {
    console.error("[gateway] 写入日志失败", err);
    return null;
  }
}
