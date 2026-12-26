import "server-only";
import { after } from "next/server";
import { BILLING_ENABLED, estimateCredits, settleRequest } from "../billing/settle";
import { estimateInputTokens, estimateOutputTokens } from "../billing/estimate";
import { extractGatewayFacts } from "../billing/facts";
import { formatCredit, parseCredit } from "../billing/money";
import { selectPeriod } from "../billing/pricing";
import type { UsageMetrics } from "../billing/rules";
import { decrypt, encrypt, sha256 } from "../crypto";
import { buildUpstreamRequest, convertErrorBody, convertResponse, convertStream, parseClientRequest } from "./convert";
import { callUpstream, errorResponse, extractKey, parseJsonObject, pickHeaders } from "./http";
import { saveGeminiImages, saveInlineImage } from "./image-storage";
import type { IrRequest } from "./ir";
import { requestUsesWebSearch, type DeepSeekReplay, type TextApiType } from "./protocol";
import { writeLog, type LogEntry } from "./logs";
import { loadRoutingContext, toBillingTarget, type CandidateWithSecret } from "./repository";
import { requestLogMetadata } from "./request-host";
import { planRoute, upstreamApiType } from "./routing";
import { isRetryableStatus, mergeUsage, tapSseUsage, type Usage } from "./upstream";

const MAX_ATTEMPTS = Math.max(1, Number(process.env.GATEWAY_MAX_ATTEMPTS) || 3);
const DEFAULT_MAX_TOKENS = Math.max(1, Number(process.env.GATEWAY_DEFAULT_MAX_TOKENS) || 4096);
const TAG_HEADER = "x-gateway-tags";
/** 请求声明的优先级档位，用于查模型的价格倍率；不同协议字段名不同 */
const PRIORITY_FIELDS = ["service_tier", "priority", "x-gateway-priority"];

const errMsg = (err: unknown) => (err instanceof Error ? err.message : String(err));

/** 不在 Worker 中保存会话；用 GCM 附加认证数据隔离不同 Key、供应商和模型。 */
function deepSeekReplayFor(target: CandidateWithSecret, apiKeyId: string): DeepSeekReplay | undefined {
  if (!/^https:\/\/api\.deepseek\.com(?::443)?(?:\/|$)/i.test(target.provider.baseUrl)) return;
  const context = JSON.stringify(["deepseek-replay-v1", apiKeyId, target.provider.id, target.upstreamModel]);
  return {
    seal: (text) => encrypt(text, context),
    open(token) {
      try {
        return decrypt(token, context);
      } catch {
        // 旧会话或其他路由的密文不能作为 DeepSeek 的推理内容。
        return undefined;
      }
    },
  };
}

/** 从请求体或请求头里取请求声明的优先级档位 */
function readPriorityTier(req: Request, body: Record<string, unknown>): string | null {
  for (const f of PRIORITY_FIELDS) {
    const v = body[f];
    if (typeof v === "string" && v.trim()) return v.trim();
  }
  const header = req.headers.get("x-gateway-priority");
  return header?.trim() || null;
}

export interface GatewayRequestOptions {
  /** Gemini 等协议从 URL 路径提取 model，而非从请求体 */
  model?: string;
  /** Gemini 等协议通过路径 (:streamGenerateContent) 决定是否流式，而非 body.stream */
  stream?: boolean;
  /** 内置工作台代调时直接传入解密后的 Key */
  apiKey?: string;
  /** Gemini streamGenerateContent 透传时保留客户端的 alt 参数（如 "sse"）；传 null 表示不附带 alt */
  geminiAlt?: string | null;
}

/** 读取 Gemini 生图请求的预期张数（用于按张计费模型的预检与兜底） */
function readGeminiRequestedImages(body: Record<string, unknown>): number {
  const cfg = (body.generationConfig ?? body.generation_config) as Record<string, unknown> | undefined;
  const n = cfg && typeof cfg === "object" ? Number(cfg.candidateCount ?? cfg.candidate_count) : NaN;
  return Number.isFinite(n) && n > 0 ? Math.min(Math.floor(n), 8) : 1;
}

export async function handleGatewayRequest(req: Request, apiType: TextApiType, options: GatewayRequestOptions = {}): Promise<Response> {
  const started = Date.now();
  const key = options.apiKey ?? extractKey(req);
  if (!key) return errorResponse(apiType, 401, "缺少 API Key（Authorization: Bearer、x-api-key、x-goog-api-key 或 ?key=）");

  const body = await parseJsonObject(req);
  if (!body) return errorResponse(apiType, 400, "请求体必须为 JSON 对象");
  const model = options.model ?? (typeof body.model === "string" ? body.model : "");
  if (!model) return errorResponse(apiType, 400, "缺少 model 字段");
  const isStream = options.stream ?? body.stream === true;

  const requiredTagNames = (req.headers.get(TAG_HEADER) ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

  const { callerResult, candidates, requiredTagIds, periods, currencies } = await loadRoutingContext(sha256(key), model, requiredTagNames);
  if (!callerResult.ok) return errorResponse(apiType, 401, callerResult.reason);
  const { caller } = callerResult;
  const priorityTier = readPriorityTier(req, body);

  const webSearchRequested = requestUsesWebSearch(apiType, body);
  const routeRequest = { model, apiType, callerTagIds: caller.tagIds, requiredTagIds, requiresWebSearch: webSearchRequested };
  let plan = planRoute(candidates, routeRequest);

  const log: LogEntry = {
    ...requestLogMetadata(req),
    apiKeyId: caller.apiKeyId,
    userId: caller.userId,
    providerId: null,
    modelId: null,
    apiType,
    upstreamApiType: null,
    model,
    stream: isStream,
    status: 0,
    attempts: 0,
    latencyMs: 0,
  };
  const errors: string[] = [];
  /** 记录本次实际命中的上游，结算时按它的价格计费（可能是故障转移后的那个） */
  let chargedTarget: CandidateWithSecret | null = null;

  const buildMetrics = (usage: Usage, billedImages: number, inputImages: number): UsageMetrics => ({
    input_tokens: usage.inputTokens ?? 0,
    output_tokens: usage.outputTokens ?? 0,
    cache_read_tokens: usage.cacheReadTokens ?? 0,
    cache_write_tokens: usage.cacheWriteTokens ?? 0,
    ...(usage.inputTextTokens !== undefined ? { input_text_tokens: usage.inputTextTokens } : {}),
    ...(usage.inputImageTokens !== undefined ? { input_image_tokens: usage.inputImageTokens } : {}),
    ...(usage.inputAudioTokens !== undefined ? { input_audio_tokens: usage.inputAudioTokens } : {}),
    ...(usage.inputVideoTokens !== undefined ? { input_video_tokens: usage.inputVideoTokens } : {}),
    ...(usage.outputTextTokens !== undefined ? { output_text_tokens: usage.outputTextTokens } : {}),
    ...(usage.outputReasoningTokens !== undefined ? { output_reasoning_tokens: usage.outputReasoningTokens } : {}),
    ...(usage.outputImageTokens !== undefined ? { output_image_tokens: usage.outputImageTokens } : {}),
    ...(usage.outputAudioTokens !== undefined ? { output_audio_tokens: usage.outputAudioTokens } : {}),
    ...(inputImages > 0 ? { input_images: inputImages } : {}),
    ...(billedImages > 0 ? { output_images: billedImages } : {}),
    ...(usage.webSearchCalls ? { web_search_calls: usage.webSearchCalls } : {}),
  });

  const finish = async (status: number, usage: Usage = {}) => {
    const actualImages = usage.imageCount ?? 0;
    const billedImages =
      chargedTarget && chargedTarget.billingUnit === "image"
        ? actualImages > 0
          ? actualImages
          : readGeminiRequestedImages(body)
        : actualImages;
    const requestLogId = await writeLog({
      ...log,
      inputTokens: usage.inputTokens,
      outputTokens: usage.outputTokens,
      cacheReadTokens: usage.cacheReadTokens,
      cacheWriteTokens: usage.cacheWriteTokens,
      imageCount: billedImages,
      status,
      latencyMs: Date.now() - started,
      error: errors.join("\n") || undefined,
    });
    // 只有成功转发到某个上游的请求才计费：4xx/5xx 没有被服务，不应扣费
    if (!chargedTarget || status >= 400) return;
    const period = selectPeriod(periods, new Date());
    const contextTokens = (usage.inputTokens ?? 0) + (usage.cacheReadTokens ?? 0) + (usage.cacheWriteTokens ?? 0);
    const facts = extractGatewayFacts({ apiType, body, priorityTier, period, contextTokens, outputImages: billedImages });
    const metrics = buildMetrics(usage, billedImages, facts.inputImages ?? 0);
    await settleRequest({
      apiKeyId: caller.apiKeyId,
      userId: caller.userId,
      requestLogId,
      target: toBillingTarget(chargedTarget),
      inputTokens: usage.inputTokens ?? 0,
      outputTokens: usage.outputTokens ?? 0,
      cacheReadTokens: usage.cacheReadTokens ?? 0,
      cacheWriteTokens: usage.cacheWriteTokens ?? 0,
      imageCount: billedImages,
      facts,
      metrics,
      priorityTier,
      periods,
      currencies,
    });
  };

  // 有候选模型可命中，但都未开启联网搜索能力：这是调用方法/模型能力配置问题，返回 400
  if (webSearchRequested && plan.length === 0 && planRoute(candidates, { ...routeRequest, requiresWebSearch: false }).length > 0) {
    const message = `模型 "${model}" 未启用联网搜索能力`;
    after(() => finish(400));
    return errorResponse(apiType, 400, message);
  }

  // 需要协议转换时只解析一次请求；无法转换则剔除需要转换的上游，只剩同协议上游可用
  let ir: IrRequest | null = null;
  let requestError: string | null = null;
  if (plan.some((t) => upstreamApiType(t, apiType) !== apiType)) {
    try {
      ir = parseClientRequest(apiType, body);
      if (options.stream !== undefined) ir = { ...ir, stream: isStream };
    } catch (err) {
      requestError = errMsg(err);
      plan = plan.filter((t) => upstreamApiType(t, apiType) === apiType);
    }
  }
  plan = plan.slice(0, MAX_ATTEMPTS);

  if (plan.length === 0) {
    const status = requestError ? 400 : 404;
    errors.push(requestError ?? `没有可用于模型 "${model}" 的上游（请检查模型、供应商 API 类型与标签路由）`);
    after(() => finish(status));
    return errorResponse(apiType, status, errors[0]);
  }

  // 余额预检：按最可能的落点估算成本，不足则直接拒绝，不转发到上游
  if (BILLING_ENABLED) {
    const target = plan[0];
    const period = selectPeriod(periods, new Date());
    const estInput = estimateInputTokens(body);
    const estOutput = estimateOutputTokens(body, target.defaultMaxTokens ?? DEFAULT_MAX_TOKENS);
    const estImages = target.billingUnit === "image" || target.billingRules ? readGeminiRequestedImages(body) : 0;
    const preFacts = extractGatewayFacts({ apiType, body, priorityTier, period, contextTokens: estInput, outputImages: estImages });
    const preMetrics: UsageMetrics = {
      input_tokens: estInput,
      output_tokens: estOutput,
      ...(preFacts.inputImages ? { input_images: preFacts.inputImages } : {}),
      ...(preFacts.operation !== "chat" && estImages > 0 ? { output_images: estImages } : {}),
      ...(preFacts.webSearch ? { web_search_calls: 1 } : {}),
    };
    const estimated = estimateCredits({
      target: toBillingTarget(target),
      inputTokens: estInput,
      outputTokens: estOutput,
      imageCount: target.billingUnit === "image" ? estImages : 0,
      facts: preFacts,
      metrics: preMetrics,
      priorityTier,
      period,
      currencies,
    });
    const balance = parseCredit(caller.creditBalance);
    // 估算失败（没有匹配价位/汇率）时不拦截，交给结算阶段记录告警
    if (estimated !== null && (balance <= 0n || balance - estimated < 0n)) {
      // estimated 是 1e-6 标度的定标整数，必须格式化后再展示，否则会把 388.5976 显示成 388597600
      errors.push(`积分余额不足：当前 ${caller.creditBalance}，本次预计消耗 ${formatCredit(estimated)}`);
      after(() => finish(402));
      return errorResponse(apiType, 402, "积分余额不足", { "x-gateway-balance": caller.creditBalance });
    }
  }

  let lastFailure: { status: number; text: string; headers: Headers } | null = null;

  for (const target of plan) {
    // 路由已按协议族过滤：文本请求不会命中图片模型
    const upstream = upstreamApiType(target, apiType) as TextApiType;
    const converting = upstream !== apiType;
    const deepSeekReplay = apiType === "openai_responses" && upstream === "openai_chat"
      ? deepSeekReplayFor(target, caller.apiKeyId) : undefined;
    const ctx = { model, request: body, deepSeekReplay };

    let upstreamBody: Record<string, unknown>;
    if (converting) {
      try {
        upstreamBody = buildUpstreamRequest(upstream, ir!, target.upstreamModel, target.defaultMaxTokens ?? DEFAULT_MAX_TOKENS, deepSeekReplay);
      } catch (err) {
        // 该上游协议无法表达此请求（如 Responses 不支持停止词），换下一个
        requestError = errMsg(err);
        errors.push(`${target.provider.name}: ${requestError}`);
        continue;
      }
    } else {
      // Gemini 的模型名在 URL 路径里，不能注入到 JSON body，否则上游会报 Unknown name "model"
      upstreamBody = upstream === "gemini_generate_content" ? body : { ...body, model: target.upstreamModel };
    }

    log.attempts++;
    log.providerId = target.provider.id;
    log.modelId = target.modelId;
    log.upstreamApiType = converting ? upstream : null;

    let res: Response;
    try {
      res = await callUpstream(req, upstream, target, JSON.stringify(upstreamBody), {
        model: target.upstreamModel,
        stream: converting ? ir!.stream : isStream,
        alt: converting ? (ir!.stream ? "sse" : null) : options.geminiAlt,
      });
    } catch (err) {
      errors.push(`${target.provider.name}: ${errMsg(err)}`);
      if (req.signal.aborted) break;
      continue;
    }

    // 可重试错误（429 / 5xx 等）：故障转移到下一个上游
    if (!res.ok && isRetryableStatus(res.status)) {
      const text = await res.text().catch(() => "");
      errors.push(`${target.provider.name}: HTTP ${res.status} ${text.slice(0, 300)}`);
      lastFailure = converting
        ? { status: res.status, text: convertErrorBody(apiType, res.status, text), headers: new Headers({ "content-type": "application/json" }) }
        : { status: res.status, text, headers: pickHeaders(res.headers) };
      continue;
    }

    const status = res.status;
    const headers = pickHeaders(res.headers);
    headers.set("x-gateway-provider", encodeURIComponent(target.provider.name));
    headers.set("x-gateway-attempts", String(log.attempts));
    const isSse = (res.headers.get("content-type") ?? "").includes("text/event-stream");
    // 已确定由这个上游服务本次请求，结算按它的价格
    chargedTarget = target;

    const imageArchiveCtx = () => {
      const hasRef = extractGatewayFacts({ apiType, body, priorityTier, period: "default", contextTokens: 0 }).hasReferenceImage;
      return { userId: caller.userId, model, operation: (hasRef ? "edits" : "generations") as "edits" | "generations" };
    };

    if (!converting) {
      if (isSse && res.body) {
        const saves: Promise<string | null>[] = [];
        let ctxCache: ReturnType<typeof imageArchiveCtx> | undefined;
        const { stream, done } = tapSseUsage(res.body, res.ok ? {
          onImage: (image) => {
            ctxCache ??= imageArchiveCtx();
            saves.push(saveInlineImage(image.data, ctxCache));
          },
        } : {});
        after(async () => {
          const finalUsage = await done;
          await Promise.allSettled([finish(status, finalUsage), ...saves]);
        });
        return new Response(stream, { status, headers });
      }
      const text = await res.text();
      const usage: Usage = {};
      let parsed: unknown;
      try {
        parsed = JSON.parse(text);
        mergeUsage(usage, parsed);
      } catch {
        // 非 JSON 响应
      }
      if (!res.ok) errors.push(`${target.provider.name}: HTTP ${status} ${text.slice(0, 300)}`);
      after(async () => {
        await Promise.allSettled([
          finish(status, usage),
          ...(res.ok ? [saveGeminiImages(parsed, imageArchiveCtx())] : []),
        ]);
      });
      return new Response(text, { status, headers });
    }

    // ---- 跨协议：响应从上游协议转换回请求协议 ----
    headers.set("x-gateway-upstream-api", upstream);

    if (!res.ok) {
      const text = await res.text().catch(() => "");
      errors.push(`${target.provider.name}: HTTP ${status} ${text.slice(0, 300)}`);
      headers.set("content-type", "application/json");
      after(() => finish(status));
      return new Response(convertErrorBody(apiType, status, text), { status, headers });
    }

    if (isSse && res.body) {
      const { stream, done } = convertStream(upstream, apiType, res.body, ctx);
      headers.set("content-type", "text/event-stream; charset=utf-8");
      headers.set("cache-control", "no-cache");
      after(async () => {
        const r = await done;
        if (r.error) errors.push(`${target.provider.name}: 流式转换中断：${r.error}`);
        await finish(status, r.usage);
      });
      return new Response(stream, { status, headers });
    }

    const text = await res.text();
    try {
      const parsed: unknown = JSON.parse(text);
      const usage: Usage = {};
      mergeUsage(usage, parsed);
      const converted = convertResponse(upstream, apiType, parsed, ctx);
      headers.set("content-type", "application/json");
      after(async () => {
        await Promise.allSettled([finish(status, usage), saveGeminiImages(parsed, imageArchiveCtx())]);
      });
      return new Response(JSON.stringify(converted), { status, headers });
    } catch (err) {
      errors.push(`${target.provider.name}: 响应转换失败：${errMsg(err)} ${text.slice(0, 300)}`);
      after(() => finish(502));
      return errorResponse(apiType, 502, `上游响应无法转换为请求协议：${errMsg(err)}`, Object.fromEntries(headers));
    }
  }

  // 所有上游都因请求无法转换被跳过：属于调用方问题
  if (log.attempts === 0 && requestError) {
    after(() => finish(400));
    return errorResponse(apiType, 400, requestError);
  }

  const status = lastFailure?.status ?? 502;
  after(() => finish(status));
  if (lastFailure) {
    lastFailure.headers.set("x-gateway-attempts", String(log.attempts));
    return new Response(lastFailure.text, { status, headers: lastFailure.headers });
  }
  return errorResponse(apiType, 502, `所有上游均失败：${errors.join(" | ")}`, {
    "x-gateway-attempts": String(log.attempts),
  });
}
