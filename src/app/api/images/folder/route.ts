import { cookies } from "next/headers";
import { requireUser, UnauthorizedError } from "@/lib/auth";
import { deleteUserImage, listUserImages, serveUserImage } from "@/lib/gateway/image-storage";
import { SESSION_COOKIE, verifySessionToken } from "@/lib/session";

async function resolveFolderScope(): Promise<{ role: "admin" } | { role: "user"; userId: string } | null> {
  const session = await verifySessionToken((await cookies()).get(SESSION_COOKIE)?.value);
  if (!session) return null;
  if (session.role === "admin") return { role: "admin" };
  try {
    const user = await requireUser();
    return { role: "user", userId: user.id };
  } catch (err) {
    if (err instanceof UnauthorizedError) return null;
    throw err;
  }
}

export async function GET(req: Request) {
  const scope = await resolveFolderScope();
  if (!scope) return Response.json({ error: { message: "未登录或会话已过期" } }, { status: 401 });

  const url = new URL(req.url);
  const key = url.searchParams.get("key")?.trim();
  if (key) {
    const scopedUserId = scope.role === "user" ? scope.userId : undefined;
    const download = url.searchParams.get("download") === "1";
    return serveUserImage(key, scopedUserId, { download });
  }

  const cursor = url.searchParams.get("cursor")?.trim() || undefined;
  const requestedUserId = scope.role === "admin" ? url.searchParams.get("userId")?.trim() || undefined : scope.userId;
  const limit = Number(url.searchParams.get("limit") || "24");
  const result = await listUserImages({
    userId: requestedUserId,
    cursor,
    limit: Number.isFinite(limit) ? limit : 24,
  });
  return Response.json(result, { headers: { "cache-control": "private, no-store" } });
}

export async function DELETE(req: Request) {
  const scope = await resolveFolderScope();
  if (!scope) return Response.json({ error: { message: "未登录或会话已过期" } }, { status: 401 });

  const url = new URL(req.url);
  const key = url.searchParams.get("key")?.trim();
  if (!key) return Response.json({ error: { message: "缺少 key 参数" } }, { status: 400 });

  const scopedUserId = scope.role === "user" ? scope.userId : undefined;
  const deleted = await deleteUserImage(key, scopedUserId);
  if (!deleted) return Response.json({ error: { message: "图片不存在或无权删除" } }, { status: 404 });
  return Response.json({ ok: true });
}
