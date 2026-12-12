import "server-only";
import { decrypt } from "../crypto";
import type { ApiType } from "../db/schema";
import type { CandidateWithSecret } from "./repository";
import { buildUpstreamHeaders, buildUpstreamUrl, errorBody, type UpstreamUrlOptions } from "./upstream";

const UPSTREAM_TIMEOUT_MS = Math.max(1000, Number(process.env.GATEWAY_UPSTREAM_TIMEOUT_MS) || 60_000);
const RESPONSE_HEADERS = ["content-type", "cache-control", "x-request-id", "request-id", "openai-processing-ms"];

export function extractKey(req: Request): string | null {
  const auth = req.headers.get("authorization");
  if (auth?.toLowerCase().startsWith("bearer ")) return auth.slice(7).trim() || null;
  const headerKey = req.headers.get("x-api-key")?.trim() || req.headers.get("x-goog-api-key")?.trim();
  if (headerKey) return headerKey;
  try {
    return new URL(req.url).searchParams.get("key")?.trim() || null;
  } catch {
    return null;
  }
}

export function errorResponse(apiType: ApiType, status: number, message: string, extra?: Record<string, string>) {
  return new Response(errorBody(apiType, status, message), {
    status,
    headers: { "content-type": "application/json", ...extra },
  });
}

export function pickHeaders(src: Headers): Headers {
  const h = new Headers();
  for (const name of RESPONSE_HEADERS) {
    const v = src.get(name);
    if (v) h.set(name, v);
  }
  return h;
}

export async function parseJsonObject(req: Request): Promise<Record<string, unknown> | null> {
  try {
    const parsed: unknown = await req.json();
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/**
 * 调用单个上游；超时只作用于“等待响应头”阶段，不影响后续流式输出。
 * upstreamApiType 决定 URL 与鉴权头，body 为已按该协议构建好的请求体。
 */
export async function callUpstream(
  req: Request,
  upstreamApiType: ApiType,
  target: CandidateWithSecret,
  body: BodyInit,
  options: UpstreamUrlOptions & { contentType?: string | null } = {},
): Promise<Response> {
  const apiKey = decrypt(target.provider.apiKeyEncrypted);
  const timeout = new AbortController();
  const timer = setTimeout(() => timeout.abort(new Error("等待上游响应超时")), UPSTREAM_TIMEOUT_MS);
  try {
    // FormData 的 content-type 必须由 fetch 生成（含 boundary）；其余请求默认 JSON
    const contentType = options.contentType === undefined ? "application/json" : options.contentType;
    const url = buildUpstreamUrl(target.provider.baseUrl, upstreamApiType, {
      operation: options.operation,
      model: options.model ?? target.upstreamModel,
      stream: options.stream,
      alt: options.alt,
    });
    return await fetch(url, {
      method: "POST",
      headers: buildUpstreamHeaders(upstreamApiType, apiKey, req.headers, target.provider.extraHeaders, contentType),
      body,
      signal: AbortSignal.any([req.signal, timeout.signal]),
    });
  } finally {
    clearTimeout(timer);
  }
}
