import "server-only";
import { after } from "next/server";
import { BILLING_ENABLED, estimateCredits, settleRequest } from "../billing/settle";
import { extractImageFacts } from "../billing/facts";
import { formatCredit, parseCredit } from "../billing/money";
import { selectPeriod } from "../billing/pricing";
import type { UsageMetrics } from "../billing/rules";
import { sha256 } from "../crypto";
import type { ApiType } from "../db/schema";
import { callUpstream, errorResponse, extractKey, parseJsonObject, pickHeaders } from "./http";
import { writeLog, type LogEntry } from "./logs";
import { loadRoutingContext, toBillingTarget, type CandidateWithSecret } from "./repository";
import { requestLogMetadata } from "./request-host";
import { planRoute } from "./routing";
import { isRetryableStatus, mergeUsage, resolveImageOperation, type ImageOperation, type Usage } from "./upstream";

/** 图片接口始终使用 OpenAI Images 协议，不做跨协议转换 */
const API_TYPE: ApiType = "openai_images";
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

/** 复制一份 multipart 表单并把 model 换成上游模型名 */
function withUpstreamModel(form: FormData, upstreamModel: string): FormData {
  const next = new FormData();
  for (const [key, value] of form) next.append(key, value);
  next.set("model", upstreamModel);
  return next;
}

/**
 * 图片生成 / 编辑网关。
 *
 * 与文本网关共用鉴权、路由、故障转移、日志与计费，差别只在请求体：
 * 生成是 JSON，编辑是 multipart；两者都按 OpenAI Images 协议原样转发。
 * 响应原样返回（b64_json 或 url 都支持），只在旁路解析 usage 与图片张数用于计费。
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

  const requestedImages = readImageCount(form ? form.get("n") : body?.n);
  const priorityTier = readPriorityTier(req, body, form);
  const requiredTagNames = (req.headers.get(TAG_HEADER) ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

  const { callerResult, candidates, requiredTagIds, periods, currencies } = await loadRoutingContext(sha256(key), model, requiredTagNames);
  if (!callerResult.ok) return errorResponse(API_TYPE, 401, callerResult.reason);
  const { caller } = callerResult;

  let plan = planRoute(candidates, { model, apiType: API_TYPE, callerTagIds: caller.tagIds, requiredTagIds }).slice(0, MAX_ATTEMPTS);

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
    const facts = extractImageFacts({ operation, body, form, priorityTier, period, outputImages: imageCount });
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
    const reason = `没有可用于图片模型 "${model}" 的上游（请检查模型、供应商是否勾选 OpenAI Images 协议与标签路由）`;
    errors.push(reason);
    after(() => finish(404));
    return errorResponse(API_TYPE, 404, reason);
  }

  // 余额预检：按请求张数估算，不足则直接拒绝
  if (BILLING_ENABLED) {
    const target = plan[0];
    const period = selectPeriod(periods, new Date());
    const preFacts = extractImageFacts({ operation, body, form, priorityTier, period, outputImages: requestedImages });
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
    // multipart 每次尝试都要重建：FormData 一经 fetch 就不能保证还能再次读取文件
    const upstreamBody: BodyInit = form ? withUpstreamModel(form, target.upstreamModel) : JSON.stringify({ ...(body ?? {}), model: target.upstreamModel });
    const contentTypeOut = form ? null : "application/json";

    log.attempts++;
    log.providerId = target.provider.id;
    log.modelId = target.modelId;
    log.upstreamApiType = null;

    let res: Response;
    try {
      res = await callUpstream(req, API_TYPE, target, upstreamBody, { operation, contentType: contentTypeOut });
    } catch (err) {
      errors.push(`${target.provider.name}: ${errMsg(err)}`);
      if (req.signal.aborted) break;
      continue;
    }

    if (!res.ok && isRetryableStatus(res.status)) {
      const text = await res.text().catch(() => "");
      errors.push(`${target.provider.name}: HTTP ${res.status} ${text.slice(0, 300)}`);
      lastFailure = { status: res.status, text, headers: pickHeaders(res.headers) };
      continue;
    }

    const status = res.status;
    const headers = pickHeaders(res.headers);
    headers.set("x-gateway-provider", encodeURIComponent(target.provider.name));
    headers.set("x-gateway-attempts", String(log.attempts));
    chargedTarget = target;

    const text = await res.text();
    const usage: Usage = {};
    let actualImages = 0;
    try {
      const parsed: unknown = JSON.parse(text);
      mergeUsage(usage, parsed);
      actualImages = countResponseImages(parsed);
    } catch {
      // 非 JSON 响应（多为上游的纯文本错误）按原样透传
    }
    // 上游未返回图片列表时按请求张数计费，避免成功响应被漏计
    const billedImages = actualImages > 0 ? actualImages : requestedImages;
    if (!res.ok) errors.push(`${target.provider.name}: HTTP ${status} ${text.slice(0, 300)}`);

    after(() => finish(status, usage, billedImages));
    return new Response(text, { status, headers });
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
