import { handleGatewayRequest } from "@/lib/gateway/handler";
import { handleImageRequest } from "@/lib/gateway/images";
import { resolvePlaygroundKey } from "@/lib/playground";

export const maxDuration = 300;

/**
 * 内置图片页的唯一代理入口（仅限普通用户工作台使用）。
 *
 * 页面用会话鉴权，浏览器不接触完整 API Key：服务端按会话挑一把该用户
 * 的 Key 代调网关，路由、日志与计费仍走同一条链路。
 * - OpenAI Images 模型：JSON 体是生成，带 image 的 multipart 是编辑，由网关自动判定。
 * - Gemini generateContent 模型：传入 protocol=gemini&model=...，原样走 Gemini 网关。
 */
export async function POST(req: Request) {
  const url = new URL(req.url);
  const resolved = await resolvePlaygroundKey(url.searchParams.get("keyId"));
  if (!resolved.ok) return Response.json({ error: { message: resolved.error } }, { status: resolved.status });

  if (url.searchParams.get("protocol") === "gemini") {
    const model = url.searchParams.get("model")?.trim() ?? "";
    if (!model) return Response.json({ error: { message: "缺少 model 参数" } }, { status: 400 });
    return handleGatewayRequest(req, "gemini_generate_content", {
      model,
      stream: false,
      apiKey: resolved.key,
    });
  }

  return handleImageRequest(req, "auto", { apiKey: resolved.key });
}
