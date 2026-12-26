import assert from "node:assert/strict";
import { test } from "node:test";
import { computeGptImageSize, GPT_IMAGE_PRESETS, imageSizeProfile, isNanoImageModel, NANO_PRESETS } from "../image-sizes";
import { buildGeminiImageRequest } from "./gemini-images";
import { resolveImageDimensions } from "./image-dimensions";
import { buildNativeImageRequest } from "./native-images";
import { buildOpenRouterEdit } from "./openrouter-images";

function nativeDimensions(body: Record<string, unknown>, profile: "nano" | "gpt_image" | "gpt_image_1" = "nano") {
  return resolveImageDimensions((key) => body[key], profile);
}

test("Nano 的 13 种比例 × 4 档像素尺寸可双向转换，横竖图对称", async () => {
  const expected = {
    "1:1": ["1024x1024", "2048x2048", "4096x4096", "8192x8192"],
    "1:4": ["512x2048", "1024x4096", "2048x8192", "4096x16384"],
    "1:8": ["352x2816", "704x5632", "1408x11264", "2816x22528"],
    "2:3": ["832x1248", "1664x2496", "3328x4992", "6656x9984"],
    "3:4": ["864x1152", "1752x2336", "3504x4672", "7008x9344"],
    "4:5": ["895x1120", "1817x2272", "3634x4544", "7268x9088"],
    "9:16": ["756x1344", "1530x2720", "3060x5440", "6120x10880"],
  };
  assert.equal(new Set(NANO_PRESETS.map((p) => p.size)).size, 52);
  for (const [ratio, sizes] of Object.entries(expected)) {
    for (const [i, pixels] of sizes.entries()) {
      const resolution = `${2 ** i}K`;
      const variants = [[ratio, pixels]];
      if (ratio !== "1:1") variants.push([ratio.split(":").reverse().join(":"), pixels.split("x").reverse().join("x")]);
      for (const [aspectRatio, size] of variants) {
        const dimensions = { aspectRatio, resolution, size };
        const request = await buildGeminiImageRequest("generations", { prompt: "画一只猫", size }, null);
        assert.deepEqual(JSON.parse(request.json).generationConfig.imageConfig, { aspectRatio, imageSize: resolution });
        assert.deepEqual(request.dimensions, dimensions);
        assert.deepEqual(nativeDimensions({ aspect_ratio: aspectRatio, resolution }), dimensions);
        assert.deepEqual(nativeDimensions({ size }), dimensions);
      }
    }
  }
});

test("非 auto 的宽高比、分辨率逐项覆盖 size，计费尺寸使用覆盖后的组合", async () => {
  const body = { prompt: "风景", size: " 1817 × 2272 ", aspect_ratio: "auto", resolution: " 8k " };
  const request = await buildGeminiImageRequest("generations", body, null);
  assert.deepEqual(request.imageConfig, { aspectRatio: "4:5", imageSize: "8K" });
  assert.deepEqual(request.dimensions, { aspectRatio: "4:5", resolution: "8K", size: "7268x9088" });
  assert.deepEqual(nativeDimensions(body), request.dimensions);
  assert.deepEqual(nativeDimensions({ size: "1817X2272", aspect_ratio: "16:9", resolution: "auto" }), {
    aspectRatio: "16:9", resolution: "2K", size: "2720x1530",
  });
});

test("Gemini 保留自动、表外推算和非法尺寸校验；原生不猜测表外值", async () => {
  const generate = (size: unknown) => buildGeminiImageRequest("generations", { prompt: "风景", size }, null);
  assert.equal(JSON.parse((await generate("auto")).json).generationConfig.imageConfig, undefined);
  assert.deepEqual((await generate("1536x1024")).dimensions, { size: "1536x1024", aspectRatio: "3:2", resolution: "1K" });
  assert.equal(nativeDimensions({ size: "1536x1024" }).size, undefined);
  assert.equal(nativeDimensions({ aspect_ratio: "21:9", resolution: "2K" }).size, undefined);
  for (const invalid of [0, "", "0x1120", "1024x", "large"]) await assert.rejects(generate(invalid), /size 必须/);
});

test("原生 Nano Images 转为 size，不改写其他模型的请求和原始 JSON", () => {
  assert.equal(isNanoImageModel("alias", "google/gemini-3-pro-image-preview"), true);
  assert.equal(isNanoImageModel("nano-banana-2"), true);
  assert.equal(isNanoImageModel("gpt-image-1", "gpt-4.1-nano"), false);
  const body = { model: "alias", prompt: "猫", aspect_ratio: "5:4", resolution: "2k", response_format: "url" };
  const json = buildNativeImageRequest(body, null, "nano-banana", true, nativeDimensions(body).size);
  assert.equal(typeof json, "string");
  assert.deepEqual(JSON.parse(String(json)), { model: "nano-banana", prompt: "猫", size: "2272x1817" });
  const other = buildNativeImageRequest(body, null, "other", false);
  assert.deepEqual(JSON.parse(String(other)), { ...body, model: "other" });
  assert.equal(body.model, "alias");
  assert.equal(body.resolution, "2k");
});

test("multipart 编辑对两个协议使用同一映射，并保留多图、额外字段及原始表单", async () => {
  const form = new FormData();
  form.set("prompt", "合并");
  form.set("size", "895x1120");
  form.set("resolution", "4k");
  form.set("quality", "high");
  form.append("image[]", new Blob(["a"], { type: "image/png" }), "a.png");
  form.append("image[]", new Blob(["b"], { type: "image/png" }), "b.png");
  const dimensions = resolveImageDimensions((key) => form.get(key), "nano");
  const next = buildNativeImageRequest(null, form, "nano", false, dimensions.size);
  assert.ok(next instanceof FormData);
  assert.equal(next.get("size"), "3634x4544");
  assert.equal(next.get("resolution"), null);
  assert.equal(next.get("quality"), "high");
  assert.deepEqual(next.getAll("image[]").map((file) => (file as File).name), ["a.png", "b.png"]);
  assert.equal(form.get("size"), "895x1120");
  const gemini = await buildGeminiImageRequest("edits", null, form);
  assert.deepEqual(gemini.dimensions, dimensions);
  assert.deepEqual(gemini.imageConfig, { aspectRatio: "4:5", imageSize: "4K" });
});

test("imageSizeProfile 区分 Nano、GPT Image 2.x 与 GPT Image 1.x，上游名优先于别名", () => {
  assert.equal(imageSizeProfile("google/gemini-3-pro-image-preview", "alias"), "nano");
  assert.equal(imageSizeProfile("openai/gpt-image-2.6-sunburst", "gpt-image-1"), "gpt_image");
  assert.equal(imageSizeProfile("gpt-image-2.5-flare"), "gpt_image");
  assert.equal(imageSizeProfile("gpt-image"), "gpt_image");
  assert.equal(imageSizeProfile("gpt-image-1"), "gpt_image_1");
  assert.equal(imageSizeProfile("openai/gpt-image-1.5"), "gpt_image_1");
  assert.equal(imageSizeProfile("gpt-image-1-mini"), "gpt_image_1");
  assert.equal(imageSizeProfile("gpt-4.1-nano"), null);
  assert.equal(imageSizeProfile("dall-e-3"), null);
});

test("GPT Image 2.x 全部预设均满足 16 倍数、最大边 3840、像素区间与 1:3~3:1 比例约束", () => {
  assert.equal(GPT_IMAGE_PRESETS.length, 30);
  for (const preset of GPT_IMAGE_PRESETS) {
    const [w, h] = preset.size.split("x").map(Number);
    const [rw, rh] = preset.aspectRatio.split(":").map(Number);
    assert.equal(w % 16, 0, `${preset.size} width not multiple of 16`);
    assert.equal(h % 16, 0, `${preset.size} height not multiple of 16`);
    assert.ok(w <= 3840 && h <= 3840, `${preset.size} exceeds max edge 3840`);
    assert.ok(w * h >= 655_360 && w * h <= 8_294_400, `${preset.size} pixels out of range`);
    assert.ok(Math.max(w / h, h / w) <= 3, `${preset.size} exceeds 3:1 ratio`);
    assert.ok(Math.abs(w / h - rw / rh) < 1e-6, `${preset.size} does not match ${preset.aspectRatio}`);
    assert.deepEqual(nativeDimensions({ aspect_ratio: preset.aspectRatio, resolution: preset.resolution }, "gpt_image"), preset);
  }
  // 表外合法比例同样对称且合规
  assert.equal(computeGptImageSize("2:1", "2K"), "2896x1456");
  assert.equal(computeGptImageSize("1:2", "2K"), "1456x2896");
  assert.equal(computeGptImageSize("1:8", "2K"), undefined);
  assert.equal(computeGptImageSize("16:9", "8K"), undefined);
});

test("GPT Image 与 Nano 均支持单传 aspect_ratio 或 resolution，自动补全默认维度并清理上游字段", async () => {
  // 单传比例默认 1K，单传分辨率默认 1:1
  assert.deepEqual(nativeDimensions({ aspect_ratio: "16:9" }, "gpt_image"), {
    aspectRatio: "16:9", resolution: "1K", size: "1536x864",
  });
  assert.deepEqual(nativeDimensions({ resolution: "2k" }, "gpt_image"), {
    aspectRatio: "1:1", resolution: "2K", size: "2048x2048",
  });
  assert.deepEqual(nativeDimensions({ aspect_ratio: "16:9" }, "nano"), {
    aspectRatio: "16:9", resolution: "1K", size: "1344x756",
  });
  assert.deepEqual(nativeDimensions({ resolution: "2k" }, "nano"), {
    aspectRatio: "1:1", resolution: "2K", size: "2048x2048",
  });

  // 自定义 WxH 不被改写，但补充计费事实；显式 resolution 可覆盖
  assert.deepEqual(nativeDimensions({ size: "2048x1152" }, "gpt_image"), {
    aspectRatio: "16:9", resolution: "2K", size: "2048x1152",
  });
  assert.deepEqual(nativeDimensions({ size: "2048x1152", resolution: "4K" }, "gpt_image"), {
    aspectRatio: "16:9", resolution: "4K", size: "3840x2160",
  });

  // auto 时不写 size，但剥离 aspect_ratio / resolution 避免上游报未知字段
  const autoDims = nativeDimensions({ aspect_ratio: "auto", resolution: "auto" }, "gpt_image");
  assert.deepEqual(autoDims, { aspectRatio: undefined, resolution: undefined, size: undefined });
  const autoJson = buildNativeImageRequest(
    { model: "alias", prompt: "猫", aspect_ratio: "auto", resolution: "auto" },
    null,
    "gpt-image-2.6-sunburst",
    false,
    autoDims.size,
    true,
  );
  assert.deepEqual(JSON.parse(String(autoJson)), { model: "gpt-image-2.6-sunburst", prompt: "猫" });

  // OpenRouter 多图编辑 + aspect_ratio/resolution → 转为 size + input_references
  const form = new FormData();
  form.set("model", "alias");
  form.set("prompt", "合成");
  form.set("aspect_ratio", "16:9");
  form.set("resolution", "2K");
  form.append("image[]", new Blob(["a"], { type: "image/png" }), "a.png");
  form.append("image[]", new Blob(["b"], { type: "image/jpeg" }), "b.jpg");
  const editDims = resolveImageDimensions((key) => form.get(key), "gpt_image");
  assert.deepEqual(editDims, { aspectRatio: "16:9", resolution: "2K", size: "2560x1440" });
  const orEdit = await buildOpenRouterEdit(form);
  const orBody = buildNativeImageRequest(orEdit.body, null, "openai/gpt-image-2.6-sunburst", false, editDims.size, true);
  assert.deepEqual(JSON.parse(String(orBody)), {
    model: "openai/gpt-image-2.6-sunburst",
    prompt: "合成",
    size: "2560x1440",
    input_references: [
      { type: "image_url", image_url: { url: "data:image/png;base64,YQ==" } },
      { type: "image_url", image_url: { url: "data:image/jpeg;base64,Yg==" } },
    ],
  });

  // GPT Image 1.x 与超范围参数给出明确报错
  assert.deepEqual(nativeDimensions({ aspect_ratio: "3:2" }, "gpt_image_1"), {
    aspectRatio: "3:2", resolution: "1K", size: "1536x1024",
  });
  assert.throws(() => nativeDimensions({ aspect_ratio: "16:9", resolution: "2K" }, "gpt_image_1"), /gpt-image-1 仅支持/);
  assert.throws(() => nativeDimensions({ aspect_ratio: "1:8", resolution: "2K" }, "gpt_image"), /gpt-image 仅支持/);
  assert.throws(() => nativeDimensions({ aspect_ratio: "16:9", resolution: "8K" }, "gpt_image"), /gpt-image 仅支持/);
});
