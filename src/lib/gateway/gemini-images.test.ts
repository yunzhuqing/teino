import assert from "node:assert/strict";
import { test } from "node:test";
import { buildGeminiImageRequest, buildOpenAIImageResponse } from "./gemini-images";
import { mergeUsage, type Usage } from "./upstream";

test("Images 生成转换为 Gemini 文本提示与图片配置", async () => {
  const request = await buildGeminiImageRequest("generations", {
    model: "gemini-nano-banana-3",
    prompt: "画一只猫",
    size: "1536x1024",
    n: 1,
    response_format: "url",
    output_format: "png",
  }, null);
  assert.deepEqual(JSON.parse(request.json), {
    contents: [{ role: "user", parts: [{ text: "画一只猫" }] }],
    generationConfig: {
      responseModalities: ["TEXT", "IMAGE"],
      imageConfig: { aspectRatio: "3:2", imageSize: "1K" },
      responseFormat: { image: { mimeType: "IMAGE_PNG" } },
    },
  });
});

test("Images 编辑保持 multipart 中 image 和 image[] 的上传顺序", async () => {
  const form = new FormData();
  form.set("prompt", "合并两张图片");
  form.append("image[]", new Blob(["first"], { type: "image/png" }), "first.png");
  form.append("image", new Blob(["second"], { type: "image/jpeg" }), "second.jpg");
  const request = await buildGeminiImageRequest("edits", null, form);
  assert.equal(request.inputImages, 2);
  assert.deepEqual(JSON.parse(request.json).contents[0].parts, [
    { text: "合并两张图片" },
    { inlineData: { mimeType: "image/png", data: "Zmlyc3Q=" } },
    { inlineData: { mimeType: "image/jpeg", data: "c2Vjb25k" } },
  ]);
});

test("Gemini 编辑可接收 JSON 内嵌图片，缺图与未知返回格式有明确错误", async () => {
  const body = { prompt: "替换背景", resolution: "2k", aspect_ratio: "16:9" };
  const request = await buildGeminiImageRequest("edits", {
    ...body,
    images: [{ image_url: "data:image/png;base64,Zmlyc3Q=" }],
  }, null);
  assert.equal(request.inputImages, 1);
  assert.deepEqual(request.imageConfig, { aspectRatio: "16:9", imageSize: "2K" });
  await assert.rejects(buildGeminiImageRequest("edits", body, null), /需要提供 image/);
  await assert.rejects(buildGeminiImageRequest("generations", { ...body, response_format: "unsupported" }, null), /url 或 b64_json/);
});

test("Gemini 完成图转为 b64_json，只计成品并保留 token 用量", () => {
  const result = {
    candidates: [{ content: { parts: [
      { text: "图片已生成" },
      { thought: true, inlineData: { mimeType: "image/png", data: "thought_image" } },
      { inline_data: { mime_type: "image/png", data: "final_image" } },
    ] } }],
    usageMetadata: { promptTokenCount: 14, cachedContentTokenCount: 4, candidatesTokenCount: 20 },
  };
  const usage: Usage = {};
  mergeUsage(usage, result);
  const converted = buildOpenAIImageResponse(result, usage);
  assert.equal(usage.imageCount, 1);
  assert.deepEqual(converted.data, [{ b64_json: "final_image" }]);
  assert.deepEqual(converted.usage, { input_tokens: 14, output_tokens: 20, total_tokens: 34 });
  assert.equal(converted.output_format, "png");
  assert.deepEqual(buildOpenAIImageResponse({ candidates: [] }, {}).data, []);
});
