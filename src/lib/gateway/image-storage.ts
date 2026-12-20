import { getCloudflareContext } from "@opennextjs/cloudflare";
import { isObj } from "./ir";
import { imageFromUrl } from "./protocol/shared";

const IMAGE_TTL_MS = 24 * 60 * 60 * 1000;
const IMAGE_PREFIX = "images/";
const IMAGE_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const CACHE_CONTROL = "private, no-store";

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
      const publicUrl = new URL(`/v1/images/files/${id}`, requestUrl).href;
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
