import { handleImageRequest } from "@/lib/gateway/images";
import { resolvePlaygroundKey } from "@/lib/playground";

export const maxDuration = 300;

/**
 * 内置图片页的唯一代理入口。
 *
 * 页面用会话鉴权，浏览器不接触完整 API Key：服务端按会话挑一把该用户（管理员可为任意用户）
 * 的 Key 代调网关，路由、日志与计费仍走同一条链路。
 * 生成与编辑合并在一个端点里：JSON 体是生成，带 image 的 multipart 是编辑，由网关自动判定。
 */
export async function POST(req: Request) {
  const resolved = await resolvePlaygroundKey(new URL(req.url).searchParams.get("keyId"));
  if (!resolved.ok) return Response.json({ error: { message: resolved.error } }, { status: resolved.status });
  return handleImageRequest(req, "auto", { apiKey: resolved.key });
}
