import { parseGeminiModelAction } from "./gemini-action";
import { handleGatewayRequest } from "./handler";
import { errorResponse } from "./http";

export { parseGeminiModelAction, type GeminiAction } from "./gemini-action";

/** 处理 /v1beta/models/{model}:generateContent 与 :streamGenerateContent（同样兼容 /v1/models/...） */
export async function handleGeminiRoute(req: Request, slug: readonly string[]): Promise<Response> {
  const parsed = parseGeminiModelAction(slug);
  if (!parsed) {
    return errorResponse("gemini_generate_content", 404, "仅支持 :generateContent 与 :streamGenerateContent 方法");
  }
  const url = new URL(req.url);
  const alt = url.searchParams.get("alt");
  return handleGatewayRequest(req, "gemini_generate_content", {
    model: parsed.model,
    stream: parsed.action === "streamGenerateContent",
    // 同协议透传时保留客户端是否传 alt（例如 ?alt=sse）；未传 alt 时传 null 让上游按客户端期望返回 JSON 数组流
    geminiAlt: parsed.action === "streamGenerateContent" ? alt : null,
  });
}
