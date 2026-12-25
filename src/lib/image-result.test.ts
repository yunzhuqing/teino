import assert from "node:assert/strict";
import { test } from "node:test";
import { resultFile, resultSource } from "./image-result";

test("继续编辑保留内联图片的字节与格式，包括未声明类型的 JPEG 和 WebP", async () => {
  for (const [type, header] of [["png", "iVBORw0KGgo="], ["jpeg", "/9j/4AAQ"], ["webp", "UklGRiIAAABXRUJQ"]]) {
    const src = resultSource({ b64_json: header });
    assert.equal(src, `data:image/${type};base64,${header}`);
    assert.equal(resultSource({ b64_json: src }), src);
    const file = await resultFile(src, 1);
    assert.equal(file.name, `image-2.${type}`);
    assert.equal(file.type, `image/${type}`);
    assert.deepEqual(Buffer.from(await file.arrayBuffer()), Buffer.from(header, "base64"));
  }
});

test("继续编辑读取临时 URL，不发送凭据，并拒绝过期链接和非图片响应", async (t) => {
  const src = resultSource({ url: "https://example.test/image" });
  assert.ok(src);
  const replies = [new Response(new Blob(["image"], { type: "image/jpeg" })), new Response(null, { status: 404 }), new Response("login")];
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    assert.equal(url, src);
    assert.equal(init.credentials, "omit");
    return replies.shift();
  });
  const file = await resultFile(src, 0);
  assert.equal(file.type, "image/jpeg");
  assert.equal(await file.text(), "image");
  await assert.rejects(resultFile(src, 0), /unavailable/);
  await assert.rejects(resultFile(src, 0), /Unsupported/);
});
