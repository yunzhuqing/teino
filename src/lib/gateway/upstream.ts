import type { ApiType } from "../db/schema";

export const API_TYPE_LABELS: Record<ApiType, string> = {
  openai_chat: "Chat Completions",
  openai_responses: "OpenAI Responses",
  anthropic_messages: "Anthropic Messages",
  openai_images: "OpenAI Images",
  gemini_generate_content: "Gemini generateContent",
};

const PATHS: Record<ApiType, string> = {
  openai_chat: "/chat/completions",
  openai_responses: "/responses",
  anthropic_messages: "/messages",
  openai_images: "/images/generations",
  gemini_generate_content: "/models",
};

/** 图片接口的两个操作：生成与编辑 */
export type ImageOperation = "generations" | "edits";

/**
 * 合并入口的操作判定：JSON 体是生成，带 image / image[] 文件的 multipart 表单是编辑。
 * 返回 null 表示请求形态无法判定（multipart 里没有有效图片）。
 *
 * 只用于"一个入口两用"的场景；/v1/images/generations 与 /v1/images/edits
 * 仍各自独立并显式指定操作，不受这里影响。
 */
export function resolveImageOperation(isMultipart: boolean, form: FormData | null): ImageOperation | null {
  if (!isMultipart) return "generations";
  if (!form) return null;
  const hasImage = [...form.getAll("image"), ...form.getAll("image[]")].some(
    (value) => (typeof value === "string" ? value !== "" : value.size > 0),
  );
  return hasImage ? "edits" : null;
}

export interface UpstreamUrlOptions {
  operation?: ImageOperation;
  /** Gemini generateContent 的上游模型名，拼入路径 /models/{model}:generateContent */
  model?: string;
  /** Gemini 是否调用 :streamGenerateContent */
  stream?: boolean;
  /** Gemini 流式时的 alt 参数（如 "sse"）；未传时流式默认 "sse"，传 null 表示不附带 alt */
  alt?: string | null;
}

/**
 * baseUrl 形如 https://api.openai.com/v1、https://api.anthropic.com/v1
 * 或 https://generativelanguage.googleapis.com/v1beta
 */
export function buildUpstreamUrl(baseUrl: string, apiType: ApiType, options?: ImageOperation | UpstreamUrlOptions): string {
  const base = baseUrl.replace(/\/+$/, "");
  const opts: UpstreamUrlOptions = typeof options === "string" ? { operation: options } : (options ?? {});
  if (apiType === "openai_images") return `${base}/images/${opts.operation ?? "generations"}`;
  if (apiType === "gemini_generate_content") {
    const rawModel = (opts.model ?? "").replace(/^models\//, "");
    const modelPath = rawModel.split("/").map(encodeURIComponent).join("/");
    const action = opts.stream ? "streamGenerateContent" : "generateContent";
    const query = opts.stream && opts.alt !== null ? `?alt=${encodeURIComponent(opts.alt ?? "sse")}` : "";
    return `${base}/models/${modelPath}:${action}${query}`;
  }
  return base + PATHS[apiType];
}

const PASSTHROUGH_HEADERS = ["anthropic-version", "anthropic-beta", "openai-beta", "accept"];

/**
 * contentType 为 null 时不主动设置 content-type：multipart 请求必须让 fetch 自己
 * 生成带 boundary 的头，手写会破坏请求体。
 */
export function buildUpstreamHeaders(
  apiType: ApiType,
  apiKey: string,
  incoming: Headers,
  extra: Record<string, string>,
  contentType: string | null = "application/json",
): Headers {
  const h = new Headers();
  if (contentType) h.set("content-type", contentType);
  for (const name of PASSTHROUGH_HEADERS) {
    const v = incoming.get(name);
    if (v) h.set(name, v);
  }
  if (apiType === "anthropic_messages") {
    h.set("x-api-key", apiKey);
    if (!h.has("anthropic-version")) h.set("anthropic-version", "2023-06-01");
  } else if (apiType === "gemini_generate_content") {
    h.set("x-goog-api-key", apiKey);
  } else {
    h.set("authorization", `Bearer ${apiKey}`);
  }
  for (const [k, v] of Object.entries(extra)) h.set(k, v);
  return h;
}

export interface Usage {
  /** 未命中缓存的新增输入 token（各协议已归一化：命中/写入缓存的部分不在这里） */
  inputTokens?: number;
  outputTokens?: number;
  cacheReadTokens?: number;
  cacheWriteTokens?: number;
  /** Gemini 等多模态接口单次响应产出的图片张数（仅 >0 时写入） */
  imageCount?: number;
  /** 多模态细分用量（上游上报时填充，供通用计费规则引擎按模态计费） */
  inputTextTokens?: number;
  inputImageTokens?: number;
  inputAudioTokens?: number;
  inputVideoTokens?: number;
  outputTextTokens?: number;
  outputReasoningTokens?: number;
  outputImageTokens?: number;
  outputAudioTokens?: number;
  /** 实际触发的联网搜索次数（如 Gemini groundingMetadata.webSearchQueries） */
  webSearchCalls?: number;
}

function num(v: unknown): number | undefined {
  return typeof v === "number" && Number.isFinite(v) ? v : undefined;
}

/** Anthropic 的 cache_creation_input_tokens 可能是数字，也可能是按 TTL 分层的对象 */
function cacheCreation(v: unknown): number | undefined {
  if (typeof v === "number") return Number.isFinite(v) ? v : undefined;
  if (!v || typeof v !== "object") return undefined;
  let total = 0;
  let found = false;
  for (const n of Object.values(v as Record<string, unknown>)) {
    if (typeof n === "number" && Number.isFinite(n)) {
      total += n;
      found = true;
    }
  }
  return found ? total : undefined;
}

/**
 * 从任一种协议的响应对象 / SSE 事件中提取 usage，合并到 acc。
 *
 * 输入 token 的口径差异在这里抹平：
 * - Anthropic 的 input_tokens 不含缓存，cache_read / cache_creation 各自独立
 * - OpenAI 的 prompt_tokens / input_tokens **包含**命中缓存，需减去 cached_tokens
 *
 * 缓存字段采用「一旦拿到就锁定」的规则（与 inputTokens 的「>0 才覆盖」不同）：
 * 上游常在同一响应里重复上报 usage，某一帧把 cached_tokens 报成 0 时若直接覆盖，会丢掉真实值。
 */
export function mergeUsage(acc: Usage, obj: unknown): void {
  if (!obj || typeof obj !== "object") return;
  const o = obj as Record<string, unknown>;
  const candidates = [
    o.usage,
    (o.response as Record<string, unknown> | undefined)?.usage, // responses: response.completed
    (o.message as Record<string, unknown> | undefined)?.usage, // anthropic: message_start
  ];
  for (const u of candidates) {
    if (!u || typeof u !== "object") continue;
    const r = u as Record<string, unknown>;
    const details = r.prompt_tokens_details ?? r.input_tokens_details;
    const cached = num(r.cache_read_input_tokens) ?? (details && typeof details === "object" ? num((details as Record<string, unknown>).cached_tokens) : undefined);
    const rawInput = num(r.prompt_tokens) ?? num(r.input_tokens);
    // OpenAI 口径的输入总量包含缓存命中，OpenAI 系协议才会带 details
    const inputIncludesCache = details !== undefined;
    const input = rawInput === undefined ? undefined : inputIncludesCache ? Math.max(0, rawInput - (cached ?? 0)) : rawInput;

    if (input !== undefined && input > 0) acc.inputTokens = input;
    else if (input !== undefined && acc.inputTokens === undefined) acc.inputTokens = input;
    const output = num(r.completion_tokens) ?? num(r.output_tokens);
    if (output !== undefined) acc.outputTokens = output;

    if (cached !== undefined && acc.cacheReadTokens === undefined) acc.cacheReadTokens = cached;
    const write = cacheCreation(r.cache_creation_input_tokens);
    if (write !== undefined && acc.cacheWriteTokens === undefined) acc.cacheWriteTokens = write;

    // OpenAI 系多模态输入/输出细节（Chat / Responses / Images）
    if (details && typeof details === "object") {
      const d = details as Record<string, unknown>;
      const inText = num(d.text_tokens);
      const inImage = num(d.image_tokens);
      const inAudio = num(d.audio_tokens);
      if (inText !== undefined) acc.inputTextTokens = Math.max(0, inText - (cached ?? 0));
      if (inImage !== undefined) acc.inputImageTokens = inImage;
      if (inAudio !== undefined) acc.inputAudioTokens = inAudio;
    }
    const outDetails = r.completion_tokens_details ?? r.output_tokens_details;
    if (outDetails && typeof outDetails === "object") {
      const d = outDetails as Record<string, unknown>;
      const outText = num(d.text_tokens);
      const outImage = num(d.image_tokens);
      const outAudio = num(d.audio_tokens);
      const outReasoning = num(d.reasoning_tokens);
      if (outText !== undefined) acc.outputTextTokens = outText;
      if (outImage !== undefined) acc.outputImageTokens = outImage;
      if (outAudio !== undefined) acc.outputAudioTokens = outAudio;
      if (outReasoning !== undefined) acc.outputReasoningTokens = outReasoning;
    }
  }

  // Gemini usageMetadata：promptTokenCount 含 cachedContentTokenCount；thoughtsTokenCount 单独上报但按输出计费
  const gm = o.usageMetadata ?? o.usage_metadata;
  if (gm && typeof gm === "object") {
    const r = gm as Record<string, unknown>;
    const rawPrompt = num(r.promptTokenCount) ?? num(r.prompt_token_count);
    const cached = num(r.cachedContentTokenCount) ?? num(r.cached_content_token_count);
    if (rawPrompt !== undefined) {
      const input = Math.max(0, rawPrompt - (cached ?? 0));
      if (input > 0 || acc.inputTokens === undefined) acc.inputTokens = input;
    }
    const cand = num(r.candidatesTokenCount) ?? num(r.candidates_token_count);
    const thoughts = num(r.thoughtsTokenCount) ?? num(r.thoughts_token_count);
    if (cand !== undefined || thoughts !== undefined) {
      acc.outputTokens = (cand ?? 0) + (thoughts ?? 0);
    }
    if (thoughts !== undefined) acc.outputReasoningTokens = thoughts;
    if (cached !== undefined && acc.cacheReadTokens === undefined) acc.cacheReadTokens = cached;

    // Gemini 按模态细分 token（promptTokensDetails / cacheTokensDetails / candidatesTokensDetails）
    const promptMod = parseGeminiModalityCounts(r.promptTokensDetails ?? r.prompt_tokens_details);
    const cacheMod = parseGeminiModalityCounts(r.cacheTokensDetails ?? r.cache_tokens_details);
    if (promptMod) {
      if (promptMod.TEXT !== undefined) acc.inputTextTokens = Math.max(0, promptMod.TEXT - (cacheMod?.TEXT ?? 0));
      if (promptMod.IMAGE !== undefined) acc.inputImageTokens = Math.max(0, promptMod.IMAGE - (cacheMod?.IMAGE ?? 0));
      if (promptMod.AUDIO !== undefined) acc.inputAudioTokens = Math.max(0, promptMod.AUDIO - (cacheMod?.AUDIO ?? 0));
      if (promptMod.VIDEO !== undefined) acc.inputVideoTokens = Math.max(0, promptMod.VIDEO - (cacheMod?.VIDEO ?? 0));
    }
    const candMod = parseGeminiModalityCounts(r.candidatesTokensDetails ?? r.candidates_tokens_details);
    if (candMod) {
      if (candMod.TEXT !== undefined) acc.outputTextTokens = candMod.TEXT;
      if (candMod.IMAGE !== undefined) acc.outputImageTokens = candMod.IMAGE;
      if (candMod.AUDIO !== undefined) acc.outputAudioTokens = candMod.AUDIO;
    }
  }

  // Gemini 多模态生图与搜索计数
  const images = countGeminiResponseImages(o);
  if (images > 0) acc.imageCount = (acc.imageCount ?? 0) + images;
  const searchCalls = countGeminiWebSearchCalls(o);
  if (searchCalls > 0) acc.webSearchCalls = Math.max(acc.webSearchCalls ?? 0, searchCalls);
}

function parseGeminiModalityCounts(raw: unknown): Partial<Record<"TEXT" | "IMAGE" | "AUDIO" | "VIDEO", number>> | null {
  if (!Array.isArray(raw) || raw.length === 0) return null;
  const out: Partial<Record<"TEXT" | "IMAGE" | "AUDIO" | "VIDEO", number>> = {};
  let found = false;
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const r = item as Record<string, unknown>;
    const mod = typeof r.modality === "string" ? r.modality.toUpperCase() : "";
    const count = num(r.tokenCount) ?? num(r.token_count);
    if (count === undefined) continue;
    if (mod === "TEXT" || mod === "IMAGE" || mod === "AUDIO" || mod === "VIDEO") {
      out[mod] = (out[mod] ?? 0) + count;
      found = true;
    }
  }
  return found ? out : null;
}

function countGeminiWebSearchCalls(obj: unknown): number {
  if (!obj || typeof obj !== "object") return 0;
  const candidates = (obj as Record<string, unknown>).candidates;
  if (!Array.isArray(candidates)) return 0;
  for (const c of candidates) {
    if (!c || typeof c !== "object") continue;
    const gm = ((c as Record<string, unknown>).groundingMetadata ?? (c as Record<string, unknown>).grounding_metadata) as Record<string, unknown> | undefined;
    if (!gm || typeof gm !== "object") continue;
    const queries = gm.webSearchQueries ?? gm.web_search_queries;
    if (Array.isArray(queries) && queries.length > 0) return 1;
  }
  return 0;
}

/** 读取 Gemini generateContent 响应（或单个流式块）中的成品图。 */
export function* geminiResponseImages(obj: unknown): Generator<{ mimeType: string; data: string }> {
  if (!obj || typeof obj !== "object") return;
  const candidates = (obj as Record<string, unknown>).candidates;
  if (!Array.isArray(candidates)) return;
  for (const c of candidates) {
    if (!c || typeof c !== "object") continue;
    const content = (c as Record<string, unknown>).content;
    if (!content || typeof content !== "object") continue;
    const parts = (content as Record<string, unknown>).parts;
    if (!Array.isArray(parts)) continue;
    for (const p of parts) {
      if (!p || typeof p !== "object") continue;
      const part = p as Record<string, unknown>;
      if (part.thought === true) continue;
      const inline = (part.inlineData ?? part.inline_data) as Record<string, unknown> | undefined;
      if (!inline || typeof inline !== "object") continue;
      const mime = typeof inline.mimeType === "string" ? inline.mimeType : typeof inline.mime_type === "string" ? inline.mime_type : "";
      if (mime.toLowerCase().startsWith("image/") && typeof inline.data === "string" && inline.data.length > 0) {
        yield { mimeType: mime.toLowerCase(), data: inline.data };
      }
    }
  }
}

export function countGeminiResponseImages(obj: unknown): number {
  let total = 0;
  for (const _image of geminiResponseImages(obj)) total++;
  return total;
}

/**
 * 透传 SSE 流，同时旁路解析 usage（以及可选的流式成品图片回调）。
 * 返回新的流以及在流结束（或中断）时 resolve 的 usage。
 */
export function tapSseUsage(
  body: ReadableStream<Uint8Array>,
  options: { onImage?: (image: { mimeType: string; data: string }) => void } = {},
): {
  stream: ReadableStream<Uint8Array>;
  done: Promise<Usage>;
} {
  const usage: Usage = {};
  const decoder = new TextDecoder();
  let buffer = "";
  let resolve!: (u: Usage) => void;
  const done = new Promise<Usage>((r) => (resolve = r));

  const handleLine = (line: string) => {
    if (!line.startsWith("data:")) return;
    if (!line.includes("usage") && !line.includes("inlineData") && !line.includes("inline_data") && !line.includes("groundingMetadata") && !line.includes("grounding_metadata")) return;
    try {
      const parsed = JSON.parse(line.slice(5).trim());
      mergeUsage(usage, parsed);
      if (options.onImage) {
        for (const image of geminiResponseImages(parsed)) options.onImage(image);
      }
    } catch {
      // 非 JSON 行忽略
    }
  };

  const transform = new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, controller) {
      controller.enqueue(chunk);
      buffer += decoder.decode(chunk, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop() ?? "";
      for (const l of lines) handleLine(l.trimEnd());
    },
    flush() {
      handleLine(buffer.trimEnd());
      resolve(usage);
    },
  });

  const stream = body.pipeThrough(transform);
  const reader = stream.getReader();
  // 客户端中断时 flush 不会触发，兜底保证 done 不会永久挂起
  const guarded = new ReadableStream<Uint8Array>({
    async start(controller) {
      try {
        for (;;) {
          const { done: end, value } = await reader.read();
          if (end) break;
          controller.enqueue(value);
        }
        controller.close();
      } catch (err) {
        controller.error(err);
      } finally {
        resolve(usage);
      }
    },
    cancel(reason) {
      resolve(usage);
      // 只能取消 reader：stream 已被它锁定，直接调 stream.cancel 会抛 ERR_INVALID_STATE
      return reader.cancel(reason).catch(() => {});
    },
  });
  return { stream: guarded, done };
}

function geminiErrorStatus(status: number): string {
  if (status === 400) return "INVALID_ARGUMENT";
  if (status === 401) return "UNAUTHENTICATED";
  if (status === 402) return "FAILED_PRECONDITION";
  if (status === 403) return "PERMISSION_DENIED";
  if (status === 404) return "NOT_FOUND";
  if (status === 429) return "RESOURCE_EXHAUSTED";
  if (status === 503) return "UNAVAILABLE";
  return status >= 500 ? "INTERNAL" : "INVALID_ARGUMENT";
}

export function errorBody(apiType: ApiType, status: number, message: string): string {
  if (apiType === "anthropic_messages") {
    const type =
      status === 401 ? "authentication_error" : status === 404 ? "not_found_error" : status === 429 ? "rate_limit_error" : status >= 500 ? "api_error" : "invalid_request_error";
    return JSON.stringify({ type: "error", error: { type, message } });
  }
  if (apiType === "gemini_generate_content") {
    return JSON.stringify({ error: { code: status, message, status: geminiErrorStatus(status) } });
  }
  const type = status === 401 ? "invalid_api_key" : status >= 500 ? "server_error" : "invalid_request_error";
  return JSON.stringify({ error: { message, type, code: status } });
}

/** 是否应该切换到下一个上游重试 */
export function isRetryableStatus(status: number): boolean {
  return status === 408 || status === 409 || status === 429 || status >= 500;
}
