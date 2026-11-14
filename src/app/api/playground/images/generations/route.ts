import { handleImageRequest } from "@/lib/gateway/images";
import { resolvePlaygroundKey } from "@/lib/playground";

export const maxDuration = 300;

/** 内置图片页的代理入口：用会话选出的 Key 调用网关，不向浏览器暴露完整密钥 */
export async function POST(req: Request) {
  const resolved = await resolvePlaygroundKey(new URL(req.url).searchParams.get("keyId"));
  if (!resolved.ok) return Response.json({ error: { message: resolved.error } }, { status: resolved.status });
  return handleImageRequest(req, "generations", { apiKey: resolved.key });
}
