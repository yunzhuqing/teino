import assert from "node:assert/strict";
import { test } from "node:test";
import { extractImageFacts } from "./billing/facts";
import { buildGeminiImageRequest } from "./gateway/gemini-images";
import { buildNativeImageRequest } from "./gateway/native-images";
import { buildOpenRouterEdit } from "./gateway/openrouter-images";
import { resolveImageOperation } from "./gateway/upstream";
import {
  buildFolderEditHref,
  buildImageEditFormData,
  parseFolderImageRefs,
  selectUploadFiles,
  toggleImageSelection,
} from "./image-upload";

function makeFile(name: string, type: string, content = "img") {
  return new File([content], name, { type });
}

test("selectUploadFiles 校验格式并限制最大上传张数", () => {
  const png = makeFile("a.png", "image/png");
  const jpg = makeFile("b.jpg", "image/jpeg");
  const webp = makeFile("c.webp", "image/webp");
  const gif = makeFile("d.gif", "image/gif");

  assert.deepEqual(selectUploadFiles([png, jpg, webp], 0), {
    accepted: [png, jpg, webp],
    error: "",
  });

  const allInvalid = selectUploadFiles([gif], 0);
  assert.equal(allInvalid.accepted.length, 0);
  assert.match(allInvalid.error, /PNG、JPG 或 WebP/);

  const mixed = selectUploadFiles([png, gif, jpg], 0);
  assert.deepEqual(mixed.accepted, [png, jpg]);
  assert.match(mixed.error, /已忽略/);

  const capped = selectUploadFiles([png, jpg, webp], 2, 3);
  assert.deepEqual(capped.accepted, [png]);
  assert.match(capped.error, /最多同时上传 3 张/);

  const cappedAndInvalid = selectUploadFiles([gif, png, jpg], 2, 3);
  assert.deepEqual(cappedAndInvalid.accepted, [png]);
  assert.match(cappedAndInvalid.error, /多余及不支持格式/);
});

test("buildImageEditFormData 单图使用 image 字段，兼容传统上游", () => {
  const one = makeFile("only.png", "image/png", "one");
  const mask = makeFile("mask.png", "image/png", "mask");
  const form = buildImageEditFormData({
    model: "gpt-image-1",
    prompt: "换背景",
    count: 2,
    size: "auto",
    quality: "high",
    format: "url",
    files: [one],
    mask,
  });

  assert.equal(resolveImageOperation(true, form), "edits");
  assert.equal(form.getAll("image").length, 1);
  assert.equal(form.getAll("image[]").length, 0);
  assert.equal(form.get("size"), null);
  assert.equal(form.get("quality"), "high");
  assert.equal(form.get("response_format"), "url");
  assert.equal((form.get("mask") as File).name, "mask.png");
});

test("buildImageEditFormData 多图按顺序使用 image[]，并贯通所有上游转换与计费", async () => {
  const first = makeFile("cat.png", "image/png", "cat");
  const second = makeFile("beach.jpg", "image/jpeg", "beach");
  const third = makeFile("hat.webp", "image/webp", "hat");

  const form = buildImageEditFormData({
    model: "nano-banana",
    prompt: "把图1的猫戴上图3的帽子放到图2的海边",
    count: 1,
    size: "1536x1024",
    files: [first, second, third],
  });

  assert.equal(resolveImageOperation(true, form), "edits");
  assert.equal(form.getAll("image").length, 0);
  assert.deepEqual(
    form.getAll("image[]").map((item) => (item as File).name),
    ["cat.png", "beach.jpg", "hat.webp"],
  );

  // 原生 OpenAI Images 透传保留顺序
  const native = buildNativeImageRequest(null, form, "gpt-image-1", false);
  assert.ok(native instanceof FormData);
  assert.deepEqual(
    native.getAll("image[]").map((item) => (item as File).name),
    ["cat.png", "beach.jpg", "hat.webp"],
  );

  // Gemini 转换保留全部图片与顺序
  const gemini = await buildGeminiImageRequest("edits", null, form);
  assert.equal(gemini.inputImages, 3);
  assert.deepEqual(
    JSON.parse(gemini.json).contents[0].parts.slice(1).map((p: { inlineData: { mimeType: string } }) => p.inlineData.mimeType),
    ["image/png", "image/jpeg", "image/webp"],
  );

  // OpenRouter 转换保留全部图片与顺序
  const openRouter = await buildOpenRouterEdit(form);
  assert.equal(openRouter.body.input_references.length, 3);
  assert.deepEqual(
    openRouter.body.input_references.map((r) => r.image_url.url.split(";")[0]),
    ["data:image/png", "data:image/jpeg", "data:image/webp"],
  );

  // 计费事实准确统计 3 张输入图片
  const facts = extractImageFacts({
    operation: "edits",
    body: null,
    form,
    priorityTier: null,
    period: "default",
    outputImages: 1,
  });
  assert.equal(facts.operation, "image_edit");
  assert.equal(facts.hasReferenceImage, true);
  assert.equal(facts.inputImages, 3);

  // 传 aspectRatio/resolution 的表单供网关映射为 WxH
  const presetForm = buildImageEditFormData({
    model: "gpt-image-2.6-sunburst",
    prompt: "换背景",
    count: 1,
    aspectRatio: "16:9",
    resolution: "2K",
    files: [first, second],
  });
  assert.equal(presetForm.get("size"), null);
  assert.equal(presetForm.get("aspect_ratio"), "16:9");
  assert.equal(presetForm.get("resolution"), "2K");
});

test("buildFolderEditHref 与 parseFolderImageRefs 严格保持选择顺序并去重限流", () => {
  assert.equal(buildFolderEditHref("/console/images", []), "/console/images");
  const href = buildFolderEditHref("/console/images", [
    "images/users/u1/b",
    "images/users/u1/a",
    "images/users/u1/b",
    "images/users/u1/c",
  ], 2);
  const parsedUrl = new URL(href, "https://gateway.test");
  assert.equal(parsedUrl.pathname, "/console/images");
  assert.deepEqual(parsedUrl.searchParams.getAll("ref"), ["images/users/u1/b", "images/users/u1/a"]);
  assert.deepEqual(parseFolderImageRefs("  images/users/u1/a  "), ["images/users/u1/a"]);
  assert.deepEqual(parseFolderImageRefs(["", "k2", "k1", "k2"]), ["k2", "k1"]);
});

test("toggleImageSelection 保持多选顺序、支持取消选中并限制上限", () => {
  const a = { key: "k1" };
  const b = { key: "k2" };
  const c = { key: "k3" };

  const step1 = toggleImageSelection([], b, 2);
  assert.deepEqual(step1, { items: [b], limitReached: false });

  const step2 = toggleImageSelection(step1.items, a, 2);
  assert.deepEqual(step2, { items: [b, a], limitReached: false });

  const step3 = toggleImageSelection(step2.items, c, 2);
  assert.deepEqual(step3, { items: [b, a], limitReached: true });

  const step4 = toggleImageSelection(step3.items, b, 2);
  assert.deepEqual(step4, { items: [a], limitReached: false });

  const step5 = toggleImageSelection(step4.items, c, 2);
  assert.deepEqual(step5, { items: [a, c], limitReached: false });
});
