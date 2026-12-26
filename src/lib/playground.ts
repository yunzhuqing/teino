import "server-only";
import { and, asc, eq, inArray, or } from "drizzle-orm";
import { cookies } from "next/headers";
import { requireUser } from "./auth";
import { decrypt } from "./crypto";
import { db } from "./db";
import { apiKeys, entityTags, users } from "./db/schema";
import { loadCatalog, visibleEntries, type CatalogEntry } from "./gateway/catalog";
import { imageSizeProfile, isNanoImageModel, type ImageSizeProfile } from "./image-sizes";
import { SESSION_COOKIE, verifySessionToken } from "./session";

/**
 * 内置图片页的数据与钥匙解析。
 *
 * 页面用会话鉴权，不用公开的 /v1 端点：浏览器不接触完整 API Key，
 * 由服务端按会话挑一把该用户（管理员可为任意用户）的 Key 代调网关，
 * 这样路由、日志与计费仍走同一条链路。
 */

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface PlaygroundKey {
  id: string;
  name: string;
  /** 管理员看到的归属：用户 / Key 名 */
  label: string;
  keyPrefix: string;
  creditBalance: string;
}

export type ImagePlaygroundProtocol = "openai_images" | "gemini_generate_content";

export interface ImagePlaygroundModel {
  name: string;
  protocol: ImagePlaygroundProtocol;
  sizeProfile: ImageSizeProfile | null;
}

export interface ImagePlaygroundData {
  models: ImagePlaygroundModel[];
  keys: PlaygroundKey[];
  isAdmin: boolean;
}

/** 判定模型在图片工作台中应走哪种协议；不支持生图返回 null */
export function imageModelProtocol(entry: CatalogEntry): ImagePlaygroundProtocol | null {
  const upstream = entry.modelApiType;
  if (upstream === "openai_images" || (!upstream && entry.provider.apiTypes.includes("openai_images"))) {
    return entry.provider.apiTypes.includes("openai_images") ? "openai_images" : null;
  }
  const canGemini =
    (upstream === "gemini_generate_content" || !upstream) && entry.provider.apiTypes.includes("gemini_generate_content");
  if (canGemini && (entry.billingUnit === "image" || /image/i.test(entry.modelName) || isNanoImageModel(entry.modelName, entry.upstreamModel))) {
    return "gemini_generate_content";
  }
  return null;
}

/** 该模型能否在内置图片页使用 */
export function isImageModel(entry: CatalogEntry): boolean {
  return imageModelProtocol(entry) !== null;
}

function collectImageModels(entries: readonly CatalogEntry[]): ImagePlaygroundModel[] {
  const map = new Map<string, ImagePlaygroundModel>();
  for (const e of entries) {
    const protocol = imageModelProtocol(e);
    if (!protocol) continue;
    // 优先保留已匹配的协议（同名模型一般协议一致）
    if (!map.has(e.modelName)) {
      map.set(e.modelName, {
        name: e.modelName,
        protocol,
        sizeProfile: protocol === "gemini_generate_content" ? "nano" : imageSizeProfile(e.upstreamModel, e.modelName),
      });
    }
  }
  return [...map.values()].sort((a, b) => a.name.localeCompare(b.name));
}

async function currentSession() {
  return verifySessionToken((await cookies()).get(SESSION_COOKIE)?.value);
}

/** 内置图片页：调用方可见的图片模型 + 可用的 Key */
export async function getImagePlayground(): Promise<ImagePlaygroundData> {
  const session = await currentSession();
  if (!session) return { models: [], keys: [], isAdmin: false };

  if (session.role === "admin") {
    const [catalog, keyRows] = await Promise.all([
      loadCatalog(),
      db
        .select({
          id: apiKeys.id,
          name: apiKeys.name,
          keyPrefix: apiKeys.keyPrefix,
          creditBalance: apiKeys.creditBalance,
          expiresAt: apiKeys.expiresAt,
          keyEncrypted: apiKeys.keyEncrypted,
          userName: users.name,
        })
        .from(apiKeys)
        .innerJoin(users, eq(users.id, apiKeys.userId))
        .where(and(eq(apiKeys.enabled, true), eq(users.enabled, true)))
        .orderBy(asc(users.name), asc(apiKeys.createdAt)),
    ]);
    return {
      models: collectImageModels(catalog),
      keys: keyRows
        .filter((k) => k.keyEncrypted && (!k.expiresAt || k.expiresAt.getTime() > Date.now()))
        .map((k) => ({
          id: k.id,
          name: k.name,
          label: `${k.userName} / ${k.name}`,
          keyPrefix: k.keyPrefix,
          creditBalance: k.creditBalance,
        })),
      isAdmin: true,
    };
  }

  const user = await requireUser();
  const keyIdSub = db.select({ id: apiKeys.id }).from(apiKeys).where(eq(apiKeys.userId, user.id));
  const [catalog, keyRows, tagRows] = await Promise.all([
    loadCatalog(),
    db
      .select({
        id: apiKeys.id,
        name: apiKeys.name,
        keyPrefix: apiKeys.keyPrefix,
        creditBalance: apiKeys.creditBalance,
        expiresAt: apiKeys.expiresAt,
        keyEncrypted: apiKeys.keyEncrypted,
        enabled: apiKeys.enabled,
      })
      .from(apiKeys)
      .where(eq(apiKeys.userId, user.id))
      .orderBy(asc(apiKeys.createdAt)),
    db
      .select({ entityType: entityTags.entityType, entityId: entityTags.entityId, tagId: entityTags.tagId })
      .from(entityTags)
      .where(
        or(
          and(eq(entityTags.entityType, "user"), eq(entityTags.entityId, user.id)),
          and(eq(entityTags.entityType, "api_key"), inArray(entityTags.entityId, keyIdSub)),
        ),
      ),
  ]);

  // 调用方标签 = Key 标签 ∪ 用户标签；还没有 Key 时按用户标签预览
  const userTags = tagRows.filter((r) => r.entityType === "user").map((r) => r.tagId);
  const tagSets = keyRows.length
    ? keyRows.map((k) => [...userTags, ...tagRows.filter((r) => r.entityType === "api_key" && r.entityId === k.id).map((r) => r.tagId)])
    : [userTags];

  return {
    models: collectImageModels(visibleEntries(catalog, tagSets)),
    keys: keyRows
      .filter((k) => k.enabled && k.keyEncrypted && (!k.expiresAt || k.expiresAt.getTime() > Date.now()))
      .map((k) => ({
        id: k.id,
        name: k.name,
        label: k.name,
        keyPrefix: k.keyPrefix,
        creditBalance: k.creditBalance,
      })),
    isAdmin: false,
  };
}

export type KeyResolution = { ok: true; key: string } | { ok: false; status: number; error: string };

/** 会话内的调用 Key：普通用户只能选自己的，管理员可选任意用户且仍可用的 Key */
export async function resolvePlaygroundKey(keyId: string | null): Promise<KeyResolution> {
  const session = await currentSession();
  if (!session) return { ok: false, status: 401, error: "未登录或会话已过期" };
  if (!keyId || !UUID_RE.test(keyId)) return { ok: false, status: 400, error: "请选择调用 Key" };

  try {
    let scope = eq(apiKeys.id, keyId);
    if (session.role === "user") {
      const user = await requireUser();
      scope = and(eq(apiKeys.id, keyId), eq(apiKeys.userId, user.id))!;
    }

    const [row] = await db
      .select({
        encrypted: apiKeys.keyEncrypted,
        enabled: apiKeys.enabled,
        expiresAt: apiKeys.expiresAt,
        userEnabled: users.enabled,
      })
      .from(apiKeys)
      .innerJoin(users, eq(users.id, apiKeys.userId))
      .where(scope)
      .limit(1);

    if (!row) return { ok: false, status: 404, error: "Key 不存在" };
    if (!row.enabled) return { ok: false, status: 403, error: "Key 已禁用" };
    if (!row.userEnabled) return { ok: false, status: 403, error: "用户已禁用" };
    if (row.expiresAt && row.expiresAt.getTime() < Date.now()) return { ok: false, status: 403, error: "Key 已过期" };
    if (!row.encrypted) return { ok: false, status: 400, error: "该 Key 未保存完整密钥，无法在页面内调用" };
    return { ok: true, key: decrypt(row.encrypted) };
  } catch {
    return { ok: false, status: 401, error: "未登录或会话已过期" };
  }
}
