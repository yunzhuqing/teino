import { getCloudflareContext } from "@opennextjs/cloudflare";
import { isObj } from "./ir";
import { imageFromUrl } from "./protocol/shared";
import { geminiResponseImages } from "./upstream";

const IMAGE_TTL_MS = 24 * 60 * 60 * 1000;
const IMAGE_PREFIX = "images/";
const IMAGE_FILE_PATH = "/v1/images/files/";
const IMAGE_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const CACHE_CONTROL = "private, no-store";
const EXTERNAL_FETCH_TIMEOUT_MS = 15_000;

interface ImageResultObject {
  uploaded: Date;
  body: ReadableStream<Uint8Array>;
  httpMetadata?: { contentType?: string };
}

export interface ImageResultsBucket {
  put(key: string, value: Uint8Array, options: { httpMetadata: { contentType: string } }): Promise<unknown>;
  get(key: string): Promise<ImageResultObject | null>;
  delete(keys: string[]): Promise<void>;
}

declare global {
  interface CloudflareEnv {
    IMAGE_RESULTS?: ImageResultsBucket;
  }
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

async function putImageBytes(bucket: ImageResultsBucket, bytes: Buffer, contentType: string): Promise<string> {
  const id = crypto.randomUUID();
  const key = IMAGE_PREFIX + id;
  await bucket.put(key, bytes, { httpMetadata: { contentType } });
  return key;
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
  getBucket = imageBucket,
): Promise<string | null> {
  const bucket = getBucket();
  if (!bucket) return null;
  try {
    const { bytes, contentType } = decodeImage(source);
    return await putImageBytes(bucket, bytes, contentType);
  } catch (err) {
    console.error("[image-storage] 保存内联图片失败:", err);
    return null;
  }
}

/**
 * 将成功生成的 OpenAI Images 响应中的所有图片后台写入 R2 的 images/ 目录。
 * - 已由 materializeImageUrls 写入 R2 的同源 /v1/images/files/ 链接自动跳过，避免重复写入
 * - 内联 b64_json / data URL 直接解码保存；外部上游 HTTP(S) 链接异步拉取并校验图片头后保存
 */
export async function saveOpenAIImages(
  response: unknown,
  requestUrl: string,
  options: { getBucket?: () => ImageResultsBucket | undefined; fetchImpl?: typeof fetch } = {},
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
        saved.push(await putImageBytes(bucket, bytes, contentType));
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
        saved.push(await putImageBytes(bucket, bytes, contentType));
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
  getBucket = imageBucket,
): Promise<string[]> {
  const images = [...geminiResponseImages(response)];
  if (images.length === 0) return [];
  const bucket = getBucket();
  if (!bucket) return [];
  const saved: string[] = [];
  for (const image of images) {
    try {
      const { bytes, contentType } = decodeImage(image.data);
      saved.push(await putImageBytes(bucket, bytes, contentType));
    } catch (err) {
      console.error("[image-storage] 保存 Gemini 图片失败:", err);
    }
  }
  return saved;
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
