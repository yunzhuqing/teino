import type { ApiType } from "../db/schema";
import type { ImageOperation } from "../gateway/upstream";
import { nanoPreset } from "../image-sizes";
import type { BillingFacts, FactPrimitive } from "./rules";

/**
 * 从各类协议的请求体中提取标准化的 BillingFacts（用于通用计费规则引擎的条件匹配）。
 * 纯函数、无 IO，可直接单测。
 */

interface MediaScan {
  images: number;
  hasAudio: boolean;
  hasVideo: boolean;
}

function scanMedia(value: unknown, out: MediaScan, depth = 0): void {
  if (depth > 12 || !value || typeof value !== "object") return;
  if (Array.isArray(value)) {
    for (const item of value) scanMedia(item, out, depth + 1);
    return;
  }
  const o = value as Record<string, unknown>;
  const t = o.type;
  if (t === "image" || t === "image_url" || t === "input_image") {
    out.images++;
  } else if (t === "input_audio" || t === "audio") {
    out.hasAudio = true;
  } else if (t === "input_video" || t === "video") {
    out.hasVideo = true;
  }

  const inline = (o.inlineData ?? o.inline_data) as Record<string, unknown> | undefined;
  if (inline && typeof inline === "object") {
    const mime = String(inline.mimeType ?? inline.mime_type ?? "").toLowerCase();
    if (mime.startsWith("image/")) out.images++;
    else if (mime.startsWith("audio/")) out.hasAudio = true;
    else if (mime.startsWith("video/")) out.hasVideo = true;
  }

  const fileData = (o.fileData ?? o.file_data) as Record<string, unknown> | undefined;
  if (fileData && typeof fileData === "object") {
    const mime = String(fileData.mimeType ?? fileData.mime_type ?? "").toLowerCase();
    if (mime.startsWith("image/")) out.images++;
    else if (mime.startsWith("audio/")) out.hasAudio = true;
    else if (mime.startsWith("video/")) out.hasVideo = true;
  }

  for (const [k, v] of Object.entries(o)) {
    if (k === "data" || k === "inlineData" || k === "inline_data" || k === "fileData" || k === "file_data") continue;
    scanMedia(v, out, depth + 1);
  }
}

function detectWebSearch(body: Record<string, unknown>): boolean {
  if (body.web_search_options !== undefined && body.web_search_options !== null) return true;
  if (!Array.isArray(body.tools)) return false;
  return body.tools.some((t) => {
    if (!t || typeof t !== "object") return false;
    const o = t as Record<string, unknown>;
    if (o.googleSearch !== undefined || o.google_search !== undefined || o.googleSearchRetrieval !== undefined || o.google_search_retrieval !== undefined) {
      return true;
    }
    const type = typeof o.type === "string" ? o.type : "";
    return type === "web_search" || type === "web_search_preview" || type.startsWith("web_search_");
  });
}

function detectThinking(body: Record<string, unknown>): boolean {
  if (typeof body.reasoning_effort === "string" && body.reasoning_effort !== "none") return true;
  if (body.reasoning && typeof body.reasoning === "object") {
    const effort = (body.reasoning as Record<string, unknown>).effort;
    if (typeof effort === "string" && effort !== "none") return true;
  }
  if (body.thinking && typeof body.thinking === "object") {
    const type = (body.thinking as Record<string, unknown>).type;
    if (type === "enabled" || type === "adaptive") return true;
  }
  const genCfg = (body.generationConfig ?? body.generation_config) as Record<string, unknown> | undefined;
  if (genCfg && typeof genCfg === "object") {
    const tc = (genCfg.thinkingConfig ?? genCfg.thinking_config) as Record<string, unknown> | undefined;
    if (tc && typeof tc === "object") {
      const budget = tc.thinkingBudget ?? tc.thinking_budget;
      if (typeof budget === "number") return budget > 0;
      const level = tc.thinkingLevel ?? tc.thinking_level;
      if (typeof level === "string" && level.toLowerCase() !== "none") return true;
    }
  }
  return false;
}

function str(v: unknown): string | undefined {
  return typeof v === "string" && v.trim() ? v.trim() : undefined;
}

/** 从文本 / Gemini 网关请求体提取计费事实 */
export function extractGatewayFacts(params: {
  apiType: ApiType;
  body: Record<string, unknown>;
  priorityTier: string | null;
  period: string;
  contextTokens: number;
  outputImages?: number;
}): BillingFacts {
  const { body } = params;
  const media: MediaScan = { images: 0, hasAudio: false, hasVideo: false };
  scanMedia([body.messages, body.input, body.contents], media);

  const genCfg = (body.generationConfig ?? body.generation_config) as Record<string, unknown> | undefined;
  const imgCfg = genCfg && typeof genCfg === "object" ? ((genCfg.imageConfig ?? genCfg.image_config) as Record<string, unknown> | undefined) : undefined;
  const modalities = genCfg && typeof genCfg === "object" ? (genCfg.responseModalities ?? genCfg.response_modalities) : undefined;
  const wantsImage = Array.isArray(modalities) && modalities.some((m) => String(m).toUpperCase() === "IMAGE");

  const resolution = imgCfg ? str(imgCfg.imageSize ?? imgCfg.image_size) : str(body.resolution);
  const aspectRatio = imgCfg ? str(imgCfg.aspectRatio ?? imgCfg.aspect_ratio) : str(body.aspect_ratio ?? body.aspectRatio);
  const quality = str(body.quality);
  const size = (imgCfg && nanoPreset(aspectRatio, resolution)?.size) ?? str(body.size);

  const extras: Record<string, FactPrimitive> = {
    apiType: params.apiType,
  };
  if (imgCfg && str(imgCfg.personGeneration ?? imgCfg.person_generation)) {
    extras.personGeneration = str(imgCfg.personGeneration ?? imgCfg.person_generation)!;
  }

  return {
    period: params.period,
    contextTokens: params.contextTokens,
    priorityTier: params.priorityTier,
    operation: wantsImage ? (media.images > 0 ? "image_edit" : "image_generate") : "chat",
    resolution,
    size,
    quality,
    aspectRatio,
    hasReferenceImage: media.images > 0,
    hasReferenceVideo: media.hasVideo,
    hasAudio: media.hasAudio,
    webSearch: detectWebSearch(body),
    thinking: detectThinking(body),
    inputImages: media.images,
    outputImages: params.outputImages,
    extras,
  };
}

/** 从 OpenAI Images 请求体 / multipart 表单提取计费事实 */
export function extractImageFacts(params: {
  operation: ImageOperation;
  body: Record<string, unknown> | null;
  form: FormData | null;
  priorityTier: string | null;
  period: string;
  outputImages: number;
}): BillingFacts {
  const { body, form } = params;
  const readStr = (key: string): string | undefined => {
    const raw = form ? form.get(key) : body?.[key];
    return typeof raw === "string" && raw.trim() ? raw.trim() : undefined;
  };

  // 统计编辑请求里的输入图片数量（支持 multipart 的 image / image[] 以及 JSON 的 images / input_references / image）
  let inputImages = 0;
  if (form) {
    for (const key of ["image", "image[]"]) {
      for (const v of form.getAll(key)) {
        if (typeof v === "string" ? v !== "" : v.size > 0) inputImages++;
      }
    }
  } else if (body) {
    const raw = body.images ?? body.input_references ?? body.image;
    if (Array.isArray(raw)) inputImages = raw.filter((v) => v !== "" && v != null).length;
    else if (raw !== "" && raw != null) inputImages = 1;
  }

  const size = readStr("size");
  const quality = readStr("quality");
  const style = readStr("style");
  const background = readStr("background");
  const extras: Record<string, FactPrimitive> = {
    apiType: "openai_images",
  };
  if (style) extras.style = style;
  if (background) extras.background = background;

  return {
    period: params.period,
    priorityTier: params.priorityTier,
    operation: params.operation === "edits" ? "image_edit" : "image_generate",
    size,
    resolution: size,
    quality,
    hasReferenceImage: inputImages > 0,
    inputImages,
    outputImages: params.outputImages,
    extras,
  };
}
