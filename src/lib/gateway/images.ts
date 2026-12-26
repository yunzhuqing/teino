import "server-only";
import { after } from "next/server";
import { BILLING_ENABLED, estimateCredits, settleRequest } from "../billing/settle";
import { extractImageFacts } from "../billing/facts";
import { formatCredit, parseCredit } from "../billing/money";
import { selectPeriod } from "../billing/pricing";
import type { UsageMetrics } from "../billing/rules";
import { sha256 } from "../crypto";
import type { ApiType } from "../db/schema";
import { imageSizeProfile } from "../image-sizes";
import { convertErrorBody } from "./convert";
import { buildGeminiImageRequest, buildOpenAIImageResponse } from "./gemini-images";
import { callUpstream, errorResponse, extractKey, parseJsonObject, pickHeaders } from "./http";
import { resolveImageDimensions } from "./image-dimensions";
import { materializeImageUrls, saveOpenAIImages } from "./image-storage";
import { writeLog, type LogEntry } from "./logs";
import { buildNativeImageRequest } from "./native-images";
import { buildOpenRouterEdit, isOpenRouterEdit } from "./openrouter-images";
import { parseJson } from "./protocol/shared";
import { loadRoutingContext, toBillingTarget, type CandidateWithSecret } from "./repository";
import { requestLogMetadata } from "./request-host";
import { planRoute, upstreamApiType } from "./routing";
import { isRetryableStatus, mergeUsage, resolveImageOperation, type ImageOperation, type Usage } from "./upstream";

const API_TYPE: ApiType = "openai_images";
const GEMINI = "gemini_generate_content";
const MAX_ATTEMPTS = Math.max(1, Number(process.env.GATEWAY_MAX_ATTEMPTS) || 3);
const TAG_HEADER = "x-gateway-tags";
/** 预检与兜底计数用的张数上限：多数供应商限制 10 张以内，留出余量避免异常 n 放大估算 */
const MAX_IMAGES = 100;

const errMsg = (err: unknown) => (err instanceof Error ? err.message : String(err));

/** 请求里的图片张数（JSON 的 n / multipart 的 n），异常值按 1 处理 */
function readImageCount(value: unknown): number {
  const n = typeof value === "number" ? value : typeof value === "string" ? Number(value) : NaN;
  return Number.isFinite(n) && n > 0 ? Math.min(Math.floor(n), MAX_IMAGES) : 1;
}

/** 响应里实际返回的图片张数；没有 data 数组时返回 0，由调用方回落到请求张数 */
function countResponseImages(parsed: unknown): number {
  if (!parsed || typeof parsed !== "object") return 0;
  const data = (parsed as { data?: unknown }).data;
  return Array.isArray(data) ? data.length : 0;
}

/** 与文本网关一致的优先级档位读取方式；图片请求通常不声明，按 1 倍计 */
function readPriorityTier(req: Request, body: Record<string, unknown> | null, form: FormData | null): string | null {
  const fields = ["service_tier", "priority", "x-gateway-priority"];
  for (const f of fields) {
    const v = body?.[f] ?? form?.get(f);
    if (typeof v === "string" && v.trim()) return v.trim();
  }
  return req.headers.get("x-gateway-priority")?.trim() || null;
}

/**
 * 图片生成 / 编辑网关。
 *
 * Gemini 上游转换为 generateContent，原生 Images 沿用上游协议。
 * 选择 URL 时，两条路径都可将内联图片存入 R2。
 *
 * operation 传 "auto" 时由请求形态判定（JSON → 生成，带 image 的 multipart → 编辑），
 * 供页面那种单一入口使用；/v1 的两个端点仍各自显式指定，语义与官方接口一致。
 */
export async function handleImageRequest(
  req: Request,
  requestedOperation: ImageOperation | "auto",
  options: { apiKey?: string } = {},
): Promise<Response> {
  const started = Date.now();
  const key = options.apiKey ?? extractKey(req);
  if (!key) return errorResponse(API_TYPE, 401, "缺少 API Key（Authorization: Bearer 或 x-api-key）");

  const contentType = req.headers.get("content-type") ?? "";
  const isMultipart = contentType.toLowerCase().includes("multipart/form-data");

  let body: Record<string, unknown> | null = null;
  let form: FormData | null = null;
  if (isMultipart) {
    try {
      form = await req.formData();
    } catch {
      return errorResponse(API_TYPE, 400, "multipart 请求体解析失败");
    }
  } else {
    body = await parseJsonObject(req);
    if (!body) return errorResponse(API_TYPE, 400, "请求体必须为 JSON 对象或 multipart/form-data");
  }

  let operation: ImageOperation;
  if (requestedOperation === "auto") {
    const resolved = resolveImageOperation(isMultipart, form);
    if (!resolved) return errorResponse(API_TYPE, 400, "图片编辑需要上传 image 文件；如需生成图片请发送 JSON 请求体");
    operation = resolved;
  } else {
    // 显式指定操作时原样转发：/v1 的语义与官方接口一致，不额外校验字段，避免拦下上游自定义的表单
    operation = requestedOperation;
  }

  const rawModel = form ? form.get("model") : body?.model;
  const model = typeof rawModel === "string" ? rawModel.trim() : "";
  if (!model) return errorResponse(API_TYPE, 400, "缺少 model 字段");

  const wantsUrl = (form ? form.get("response_format") : body?.response_format) === "url";
  const stream = form ? form.get("stream") : body?.stream;
  if (wantsUrl && (stream === true || stream === "true")) {
    return errorResponse(API_TYPE, 400, "response_format=url 适用于同步图片请求");
  }

  const requestedImages = readImageCount(form ? form.get("n") : body?.n);
  const priorityTier = readPriorityTier(req, body, form);
  const requiredTagNames = (req.headers.get(TAG_HEADER) ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

  const { callerResult, candidates, requiredTagIds, periods, currencies } = await loadRoutingContext(sha256(key), model, requiredTagNames);
  if (!callerResult.ok) return errorResponse(API_TYPE, 401, callerResult.reason);
  const { caller } = callerResult;

  let plan = planRoute(candidates, { model, apiType: API_TYPE, callerTagIds: caller.tagIds, requiredTagIds });
  let geminiRequest: Awaited<ReturnType<typeof buildGeminiImageRequest>> | undefined;
  let requestError: string | undefined;
  if (plan.some((target) => upstreamApiType(target, API_TYPE) === GEMINI)) {
    try {
      geminiRequest = await buildGeminiImageRequest(operation, body, form);
    } catch (err) {
      requestError = errMsg(err);
      plan = plan.filter((target) => upstreamApiType(target, API_TYPE) !== GEMINI);
    }
  }
  const needsOpenRouterEdit = (target: CandidateWithSecret) =>
    upstreamApiType(target, API_TYPE) === API_TYPE && isOpenRouterEdit(target.provider.baseUrl, operation);
  let openRouterEdit: Awaited<ReturnType<typeof buildOpenRouterEdit>> | undefined;
  if (form && plan.some(needsOpenRouterEdit)) {
    try {
      openRouterEdit = await buildOpenRouterEdit(form);
    } catch (err) {
      requestError = errMsg(err);
      plan = plan.filter((target) => !needsOpenRouterEdit(target));
    }
  }

  const readField = (key: string) => (form ? form.get(key) : body?.[key]);
  const targetDimensions = new Map<string, ReturnType<typeof resolveImageDimensions>>();
  const compatibleTargets: CandidateWithSecret[] = [];
  for (const target of plan) {
    if (upstreamApiType(target, API_TYPE) === GEMINI) {
      compatibleTargets.push(target);
      continue;
    }
    const profile = imageSizeProfile(target.upstreamModel, model);
    if (!profile) {
      compatibleTargets.push(target);
      continue;
    }
    try {
      targetDimensions.set(target.modelId, resolveImageDimensions(readField, profile));
      compatibleTargets.push(target);
    } catch (err) {
      requestError = errMsg(err);
    }
  }
  plan = compatibleTargets.slice(0, MAX_ATTEMPTS);

  const imageFacts = (target: CandidateWithSecret, period: string, outputImages: number) => {
    const facts = extractImageFacts({ operation, body, form, priorityTier, period, outputImages });
    if (upstreamApiType(target, API_TYPE) !== GEMINI || !geminiRequest) {
      const dims = targetDimensions.get(target.modelId);
      if (!dims) return facts;
      return {
        ...facts,
        ...(dims.aspectRatio ? { aspectRatio: dims.aspectRatio } : {}),
        ...(dims.resolution ? { resolution: dims.resolution } : {}),
        ...(dims.size ? { size: dims.size } : {}),
      };
    }
    return {
      ...facts,
      ...geminiRequest.dimensions,
      hasReferenceImage: geminiRequest.inputImages > 0,
      inputImages: geminiRequest.inputImages,
    };
  };

  const log: LogEntry = {
    ...requestLogMetadata(req),
    apiKeyId: caller.apiKeyId,
    userId: caller.userId,
    providerId: null,
    modelId: null,
    apiType: API_TYPE,
    upstreamApiType: null,
    model,
    stream: false,
    status: 0,
    attempts: 0,
    latencyMs: 0,
  };
  const errors: string[] = [];
  let chargedTarget: CandidateWithSecret | null = null;

  const finish = async (status: number, usage: Usage = {}, imageCount = 0) => {
    const requestLogId = await writeLog({
      ...log,
      inputTokens: usage.inputTokens,
      outputTokens: usage.outputTokens,
      cacheReadTokens: usage.cacheReadTokens,
      cacheWriteTokens: usage.cacheWriteTokens,
      imageCount,
      status,
      latencyMs: Date.now() - started,
      error: errors.join("\n") || undefined,
    });
    // 只有成功转发到某个上游的请求才计费：4xx/5xx 没有被服务，不应扣费
    if (!chargedTarget || status >= 400) return;
    const period = selectPeriod(periods, new Date());
    const facts = imageFacts(chargedTarget, period, imageCount);
    const metrics: UsageMetrics = {
      input_tokens: usage.inputTokens ?? 0,
      output_tokens: usage.outputTokens ?? 0,
      cache_read_tokens: usage.cacheReadTokens ?? 0,
      cache_write_tokens: usage.cacheWriteTokens ?? 0,
      ...(usage.inputTextTokens !== undefined ? { input_text_tokens: usage.inputTextTokens } : {}),
      ...(usage.inputImageTokens !== undefined ? { input_image_tokens: usage.inputImageTokens } : {}),
      ...(usage.outputImageTokens !== undefined ? { output_image_tokens: usage.outputImageTokens } : {}),
      ...(facts.inputImages ? { input_images: facts.inputImages } : {}),
      output_images: imageCount,
    };
    await settleRequest({
      apiKeyId: caller.apiKeyId,
      userId: caller.userId,
      requestLogId,
      target: toBillingTarget(chargedTarget),
      inputTokens: usage.inputTokens ?? 0,
      outputTokens: usage.outputTokens ?? 0,
      cacheReadTokens: usage.cacheReadTokens ?? 0,
      cacheWriteTokens: usage.cacheWriteTokens ?? 0,
      imageCount,
      facts,
      metrics,
      priorityTier,
      periods,
      currencies,
    });
  };

  if (plan.length === 0) {
    const status = requestError ? 400 : 404;
    const reason = requestError ?? `没有可用于图片模型 "${model}" 的上游（请检查对外模型名、上游协议 OpenAI Images 或 Gemini generateContent，以及标签路由）`;
    errors.push(reason);
    after(() => finish(status));
    return errorResponse(API_TYPE, status, reason);
  }

  // 余额预检：按请求张数估算，不足则直接拒绝
  if (BILLING_ENABLED) {
    const target = plan[0];
    const period = selectPeriod(periods, new Date());
    const preFacts = imageFacts(target, period, requestedImages);
    const preMetrics: UsageMetrics = {
      ...(preFacts.inputImages ? { input_images: preFacts.inputImages } : {}),
      output_images: requestedImages,
    };
    const estimated = estimateCredits({
      target: toBillingTarget(target),
      inputTokens: 0,
      outputTokens: 0,
      imageCount: requestedImages,
      facts: preFacts,
      metrics: preMetrics,
      priorityTier,
      period,
      currencies,
    });
    const balance = parseCredit(caller.creditBalance);
    if (estimated !== null && (balance <= 0n || balance - estimated < 0n)) {
      errors.push(`积分余额不足：当前 ${caller.creditBalance}，本次预计消耗 ${formatCredit(estimated)}`);
      after(() => finish(402));
      return errorResponse(API_TYPE, 402, "积分余额不足", { "x-gateway-balance": caller.creditBalance });
    }
  }

  let lastFailure: { status: number; text: string; headers: Headers } | null = null;

  for (const target of plan) {
    const upstream = upstreamApiType(target, API_TYPE);
    const convertedRequest = upstream === GEMINI ? geminiRequest : undefined;
    const converting = convertedRequest !== undefined;
    // URL 由网关保证，原生 Images 上游可返回它的默认格式。
    // 只改写本次上游请求；原始表单和 edits 语义保留给故障转移、日志与计费。
    const routerEdit = openRouterEdit && needsOpenRouterEdit(target) ? openRouterEdit : undefined;
    const dims = targetDimensions.get(target.modelId);
    const upstreamBody = convertedRequest?.json
      ?? buildNativeImageRequest(
        routerEdit?.body ?? body,
        routerEdit ? null : form,
        target.upstreamModel,
        wantsUrl,
        dims?.size,
        dims !== undefined,
      );

    log.attempts++;
    log.providerId = target.provider.id;
    log.modelId = target.modelId;
    log.upstreamApiType = converting ? upstream : null;

    let res: Response;
    try {
      res = await callUpstream(req, upstream, target, upstreamBody, {
        operation: routerEdit?.operation ?? operation,
        contentType: typeof upstreamBody === "string" ? "application/json" : null,
      });
    } catch (err) {
      errors.push(`${target.provider.name}: ${errMsg(err)}`);
      if (req.signal.aborted) break;
      continue;
    }

    const status = res.status;
    const headers = pickHeaders(res.headers);
    if (converting) {
      headers.set("x-gateway-upstream-api", upstream);
      headers.set("content-type", "application/json");
    }
    if (!res.ok) {
      const text = await res.text().catch(() => "");
      errors.push(`${target.provider.name}: HTTP ${status} ${text.slice(0, 300)}`);
      const responseText = converting ? convertErrorBody(API_TYPE, status, text) : text;
      if (isRetryableStatus(status)) {
        lastFailure = { status, text: responseText, headers };
        continue;
      }
      headers.set("x-gateway-provider", encodeURIComponent(target.provider.name));
      headers.set("x-gateway-attempts", String(log.attempts));
      const parsed = parseJson(text);
      const usage: Usage = {};
      mergeUsage(usage, parsed);
      // 保留原生 Images 上游失败请求的用量日志。
      after(() => finish(status, usage, converting ? 0 : countResponseImages(parsed) || requestedImages));
      return new Response(responseText, { status, headers });
    }

    headers.set("x-gateway-provider", encodeURIComponent(target.provider.name));
    headers.set("x-gateway-attempts", String(log.attempts));
    const text = await res.text();
    const parsed = parseJson(text);
    const usage: Usage = {};
    mergeUsage(usage, parsed);

    const converted = converting ? buildOpenAIImageResponse(parsed, usage) : null;
    const actualImages = countResponseImages(converted ?? parsed);
    if (converting && actualImages === 0) {
      const reason = "Gemini 上游未返回可用的成品图";
      errors.push(`${target.provider.name}: ${reason}`);
      after(() => finish(502, usage));
      return errorResponse(API_TYPE, 502, reason, Object.fromEntries(headers));
    }

    let result: Record<string, unknown> | null = converted;
    if (wantsUrl) {
      try {
        const hosted = await materializeImageUrls(converted ?? parsed, req.url);
        if (hosted) {
          headers.set("content-type", "application/json");
          headers.set("cache-control", "private, no-store");
          result = hosted;
        }
      } catch (err) {
        errors.push(`生成图片链接失败: ${errMsg(err)}`);
        after(() => finish(502, usage, actualImages));
        return errorResponse(API_TYPE, 502, "无法生成图片链接", Object.fromEntries(headers));
      }
    }

    chargedTarget = target;
    const billedImages = actualImages || requestedImages;
    const archivePayload = converted ?? parsed;
    after(async () => {
      await Promise.allSettled([
        finish(status, usage, billedImages),
        saveOpenAIImages(archivePayload, req.url, { userId: caller.userId, model, operation }),
      ]);
    });
    return new Response(result ? JSON.stringify(result) : text, { status, headers });
  }

  const status = lastFailure?.status ?? 502;
  after(() => finish(status));
  if (lastFailure) {
    lastFailure.headers.set("x-gateway-attempts", String(log.attempts));
    return new Response(lastFailure.text, { status, headers: lastFailure.headers });
  }
  return errorResponse(API_TYPE, 502, `所有上游均失败：${errors.join(" | ")}`, {
    "x-gateway-attempts": String(log.attempts),
  });
}
