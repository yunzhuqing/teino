import assert from "node:assert/strict";
import { test } from "node:test";
import {
  materializeImageUrls,
  saveGeminiImages,
  saveInlineImage,
  saveOpenAIImages,
  serveImageResult,
  type ImageResultsBucket,
} from "./image-storage";

const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aZhQAAAAASUVORK5CYII=";
const GATEWAY = "https://gateway.test/v1/images/generations";

function fixtureBucket() {
  const objects = new Map<string, { bytes: Uint8Array; contentType: string; uploaded: Date }>();
  const bucket: ImageResultsBucket = {
    async put(key, bytes, { httpMetadata: { contentType } }) {
      objects.set(key, { bytes, contentType, uploaded: new Date() });
    },
    async get(key) {
      const value = objects.get(key);
      if (!value) return null;
      return {
        uploaded: value.uploaded,
        httpMetadata: { contentType: value.contentType },
        body: new ReadableStream({ start(controller) {
          controller.enqueue(value.bytes);
          controller.close();
        } }),
      };
    },
    async delete(keys) {
      for (const key of keys) objects.delete(key);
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
  }, getBucket);

  assert.equal(saved.length, 2);
  for (const key of saved) {
    assert.match(key, /^images\//);
    assert.equal(objects.get(key)?.contentType, "image/png");
  }

  const singleKey = await saveInlineImage(PNG, getBucket);
  assert.ok(singleKey && singleKey.startsWith("images/"));
  assert.equal(objects.size, 3);

  assert.deepEqual(await saveGeminiImages({ candidates: [] }, getBucket), []);
  assert.equal(await saveInlineImage(PNG, () => undefined), null);
});
