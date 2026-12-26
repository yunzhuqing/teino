import { getCloudflareContext } from "@opennextjs/cloudflare";
import { isObj } from "./ir";
import { imageFromUrl } from "./protocol/shared";
import { geminiResponseImages } from "./upstream";

const IMAGE_TTL_MS = 24 * 60 * 60 * 1000;
const IMAGE_PREFIX = "images/";
const USER_IMAGE_PREFIX = "images/users/";
const IMAGE_FILE_PATH = "/v1/images/files/";
const UUID_PATTERN = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const UUID_RE = new RegExp(`^${UUID_PATTERN}$`, "i");
const IMAGE_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const USER_IMAGE_KEY_RE = new RegExp(`^images/users/(${UUID_PATTERN})/(\\d{13})-(${UUID_PATTERN})$`, "i");
const CACHE_CONTROL = "private, no-store";
const EXTERNAL_FETCH_TIMEOUT_MS = 15_000;
const MAX_REVERSE_TS = 9_999_999_999_999;

interface ImageResultObject {
  uploaded: Date;
  size?: number;
  body: ReadableStream<Uint8Array>;
  httpMetadata?: { contentType?: string };
  customMetadata?: Record<string, string>;
}

export interface ListedImageObject {
  key: string;
  size: number;
  uploaded: Date;
  httpMetadata?: { contentType?: string };
  customMetadata?: Record<string, string>;
}

export interface ImageResultsBucket {
  put(
    key: string,
    value: Uint8Array,
    options: { httpMetadata: { contentType: string }; customMetadata?: Record<string, string> },
  ): Promise<unknown>;
  get(key: string): Promise<ImageResultObject | null>;
  delete(keys: string[]): Promise<void>;
  list?(options?: {
    prefix?: string;
    limit?: number;
    cursor?: string;
    include?: ("httpMetadata" | "customMetadata")[];
  }): Promise<{ objects: ListedImageObject[]; truncated: boolean; cursor?: string }>;
}

declare global {
  interface CloudflareEnv {
    IMAGE_RESULTS?: ImageResultsBucket;
  }
}

export type SavedImageSource = "user" | "ai";

/** 管理员未筛选具体用户时上传图片使用的默认归属标识（不会与普通用户 UUID 冲突）。 */
export const ADMIN_IMAGE_OWNER_ID = "00000000-0000-4000-8000-000000000000";
export const MAX_FOLDER_UPLOAD_BYTES = 20 * 1024 * 1024;
const UPLOAD_FORMATS = new Set(["image/png", "image/jpeg", "image/webp"]);

export interface SaveImageContext {
  userId?: string;
  model?: string;
  operation?: "generations" | "edits";
  source?: SavedImageSource;
  name?: string;
}

export interface SavedImageItem {
  key: string;
  userId: string;
  name: string | null;
  source: SavedImageSource;
  contentType: string;
  size: number;
  createdAt: string;
  model: string | null;
  operation: "generations" | "edits" | null;
}

function imageBucket() {
  try {
    return getCloudflareContext().env.IMAGE_RESULTS;
  } catch {
    return undefined;
  }
}

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const FORMATS = new Set(["image/png", "image/jpeg", "image/webp", "image/gif", "image/avif"]);
const EXT_BY_MIME: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
  "image/gif": "gif",
  "image/avif": "avif",
};

function imageMimeType(bytes: Buffer): string | undefined {
  if (bytes.subarray(0, 8).equals(PNG_SIGNATURE)) return "image/png";
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  const signature = bytes.toString("ascii", 0, 12);
  if (signature.startsWith("RIFF") && signature.endsWith("WEBP")) return "image/webp";
  if (signature.startsWith("GIF87a") || signature.startsWith("GIF89a")) return "image/gif";
  if (signature.slice(4) === "ftypavif" || signature.slice(4) === "ftypavis") return "image/avif";
}

function decodeImage(base64: string) {
  const source = base64.startsWith("data:") ? imageFromUrl(base64) : { type: "base64", data: base64 } as const;
  if (source.type !== "base64") throw new Error("上游返回的图片 data URL 无效");
  const bytes = Buffer.from(source.data, "base64");
  const contentType = imageMimeType(bytes);
  if (!contentType) throw new Error("上游返回的 Base64 图片格式无法识别");
  return { bytes, contentType };
}

function isAlreadyHostedUrl(url: string, requestUrl: string): boolean {
  try {
    const parsed = new URL(url);
    const origin = new URL(requestUrl).origin;
    return parsed.origin === origin && parsed.pathname.startsWith(IMAGE_FILE_PATH);
  } catch {
    return false;
  }
}

function buildArchiveKey(userId: string | undefined, now: number): string {
  const id = crypto.randomUUID();
  if (userId && UUID_RE.test(userId)) {
    const reverseTs = String(Math.max(0, MAX_REVERSE_TS - now)).padStart(13, "0");
    return `${USER_IMAGE_PREFIX}${userId}/${reverseTs}-${id}`;
  }
  return IMAGE_PREFIX + id;
}

function buildCustomMetadata(ctx: SaveImageContext | undefined, now: number): Record<string, string> | undefined {
  const meta: Record<string, string> = {
    createdAt: new Date(now).toISOString(),
    source: ctx?.source ?? "ai",
  };
  if (ctx?.userId && UUID_RE.test(ctx.userId)) meta.userId = ctx.userId;
  if (ctx?.model?.trim()) meta.model = ctx.model.trim().slice(0, 120);
  if (ctx?.operation) meta.operation = ctx.operation;
  if (ctx?.name?.trim()) meta.name = sanitizeImageName(ctx.name);
  return meta;
}

async function putImageBytes(
  bucket: ImageResultsBucket,
  bytes: Buffer,
  contentType: string,
  ctx?: SaveImageContext,
): Promise<string> {
  const now = Date.now();
  const key = buildArchiveKey(ctx?.userId, now);
  const customMetadata = buildCustomMetadata(ctx, now);
  await bucket.put(key, bytes, {
    httpMetadata: { contentType },
    ...(customMetadata ? { customMetadata } : {}),
  });
  return key;
}

/** 校验用户图片文件夹中的对象 key 格式，并在提供 scopedUserId 时校验归属权限。 */
export function parseUserImageKey(key: string, scopedUserId?: string): { userId: string; id: string } | null {
  const match = USER_IMAGE_KEY_RE.exec(key);
  if (!match) return null;
  const userId = match[1];
  const id = match[3];
  if (scopedUserId && userId.toLowerCase() !== scopedUserId.toLowerCase()) return null;
  return { userId, id };
}

/** 已有上游 HTTP(S) URL 直接沿用，仅将内联图片写入 R2。 */
export async function materializeImageUrls(
  response: unknown,
  requestUrl: string,
  getBucket = imageBucket,
): Promise<(Record<string, unknown> & { data: Record<string, unknown>[] }) | null> {
  if (!isObj(response) || !Array.isArray(response.data)) return null;
  const written: string[] = [];
  const data: Record<string, unknown>[] = [];
  let bucket: ImageResultsBucket | undefined;
  let changed = false;

  try {
    for (const item of response.data) {
      if (!isObj(item)) throw new Error("上游返回的图片条目无效");
      const { url, b64_json, ...fields } = item;
      if (typeof url === "string" && /^https?:\/\//i.test(url) && URL.canParse(url)) {
        data.push({ ...fields, url });
        changed ||= "b64_json" in item;
        continue;
      }

      const source = typeof b64_json === "string" && b64_json
        ? b64_json
        : typeof url === "string" && url.startsWith("data:") ? url : undefined;
      if (!source) {
        throw new Error("上游图片条目缺少可用的 URL 或 Base64 数据");
      }
      bucket ??= getBucket();
      if (!bucket) throw new Error("暂存图片需要 IMAGE_RESULTS R2 存储绑定");

      const { bytes, contentType } = decodeImage(source);
      const id = crypto.randomUUID();
      const key = IMAGE_PREFIX + id;
      const publicUrl = new URL(`${IMAGE_FILE_PATH}${id}`, requestUrl).href;
      written.push(key);
      await bucket.put(key, bytes, { httpMetadata: { contentType } });
      data.push({ ...fields, url: publicUrl });
      changed = true;
    }
  } catch (err) {
    if (bucket && written.length) await bucket.delete(written).catch(() => {});
    throw err;
  }

  return changed ? { ...response, data } : null;
}

/** 将单张 Base64 / data URL 图片后台写入 R2 的 images/ 目录；无 R2 绑定或失败时静默跳过。 */
export async function saveInlineImage(
  source: string,
  options: SaveImageContext & { getBucket?: () => ImageResultsBucket | undefined } = {},
): Promise<string | null> {
  const bucket = (options.getBucket ?? imageBucket)();
  if (!bucket) return null;
  try {
    const { bytes, contentType } = decodeImage(source);
    return await putImageBytes(bucket, bytes, contentType, options);
  } catch (err) {
    console.error("[image-storage] 保存内联图片失败:", err);
    return null;
  }
}

/**
 * 将成功生成的 OpenAI Images 响应中的所有图片后台写入 R2 的 images/ 目录（有 userId 时写入 images/users/{userId}/）。
 * - 未指定 userId 时跳过同源 /v1/images/files/ 链接，避免重复写入
 * - 内联 b64_json / data URL 直接解码保存；外部上游 HTTP(S) 链接异步拉取并校验图片头后保存
 */
export async function saveOpenAIImages(
  response: unknown,
  requestUrl: string,
  options: SaveImageContext & { getBucket?: () => ImageResultsBucket | undefined; fetchImpl?: typeof fetch } = {},
): Promise<string[]> {
  if (!isObj(response) || !Array.isArray(response.data) || response.data.length === 0) return [];
  const getBucket = options.getBucket ?? imageBucket;
  const fetchImpl = options.fetchImpl ?? fetch;
  let bucket: ImageResultsBucket | undefined;
  const saved: string[] = [];

  for (const item of response.data) {
    if (!isObj(item)) continue;
    const { url, b64_json } = item;

    const inline = typeof b64_json === "string" && b64_json
      ? b64_json
      : typeof url === "string" && url.startsWith("data:") ? url : undefined;
    if (inline) {
      bucket ??= getBucket();
      if (!bucket) return saved;
      try {
        const { bytes, contentType } = decodeImage(inline);
        saved.push(await putImageBytes(bucket, bytes, contentType, options));
      } catch (err) {
        console.error("[image-storage] 保存生成图片失败:", err);
      }
      continue;
    }

    if (typeof url === "string" && /^https?:\/\//i.test(url) && URL.canParse(url)) {
      if (isAlreadyHostedUrl(url, requestUrl)) continue;
      bucket ??= getBucket();
      if (!bucket) return saved;
      try {
        const res = await fetchImpl(url, {
          credentials: "omit",
          referrerPolicy: "no-referrer",
          signal: AbortSignal.timeout(EXTERNAL_FETCH_TIMEOUT_MS),
        });
        if (!res.ok) continue;
        const bytes = Buffer.from(await res.arrayBuffer());
        const contentType = imageMimeType(bytes);
        if (!contentType) continue;
        saved.push(await putImageBytes(bucket, bytes, contentType, options));
      } catch (err) {
        console.error("[image-storage] 拉取并保存上游图片失败:", err);
      }
    }
  }
  return saved;
}

/** 将成功生成的 Gemini generateContent 响应中的成品图片后台写入 R2 的 images/ 目录。 */
export async function saveGeminiImages(
  response: unknown,
  options: SaveImageContext & { getBucket?: () => ImageResultsBucket | undefined } = {},
): Promise<string[]> {
  const images = [...geminiResponseImages(response)];
  if (images.length === 0) return [];
  const bucket = (options.getBucket ?? imageBucket)();
  if (!bucket) return [];
  const saved: string[] = [];
  for (const image of images) {
    try {
      const { bytes, contentType } = decodeImage(image.data);
      saved.push(await putImageBytes(bucket, bytes, contentType, options));
    } catch (err) {
      console.error("[image-storage] 保存 Gemini 图片失败:", err);
    }
  }
  return saved;
}

/** 列出用户（或管理员指定/全部用户）保存在 R2 images/users/ 下的图片，按时间倒序排列。 */
export async function listUserImages(options: {
  userId?: string;
  limit?: number;
  cursor?: string;
  getBucket?: () => ImageResultsBucket | undefined;
} = {}): Promise<{ items: SavedImageItem[]; nextCursor: string | null; storageAvailable: boolean }> {
  const bucket = (options.getBucket ?? imageBucket)();
  if (!bucket?.list) return { items: [], nextCursor: null, storageAvailable: false };

  const prefix = options.userId && UUID_RE.test(options.userId)
    ? `${USER_IMAGE_PREFIX}${options.userId}/`
    : USER_IMAGE_PREFIX;
  const limit = Math.max(1, Math.min(options.limit ?? 24, 100));

  const listed = await bucket.list({
    prefix,
    limit,
    ...(options.cursor ? { cursor: options.cursor } : {}),
    include: ["httpMetadata", "customMetadata"],
  });

  const items: SavedImageItem[] = [];
  for (const obj of listed.objects) {
    const parsed = parseUserImageKey(obj.key, options.userId);
    if (!parsed) continue;
    const contentType = obj.httpMetadata?.contentType ?? "image/png";
    if (!FORMATS.has(contentType)) continue;
    const meta = obj.customMetadata ?? {};
    const op = meta.operation === "edits" || meta.operation === "generations" ? meta.operation : null;
    const source: SavedImageSource = meta.source === "user" ? "user" : "ai";
    items.push({
      key: obj.key,
      userId: parsed.userId,
      name: meta.name || null,
      source,
      contentType,
      size: obj.size,
      createdAt: meta.createdAt || obj.uploaded.toISOString(),
      model: meta.model || null,
      operation: op,
    });
  }

  // 管理员跨多用户列出时按时间倒序整理
  if (!options.userId) {
    items.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  return {
    items,
    nextCursor: listed.truncated && listed.cursor ? listed.cursor : null,
    storageAvailable: true,
  };
}

/** 将用户手动上传的 PNG/JPG/WebP 图片保存到其 R2 图片文件夹，并标记 source=user。 */
export async function uploadUserImage(
  file: Blob & { name?: string },
  userId: string,
  getBucket = imageBucket,
): Promise<{ ok: true; item: SavedImageItem } | { ok: false; status: number; error: string }> {
  if (!UUID_RE.test(userId)) {
    return { ok: false, status: 400, error: "无效的用户标识" };
  }
  if (file.size <= 0) {
    return { ok: false, status: 400, error: "图片文件不能为空" };
  }
  if (file.size > MAX_FOLDER_UPLOAD_BYTES) {
    return { ok: false, status: 400, error: "单张图片不能超过 20 MB" };
  }
  const bucket = getBucket();
  if (!bucket) {
    return { ok: false, status: 503, error: "未检测到 R2 图片存储绑定" };
  }

  const bytes = Buffer.from(await file.arrayBuffer());
  if (bytes.byteLength <= 0) {
    return { ok: false, status: 400, error: "图片文件不能为空" };
  }
  if (bytes.byteLength > MAX_FOLDER_UPLOAD_BYTES) {
    return { ok: false, status: 400, error: "单张图片不能超过 20 MB" };
  }

  const contentType = imageMimeType(bytes);
  if (!contentType || !UPLOAD_FORMATS.has(contentType)) {
    return { ok: false, status: 400, error: "仅支持上传 PNG、JPG 或 WebP 图片" };
  }

  const name = file.name ? sanitizeImageName(file.name) : "";
  const now = Date.now();
  const key = buildArchiveKey(userId, now);
  const createdAt = new Date(now).toISOString();
  const customMetadata = buildCustomMetadata({
    userId,
    source: "user",
    name: name || undefined,
  }, now);

  await bucket.put(key, bytes, {
    httpMetadata: { contentType },
    ...(customMetadata ? { customMetadata } : {}),
  });

  return {
    ok: true,
    item: {
      key,
      userId,
      name: name || null,
      source: "user",
      contentType,
      size: bytes.byteLength,
      createdAt,
      model: null,
      operation: null,
    },
  };
}

/** 清理图片名称中的控制字符与路径分隔符，限制最大长度。 */
export function sanitizeImageName(raw: string): string {
  return raw
    .replace(/[\u0000-\u001f\u007f/\\"]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 80);
}

function buildDownloadDisposition(customName: string | undefined, fallbackStem: string, ext: string): string {
  const cleaned = customName ? sanitizeImageName(customName).replace(/\.(?:png|jpe?g|webp|gif|avif)$/i, "").trim() : "";
  const stem = cleaned || fallbackStem;
  const fullName = `${stem}.${ext}`;
  const asciiFallback = fullName.replace(/[^\x20-\x7e]/g, "_").replace(/["\\]/g, "_") || `${fallbackStem}.${ext}`;
  return `attachment; filename="${asciiFallback}"; filename*=UTF-8''${encodeURIComponent(fullName)}`;
}

/** 读取用户图片文件夹中的单张图片；普通用户调用时强制校验 key 归属。 */
export async function serveUserImage(
  key: string,
  scopedUserId?: string,
  options: { download?: boolean; getBucket?: () => ImageResultsBucket | undefined } = {},
): Promise<Response> {
  const parsed = parseUserImageKey(key, scopedUserId);
  if (!parsed) return new Response(null, { status: 404, headers: { "cache-control": CACHE_CONTROL } });
  const bucket = (options.getBucket ?? imageBucket)();
  if (!bucket) return new Response(null, { status: 503, headers: { "cache-control": CACHE_CONTROL } });

  const object = await bucket.get(key);
  if (!object) return new Response(null, { status: 404, headers: { "cache-control": CACHE_CONTROL } });
  const contentType = object.httpMetadata?.contentType;
  if (!contentType || !FORMATS.has(contentType)) {
    await object.body.cancel().catch(() => {});
    return new Response(null, { status: 404, headers: { "cache-control": CACHE_CONTROL } });
  }

  const ext = EXT_BY_MIME[contentType] ?? "png";
  const fallbackStem = `teino-${parsed.id.slice(0, 8)}`;
  return new Response(object.body, {
    headers: {
      "content-type": contentType,
      "cache-control": options.download ? CACHE_CONTROL : "private, max-age=3600",
      "x-content-type-options": "nosniff",
      ...(options.download
        ? { "content-disposition": buildDownloadDisposition(object.customMetadata?.name, fallbackStem, ext) }
        : {}),
    },
  });
}

/** 重命名用户图片文件夹中的单张图片（原地更新 R2 customMetadata.name，保留原始 key 与创建时间）。 */
export async function renameUserImage(
  key: string,
  rawName: string,
  scopedUserId?: string,
  getBucket = imageBucket,
): Promise<{ ok: true; name: string } | { ok: false; status: number; error: string }> {
  const parsed = parseUserImageKey(key, scopedUserId);
  if (!parsed) return { ok: false, status: 404, error: "图片不存在或无权修改" };
  const name = sanitizeImageName(rawName);
  if (!name) return { ok: false, status: 400, error: "图片名称不能为空" };
  const bucket = getBucket();
  if (!bucket) return { ok: false, status: 503, error: "未检测到 R2 图片存储绑定" };

  const object = await bucket.get(key);
  if (!object) return { ok: false, status: 404, error: "图片不存在或无权修改" };
  const contentType = object.httpMetadata?.contentType;
  if (!contentType || !FORMATS.has(contentType)) {
    await object.body.cancel().catch(() => {});
    return { ok: false, status: 404, error: "图片不存在或格式不支持" };
  }

  const bytes = new Uint8Array(await new Response(object.body).arrayBuffer());
  const customMetadata: Record<string, string> = {
    ...(object.customMetadata ?? {}),
    createdAt: object.customMetadata?.createdAt || object.uploaded.toISOString(),
    userId: parsed.userId,
    name,
  };
  await bucket.put(key, bytes, { httpMetadata: { contentType }, customMetadata });
  return { ok: true, name };
}

/** 删除用户图片文件夹中的单张图片；普通用户调用时强制校验 key 归属。 */
export async function deleteUserImage(
  key: string,
  scopedUserId?: string,
  getBucket = imageBucket,
): Promise<boolean> {
  if (!parseUserImageKey(key, scopedUserId)) return false;
  const bucket = getBucket();
  if (!bucket) return false;
  await bucket.delete([key]);
  return true;
}

export async function serveImageResult(id: string, getBucket = imageBucket): Promise<Response> {
  const headers: Record<string, string> = { "cache-control": CACHE_CONTROL };
  if (!IMAGE_ID.test(id)) return new Response(null, { status: 404, headers });
  const bucket = getBucket();
  if (!bucket) return new Response(null, { status: 503, headers });

  const object = await bucket.get(IMAGE_PREFIX + id);
  if (!object) return new Response(null, { status: 404, headers });
  const contentType = object.httpMetadata?.contentType;
  if (Date.now() - object.uploaded.getTime() >= IMAGE_TTL_MS || !contentType || !FORMATS.has(contentType)) {
    await object.body.cancel().catch(() => {});
    return new Response(null, { status: 404, headers });
  }

  return new Response(object.body, { headers: {
    ...headers,
    "content-type": contentType,
    "x-content-type-options": "nosniff",
    "access-control-allow-origin": "*",
  } });
}
