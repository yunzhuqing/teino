import assert from "node:assert/strict";
import { test } from "node:test";
import { extractImageFacts } from "../billing/facts";
import { resultFile, resultSource } from "../image-result";
import { buildNativeImageRequest } from "./native-images";
import { buildOpenRouterEdit, isOpenRouterEdit } from "./openrouter-images";
import { buildUpstreamUrl, resolveImageOperation } from "./upstream";

const base = "https://openrouter.ai/api/v1/";
const model = "openai/gpt-image-2.6-sunburst";
const png = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aZhQAAAAASUVORK5CYII=";

test("继续编辑：OpenRouter 收到带原图和新提示词的 JSON 生成请求，仍按编辑计费", async () => {
  const form = new FormData();
  form.set("model", "alias");
  form.set("prompt", "改成雪景");
  form.set("image", await resultFile(resultSource({ b64_json: png })!, 0));
  form.set("n", "1");
  form.set("size", "1536x1024");
  form.set("quality", "high");
  form.set("response_format", "url");
  const operation = resolveImageOperation(true, form);
  assert.equal(operation, "edits");
  assert.equal(isOpenRouterEdit(base, operation), true);
  const edit = await buildOpenRouterEdit(form);
  const body = buildNativeImageRequest(edit.body, null, model, true);
  assert.equal(buildUpstreamUrl(base, "openai_images", edit.operation), `${base}images/generations`);
  assert.equal(typeof body, "string");
  assert.deepEqual(JSON.parse(String(body)), {
    model, prompt: "改成雪景", n: 1, size: "1536x1024", quality: "high",
    input_references: [{ type: "image_url", image_url: { url: `data:image/png;base64,${png}` } }],
  });
  const facts = extractImageFacts({ operation, form, body: null, priorityTier: null, period: "default", outputImages: 1 });
  assert.equal(facts.operation, "image_edit");
  assert.equal(facts.inputImages, 1);
  assert.equal(form.get("model"), "alias");
  assert.equal(form.get("response_format"), "url");
  assert.ok(buildNativeImageRequest(null, form, "other", true) instanceof FormData);
});

test("仅官方 OpenRouter 的编辑请求需要转换，其他地址和普通生成保持原样", () => {
  assert.equal(isOpenRouterEdit(base, "generations"), false);
  assert.equal(isOpenRouterEdit("https://api.openai.com/v1", "edits"), false);
  assert.equal(isOpenRouterEdit("https://openrouter.ai.example.org/api/v1", "edits"), false);
  assert.equal(isOpenRouterEdit("https://openrouter.ai:443/api/v1", "edits"), true);
});

test("OpenRouter 多图保持顺序和 MIME 类型，不静默忽略蒙版或缺失的参考图", async () => {
  const form = new FormData();
  await assert.rejects(buildOpenRouterEdit(form), /原图/);
  form.append("image[]", new Blob(["a"], { type: "image/jpeg" }), "a.jpg");
  form.append("image", new Blob(["b"], { type: "image/webp" }), "b.webp");
  const { body } = await buildOpenRouterEdit(form);
  assert.deepEqual(body.input_references.map((r) => r.image_url.url), ["data:image/jpeg;base64,YQ==", "data:image/webp;base64,Yg=="]);
  form.set("mask", new Blob(["mask"], { type: "image/png" }));
  await assert.rejects(buildOpenRouterEdit(form), /蒙版/);
});
