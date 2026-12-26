import { cookies } from "next/headers";
import { requireUser, UnauthorizedError } from "@/lib/auth";
import {
  ADMIN_IMAGE_OWNER_ID,
  deleteUserImage,
  listUserImages,
  renameUserImage,
  serveUserImage,
  uploadUserImage,
  type SavedImageItem,
} from "@/lib/gateway/image-storage";
import { MAX_UPLOAD_IMAGES } from "@/lib/image-upload";
import { SESSION_COOKIE, verifySessionToken } from "@/lib/session";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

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

export async function POST(req: Request) {
  const scope = await resolveFolderScope();
  if (!scope) return Response.json({ error: { message: "未登录或会话已过期" } }, { status: 401 });

  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return Response.json({ error: { message: "请使用 multipart/form-data 上传图片" } }, { status: 400 });
  }

  const files: File[] = [];
  for (const field of ["files", "file", "image[]", "image"]) {
    for (const value of form.getAll(field)) {
      if (value instanceof File && value.size > 0) files.push(value);
    }
  }
  if (files.length === 0) {
    return Response.json({ error: { message: "请选择要上传的 PNG、JPG 或 WebP 图片" } }, { status: 400 });
  }
  if (files.length > MAX_UPLOAD_IMAGES) {
    return Response.json({ error: { message: `单次最多上传 ${MAX_UPLOAD_IMAGES} 张图片` } }, { status: 400 });
  }

  const rawTargetUser = form.get("userId");
  const targetUserId = scope.role === "user"
    ? scope.userId
    : typeof rawTargetUser === "string" && UUID_RE.test(rawTargetUser.trim())
      ? rawTargetUser.trim()
      : ADMIN_IMAGE_OWNER_ID;

  const items: SavedImageItem[] = [];
  const errors: string[] = [];
  let lastErrorStatus = 400;
  for (const file of files) {
    const result = await uploadUserImage(file, targetUserId);
    if (result.ok) {
      items.push(result.item);
    } else {
      lastErrorStatus = result.status;
      errors.push(`${file.name || "图片"}：${result.error}`);
    }
  }

  if (items.length === 0) {
    return Response.json({ error: { message: errors[0] ?? "上传图片失败" } }, { status: lastErrorStatus });
  }
  return Response.json({ ok: true, items, errors });
}

export async function PATCH(req: Request) {
  const scope = await resolveFolderScope();
  if (!scope) return Response.json({ error: { message: "未登录或会话已过期" } }, { status: 401 });

  let body: { key?: unknown; name?: unknown } | null = null;
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: { message: "请求体必须为 JSON" } }, { status: 400 });
  }
  const key = typeof body?.key === "string" ? body.key.trim() : "";
  const name = typeof body?.name === "string" ? body.name : "";
  if (!key) return Response.json({ error: { message: "缺少 key 参数" } }, { status: 400 });

  const scopedUserId = scope.role === "user" ? scope.userId : undefined;
  const result = await renameUserImage(key, name, scopedUserId);
  if (!result.ok) return Response.json({ error: { message: result.error } }, { status: result.status });
  return Response.json({ ok: true, key, name: result.name });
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
