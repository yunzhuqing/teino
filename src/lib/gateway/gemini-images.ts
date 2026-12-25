import { resolveImageDimensions } from "./image-dimensions";
import { isObj } from "./ir";
import { imageFromUrl } from "./protocol/shared";
import { geminiResponseImages, type ImageOperation, type Usage } from "./upstream";

interface ImageConfig {
  aspectRatio?: string;
  imageSize?: string;
  background?: "TRANSPARENT" | "OPAQUE";
}

async function inlineImage(input: unknown) {
  if (input instanceof Blob && input.size > 0 && input.type.startsWith("image/")) {
    return { mimeType: input.type, data: Buffer.from(await input.arrayBuffer()).toString("base64") };
  }
  const url = isObj(input) ? input.image_url : input;
  if (typeof url === "string") {
    const image = imageFromUrl(url);
    if (image.type === "base64" && image.mediaType.startsWith("image/") && image.data) {
      return { mimeType: image.mediaType, data: image.data };
    }
  }
  throw new Error("Gemini 上游需要 multipart 图片文件或 base64 图片 data URL");
}

export async function buildGeminiImageRequest(
  operation: ImageOperation,
  body: Record<string, unknown> | null,
  form: FormData | null,
) {
  const get = (key: string) => form ? form.get(key) : body?.[key];
  const prompt = get("prompt");
  if (typeof prompt !== "string" || !prompt.trim()) throw new Error("缺少 prompt 字段");
  const format = get("response_format");
  if (format != null && format !== "b64_json" && format !== "url") {
    throw new Error("response_format 必须为 url 或 b64_json");
  }
  const stream = get("stream");
  if (stream === true || stream === "true") throw new Error("Gemini 图片转换暂不支持 stream");
  for (const field of ["mask", "output_compression"]) {
    if (get(field) != null) throw new Error(`Gemini 图片转换暂不支持 ${field}`);
  }
  const outputFormat = get("output_format");
  if (outputFormat != null && outputFormat !== "png" && outputFormat !== "jpeg") {
    throw new Error("Gemini 上游的 output_format 只支持 png 或 jpeg");
  }

  const count = get("n") ?? 1;
  const n = typeof count === "string" ? Number(count) : count;
  if (typeof n !== "number" || !Number.isInteger(n) || n < 1 || n > 100) throw new Error("n 必须为 1 到 100 的整数");
  const dimensions = resolveImageDimensions(get, "gemini");
  const imageConfig: ImageConfig = {};
  if (dimensions.aspectRatio) imageConfig.aspectRatio = dimensions.aspectRatio;
  if (dimensions.resolution) imageConfig.imageSize = dimensions.resolution;
  const background = get("background");
  if (background === "opaque") imageConfig.background = "OPAQUE";
  if (background === "transparent") imageConfig.background = "TRANSPARENT";

  const input = get("images") ?? get("image");
  const images = form
    ? [...form].filter(([name]) => name === "image" || name === "image[]").map(([, value]) => value)
    : Array.isArray(input) ? input : input == null ? [] : [input];
  if (operation === "edits" && images.length === 0) throw new Error("图片编辑需要提供 image 或 images");
  const parts = [{ text: prompt }, ...await Promise.all(images.map(async (image) => ({ inlineData: await inlineImage(image) })))];

  return {
    inputImages: images.length,
    imageConfig,
    dimensions,
    json: JSON.stringify({
      contents: [{ role: "user", parts }],
      generationConfig: {
        responseModalities: ["TEXT", "IMAGE"],
        ...(n > 1 ? { candidateCount: n } : {}),
        ...(Object.keys(imageConfig).length > 0 ? { imageConfig } : {}),
        ...(outputFormat ? { responseFormat: { image: { mimeType: outputFormat === "png" ? "IMAGE_PNG" : "IMAGE_JPEG" } } } : {}),
      },
    }),
  };
}

export function buildOpenAIImageResponse(body: unknown, usage: Usage) {
  const images = [...geminiResponseImages(body)];
  const mimeType = images[0]?.mimeType;
  const outputFormat = mimeType?.match(/^image\/(png|jpeg|webp)$/)?.[1];
  const inputTokens = (usage.inputTokens ?? 0) + (usage.cacheReadTokens ?? 0);
  const outputTokens = usage.outputTokens ?? 0;
  return {
    created: Math.floor(Date.now() / 1000),
    data: images.map(({ data }) => ({ b64_json: data })),
    ...(outputFormat && images.every((image) => image.mimeType === mimeType) ? { output_format: outputFormat } : {}),
    ...(usage.inputTokens !== undefined || usage.outputTokens !== undefined ? {
      usage: { input_tokens: inputTokens, output_tokens: outputTokens, total_tokens: inputTokens + outputTokens },
    } : {}),
  };
}
