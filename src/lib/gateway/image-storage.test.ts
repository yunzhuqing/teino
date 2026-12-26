import assert from "node:assert/strict";
import { test } from "node:test";
import {
  ADMIN_IMAGE_OWNER_ID,
  MAX_FOLDER_UPLOAD_BYTES,
  deleteUserImage,
  listUserImages,
  materializeImageUrls,
  parseUserImageKey,
  renameUserImage,
  sanitizeImageName,
  saveGeminiImages,
  saveInlineImage,
  saveOpenAIImages,
  serveImageResult,
  serveUserImage,
  uploadUserImage,
  type ImageResultsBucket,
} from "./image-storage";

const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aZhQAAAAASUVORK5CYII=";
const GATEWAY = "https://gateway.test/v1/images/generations";
const USER_A = "11111111-1111-4111-8111-111111111111";
const USER_B = "22222222-2222-4222-8222-222222222222";

function fixtureBucket() {
  const objects = new Map<string, {
    bytes: Uint8Array;
    contentType: string;
    customMetadata?: Record<string, string>;
    uploaded: Date;
  }>();
  const bucket: ImageResultsBucket = {
    async put(key, bytes, { httpMetadata: { contentType }, customMetadata }) {
      objects.set(key, { bytes, contentType, customMetadata, uploaded: new Date() });
    },
    async get(key) {
      const value = objects.get(key);
      if (!value) return null;
      return {
        uploaded: value.uploaded,
        size: value.bytes.byteLength,
        httpMetadata: { contentType: value.contentType },
        customMetadata: value.customMetadata,
        body: new ReadableStream({ start(controller) {
          controller.enqueue(value.bytes);
          controller.close();
        } }),
      };
    },
    async delete(keys) {
      for (const key of keys) objects.delete(key);
    },
    async list(options) {
      const prefix = options?.prefix ?? "";
      const limit = options?.limit ?? 100;
      const matched = [...objects.entries()]
        .filter(([key]) => key.startsWith(prefix))
        .sort(([a], [b]) => a.localeCompare(b))
        .slice(0, limit)
        .map(([key, value]) => ({
          key,
          size: value.bytes.byteLength,
          uploaded: value.uploaded,
          httpMetadata: { contentType: value.contentType },
          customMetadata: value.customMetadata,
        }));
      return { objects: matched, truncated: false };
    },
  };
  return { objects, getBucket: () => bucket };
}

test("URL 模式上传内联图片，保留上游 URL、修订提示和用量", async () => {
  const { objects, getBucket } = fixtureBucket();
  const usage = { output_tokens: 5 };
  const upstreamUrl = "https://provider.test/output.png";
  const result = await materializeImageUrls({ created: 100, usage, data: [
    { b64_json: PNG, revised_prompt: "a cat" },
    { url: upstreamUrl },
    { url: `data:image/png;base64,${PNG}` },
  ] }, GATEWAY, getBucket);
  assert.ok(result);
  assert.deepEqual(result.usage, usage);
  assert.equal(result.created, 100);
  assert.deepEqual(result.data[1], { url: upstreamUrl });
  assert.equal(result.data[0].revised_prompt, "a cat");
  assert.equal("b64_json" in result.data[0], false);
  assert.equal(objects.size, 2);
  const url = new URL(String(result.data[0].url));
  assert.equal(url.origin, "https://gateway.test");
  assert.match(url.pathname, /^\/v1\/images\/files\//);
  const id = url.pathname.split("/").at(-1)!;
  const file = await serveImageResult(id, getBucket);
  assert.equal(file.status, 200);
  assert.equal(file.headers.get("content-type"), "image/png");
  assert.equal(file.headers.get("cache-control"), "private, no-store");
  assert.equal(Buffer.from(await file.arrayBuffer()).toString("base64"), PNG);

  const object = objects.get(`images/${id}`)!;
  object.uploaded = new Date(Date.now() - 24 * 60 * 60 * 1000);
  assert.equal((await serveImageResult(id, getBucket)).status, 404);
});

test("原生 URL 响应无需 R2，批量转换失败时清理部分上传", async () => {
  assert.equal(await materializeImageUrls({ data: [{ url: "https://provider.test/output.png" }] }, GATEWAY, () => {
    throw new Error("原生 URL 不应查询 R2");
  }), null);

  const { objects, getBucket } = fixtureBucket();
  await assert.rejects(materializeImageUrls({ data: [{ b64_json: PNG }, { b64_json: "bm90IGFuIGltYWdl" }] }, GATEWAY, getBucket), /格式无法识别/);
  assert.equal(objects.size, 0);
});

test("saveOpenAIImages 将内联和外部上游图片存入 images/，跳过已托管的同源链接", async () => {
  const { objects, getBucket } = fixtureBucket();
  const pngBytes = Buffer.from(PNG, "base64");
  let fetchedUrl = "";
  const fetchImpl: typeof fetch = async (input) => {
    fetchedUrl = String(input);
    return new Response(pngBytes, { status: 200, headers: { "content-type": "image/png" } });
  };

  // 先模拟 response_format=url 托管后的结果：同源 /v1/images/files/ 不重复写入，外部链接会被拉取存档
  const hosted = await materializeImageUrls({
    data: [
      { b64_json: PNG },
      { url: "https://provider.test/ext.png" },
    ],
  }, GATEWAY, getBucket);
  assert.ok(hosted);
  assert.equal(objects.size, 1);

  const extraSaved = await saveOpenAIImages(hosted, GATEWAY, { getBucket, fetchImpl });
  assert.equal(extraSaved.length, 1);
  assert.match(extraSaved[0], /^images\//);
  assert.equal(fetchedUrl, "https://provider.test/ext.png");
  assert.equal(objects.size, 2);

  // 普通 b64_json 响应同样全部存入 images/
  const b64Saved = await saveOpenAIImages({
    data: [{ b64_json: PNG }, { url: `data:image/png;base64,${PNG}` }],
  }, GATEWAY, { getBucket, fetchImpl });
  assert.equal(b64Saved.length, 2);
  assert.equal(objects.size, 4);

  // 无 R2 绑定时静默跳过，不报错
  assert.deepEqual(await saveOpenAIImages({ data: [{ b64_json: PNG }] }, GATEWAY, { getBucket: () => undefined }), []);
});

test("saveGeminiImages 与 saveInlineImage 只保存成品图到 images/，跳过思考草图和无绑定环境", async () => {
  const { objects, getBucket } = fixtureBucket();
  const saved = await saveGeminiImages({
    candidates: [{
      content: {
        parts: [
          { text: "完成" },
          { thought: true, inlineData: { mimeType: "image/png", data: PNG } },
          { inlineData: { mimeType: "image/png", data: PNG } },
          { inline_data: { mime_type: "image/png", data: PNG } },
        ],
      },
    }],
  }, { getBucket, userId: USER_A, model: "nano-banana-3", operation: "generations" });

  assert.equal(saved.length, 2);
  for (const key of saved) {
    assert.ok(parseUserImageKey(key, USER_A));
    assert.equal(objects.get(key)?.contentType, "image/png");
    assert.equal(objects.get(key)?.customMetadata?.model, "nano-banana-3");
  }

  const singleKey = await saveInlineImage(PNG, { getBucket, userId: USER_B, model: "gemini-image", operation: "edits" });
  assert.ok(singleKey && parseUserImageKey(singleKey, USER_B));
  assert.equal(objects.size, 3);

  assert.deepEqual(await saveGeminiImages({ candidates: [] }, { getBucket }), []);
  assert.equal(await saveInlineImage(PNG, { getBucket: () => undefined }), null);
});

test("用户图片文件夹按 userId 严格隔离：列出、读取、下载与删除权限校验", async () => {
  const { objects, getBucket } = fixtureBucket();
  const [keyA] = await saveOpenAIImages(
    { data: [{ b64_json: PNG }] },
    GATEWAY,
    { getBucket, userId: USER_A, model: "gpt-image-2.6-sunburst", operation: "edits" },
  );
  const [keyB] = await saveOpenAIImages(
    { data: [{ b64_json: PNG }] },
    GATEWAY,
    { getBucket, userId: USER_B, model: "nano-banana", operation: "generations" },
  );

  // 普通用户 A 只能看到自己的图片
  const listA = await listUserImages({ userId: USER_A, getBucket });
  assert.equal(listA.storageAvailable, true);
  assert.equal(listA.items.length, 1);
  assert.equal(listA.items[0].key, keyA);
  assert.equal(listA.items[0].model, "gpt-image-2.6-sunburst");
  assert.equal(listA.items[0].operation, "edits");

  // 管理员不传 userId 可看到全部用户图片
  const listAll = await listUserImages({ getBucket });
  assert.equal(listAll.items.length, 2);

  // 用户 A 不能读取或删除用户 B 的图片
  assert.equal((await serveUserImage(keyB, USER_A, { getBucket })).status, 404);
  assert.equal(await deleteUserImage(keyB, USER_A, getBucket), false);
  assert.equal(objects.has(keyB), true);

  // 用户 A 可以读取、下载并删除自己的图片
  const dl = await serveUserImage(keyA, USER_A, { download: true, getBucket });
  assert.equal(dl.status, 200);
  assert.equal(dl.headers.get("content-type"), "image/png");
  assert.match(dl.headers.get("content-disposition") ?? "", /^attachment; filename="teino-.*\.png"; filename\*=UTF-8''teino-.*\.png$/);
  assert.equal(await deleteUserImage(keyA, USER_A, getBucket), true);
  assert.equal(objects.has(keyA), false);

  // 管理员可以删除任意用户的图片
  assert.equal(await deleteUserImage(keyB, undefined, getBucket), true);
  assert.equal(objects.size, 0);
});

test("renameUserImage 支持原地重命名、保留元数据与创建时间、同步下载文件名并校验权限", async () => {
  const { objects, getBucket } = fixtureBucket();
  assert.equal(sanitizeImageName("  海边/日落\n海报.png  "), "海边 日落 海报.png");
  assert.equal(sanitizeImageName("   ///   "), "");

  const [keyA] = await saveOpenAIImages(
    { data: [{ b64_json: PNG }] },
    GATEWAY,
    { getBucket, userId: USER_A, model: "gpt-image-2.6-sunburst", operation: "generations" },
  );
  const originalCreatedAt = objects.get(keyA)?.customMetadata?.createdAt;

  // 空名称拒绝，跨用户拒绝
  assert.deepEqual(await renameUserImage(keyA, "   ", USER_A, getBucket), { ok: false, status: 400, error: "图片名称不能为空" });
  assert.deepEqual(await renameUserImage(keyA, "他人修改", USER_B, getBucket), { ok: false, status: 404, error: "图片不存在或无权修改" });

  // 本人重命名成功，保留 model / operation / createdAt，列表与下载文件名同步生效
  const renamed = await renameUserImage(keyA, "  雪山银河.png ", USER_A, getBucket);
  assert.deepEqual(renamed, { ok: true, name: "雪山银河.png" });
  const listA = await listUserImages({ userId: USER_A, getBucket });
  assert.equal(listA.items[0].name, "雪山银河.png");
  assert.equal(listA.items[0].model, "gpt-image-2.6-sunburst");
  assert.equal(listA.items[0].operation, "generations");
  assert.equal(listA.items[0].createdAt, originalCreatedAt);

  const dl = await serveUserImage(keyA, USER_A, { download: true, getBucket });
  assert.equal(dl.status, 200);
  // 已有 .png 后缀时不重复拼接 .png.png
  assert.ok((dl.headers.get("content-disposition") ?? "").includes(`filename*=UTF-8''${encodeURIComponent("雪山银河.png")}`));
  assert.equal(Buffer.from(await dl.arrayBuffer()).toString("base64"), PNG);

  // 管理员可重命名任意用户的图片
  const adminRenamed = await renameUserImage(keyA, "官方封面", undefined, getBucket);
  assert.deepEqual(adminRenamed, { ok: true, name: "官方封面" });
});

test("uploadUserImage 保存用户上传图片并标记 source=user，AI 与历史图片默认为 source=ai", async () => {
  const { objects, getBucket } = fixtureBucket();
  const pngBytes = Buffer.from(PNG, "base64");
  const jpegBytes = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01]);
  const webpBytes = Buffer.from("RIFF\x24\x00\x00\x00WEBP", "binary");
  const gifBytes = Buffer.from("GIF89a\x01\x00\x01\x00", "binary");

  // 上传 PNG、JPG、WebP（不依赖客户端伪造的 MIME 类型，按真实文件头识别）
  const pngRes = await uploadUserImage(new File([pngBytes], "我的/参考图.png", { type: "application/octet-stream" }), USER_A, getBucket);
  assert.equal(pngRes.ok, true);
  if (!pngRes.ok) return;
  assert.equal(pngRes.item.source, "user");
  assert.equal(pngRes.item.name, "我的 参考图.png");
  assert.equal(pngRes.item.contentType, "image/png");
  assert.equal(pngRes.item.model, null);
  assert.equal(pngRes.item.operation, null);
  assert.ok(parseUserImageKey(pngRes.item.key, USER_A));

  const jpgRes = await uploadUserImage(new File([jpegBytes], "photo.jpg", { type: "image/jpeg" }), USER_A, getBucket);
  assert.equal(jpgRes.ok, true);
  if (jpgRes.ok) assert.equal(jpgRes.item.contentType, "image/jpeg");

  const webpRes = await uploadUserImage(new File([webpBytes], "sticker.webp", { type: "image/webp" }), ADMIN_IMAGE_OWNER_ID, getBucket);
  assert.equal(webpRes.ok, true);
  if (webpRes.ok) {
    assert.equal(webpRes.item.userId, ADMIN_IMAGE_OWNER_ID);
    assert.equal(webpRes.item.source, "user");
    assert.equal(webpRes.item.contentType, "image/webp");
  }

  // 重命名用户上传图片后仍保留 source=user
  const renamed = await renameUserImage(pngRes.item.key, "产品主图", USER_A, getBucket);
  assert.deepEqual(renamed, { ok: true, name: "产品主图" });

  // AI 生成保存的图片标记为 source=ai
  const [aiKey] = await saveOpenAIImages(
    { data: [{ b64_json: PNG }] },
    GATEWAY,
    { getBucket, userId: USER_A, model: "gpt-image-2.6-sunburst", operation: "generations" },
  );
  assert.equal(objects.get(aiKey)?.customMetadata?.source, "ai");

  // 历史对象缺少 customMetadata.source 时默认视为 source=ai
  const legacyKey = `images/users/${USER_A}/0000000000001-33333333-3333-4333-8333-333333333333`;
  objects.set(legacyKey, {
    bytes: pngBytes,
    contentType: "image/png",
    customMetadata: { userId: USER_A, model: "legacy-model" },
    uploaded: new Date("2026-01-01T00:00:00.000Z"),
  });

  const listA = await listUserImages({ userId: USER_A, getBucket });
  const byKey = new Map(listA.items.map((item) => [item.key, item]));
  assert.equal(byKey.get(pngRes.item.key)?.source, "user");
  assert.equal(byKey.get(pngRes.item.key)?.name, "产品主图");
  assert.equal(byKey.get(aiKey)?.source, "ai");
  assert.equal(byKey.get(legacyKey)?.source, "ai");

  // 校验失败分支：无效用户、空文件、超大文件、非支持格式（文本/GIF）、缺少 R2 绑定
  assert.deepEqual(await uploadUserImage(new File([pngBytes], "a.png"), "not-a-uuid", getBucket), {
    ok: false,
    status: 400,
    error: "无效的用户标识",
  });
  assert.deepEqual(await uploadUserImage(new File([], "empty.png"), USER_A, getBucket), {
    ok: false,
    status: 400,
    error: "图片文件不能为空",
  });
  const oversizedBlob = {
    size: MAX_FOLDER_UPLOAD_BYTES + 1,
    name: "huge.png",
    arrayBuffer: async () => new ArrayBuffer(0),
  } as unknown as File;
  assert.deepEqual(await uploadUserImage(oversizedBlob, USER_A, getBucket), {
    ok: false,
    status: 400,
    error: "单张图片不能超过 20 MB",
  });
  assert.deepEqual(await uploadUserImage(new File([Buffer.from("hello")], "fake.png", { type: "image/png" }), USER_A, getBucket), {
    ok: false,
    status: 400,
    error: "仅支持上传 PNG、JPG 或 WebP 图片",
  });
  assert.deepEqual(await uploadUserImage(new File([gifBytes], "anim.gif", { type: "image/gif" }), USER_A, getBucket), {
    ok: false,
    status: 400,
    error: "仅支持上传 PNG、JPG 或 WebP 图片",
  });
  assert.deepEqual(await uploadUserImage(new File([pngBytes], "a.png"), USER_A, () => undefined), {
    ok: false,
    status: 503,
    error: "未检测到 R2 图片存储绑定",
  });
});
