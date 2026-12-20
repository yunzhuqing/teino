import assert from "node:assert/strict";
import { test } from "node:test";
import { materializeImageUrls, serveImageResult, type ImageResultsBucket } from "./image-storage";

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
