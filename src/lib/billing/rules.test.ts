import test from "node:test";
import assert from "node:assert/strict";
import { extractGatewayFacts, extractImageFacts } from "./facts";
import { chargeQuantity, formatAmount, parseAmount } from "./money";
import { ALL_PERIOD, computeCost, estimateCredits } from "./pricing";
import { BILLING_PRESETS, billingConfigSchema, evalCondition, evaluateBillingRules, type BillingConfig } from "./rules";
import { mergeUsage, type Usage } from "../gateway/upstream";

test("chargeQuantity 支持按百万/千/单位/固定及小数秒数定点计费", () => {
  assert.equal(formatAmount(chargeQuantity(1_000_000, parseAmount("2.5"), "per_1m")), "2.50000000");
  assert.equal(formatAmount(chargeQuantity(500, parseAmount("0.1"), "per_1k")), "0.05000000");
  assert.equal(formatAmount(chargeQuantity(5.5, parseAmount("0.12"), "per_unit")), "0.66000000");
  assert.equal(formatAmount(chargeQuantity(0, parseAmount("0.035"), "flat")), "0.03500000");
  assert.equal(chargeQuantity(0, parseAmount("0.12"), "per_unit"), 0n);
});

test("evalCondition 支持 all / any / not 与各类比较符", () => {
  const facts = { resolution: "1080p", durationSec: 8, hasReferenceVideo: true, quality: "hd" };
  assert.equal(
    evalCondition(
      {
        all: [
          { field: "resolution", op: "eq", value: "1080p" },
          { field: "durationSec", op: "gte", value: 5 },
          { field: "quality", op: "in", value: ["high", "hd"] },
          { not: { field: "hasReferenceVideo", op: "eq", value: false } },
        ],
      },
      facts,
    ),
    true,
  );
  assert.equal(evalCondition({ field: "aspectRatio", op: "not_exists" }, facts), true);
  assert.equal(evalCondition({ field: "durationSec", op: "lt", value: 5 }, facts), false);
});

test("多模态 LLM：上下文 if-else 分档 + 文本/图片/音频/视频细算 + 联网搜索叠加", () => {
  const cfg = BILLING_PRESETS.multimodal_llm.config;
  assert.ok(billingConfigSchema.safeParse(cfg).success);

  // 短上下文 + 联网搜索
  const short = evaluateBillingRules(
    cfg,
    { contextTokens: 50_000, webSearch: true },
    {
      input_text_tokens: 1_000_000, // 2
      input_image_tokens: 500_000, // 1
      input_audio_tokens: 100_000, // 1
      input_video_sec: 10, // 0.1
      cache_read_tokens: 1_000_000, // 0.2
      output_text_tokens: 100_000, // 1
      output_image_tokens: 100_000, // 3
      web_search_calls: 1, // 0.035
    },
  )!;
  assert.equal(formatAmount(short.totalScaled), "8.33500000");
  assert.deepEqual(short.matchedRules, ["上下文分档: 上下文 < 200K", "联网搜索附加费: Google / Web Search"]);

  // 长上下文走 else 分支且未拆分 input_text_tokens 时自动从 input_tokens 回退
  const long = evaluateBillingRules(
    cfg,
    { contextTokens: 300_000, webSearch: false },
    { input_tokens: 1_000_000, output_tokens: 1_000_000 },
  )!;
  // 4 + 15 = 19
  assert.equal(formatAmount(long.totalScaled), "19.00000000");
  assert.deepEqual(long.matchedRules, ["上下文分档: 长上下文 ≥ 200K"]);
});

test("生图 / 编辑：分辨率与质量 if-else + 输入图片前 2 张免费 + 默认参数补齐", () => {
  const cfg = BILLING_PRESETS.image_gen.config;
  assert.ok(billingConfigSchema.safeParse(cfg).success);

  // 未传 resolution/quality 时按 defaultFacts (1K/medium) 命中 else 分支；输入 5 张图免 2 张计 3 张
  const std = evaluateBillingRules(
    cfg,
    {},
    { input_text_tokens: 1_000_000, input_images: 5, output_images: 2 },
  )!;
  // 输出 2*0.04=0.08 + 输入文本 5 + 参考图 (5-2)*0.01=0.03 => 5.11
  assert.equal(formatAmount(std.totalScaled), "5.11000000");
  const refRow = std.breakdown.find((b) => b.metric === "input_images")!;
  assert.equal(refRow.rawQuantity, 5);
  assert.equal(refRow.freeAllowance, 2);
  assert.equal(refRow.billableQuantity, 3);

  // 传 4K 且输入 2 张图（全部在免费额度内）
  const fourK = evaluateBillingRules(cfg, { resolution: "4K" }, { input_images: 2, output_images: 1 })!;
  assert.equal(formatAmount(fourK.totalScaled), "0.16000000");
});

test("视频生成：分辨率 × 参考视频 if-else + 最低 5 秒计费 + 音频附加费", () => {
  const cfg = BILLING_PRESETS.video_gen.config;
  assert.ok(billingConfigSchema.safeParse(cfg).success);

  // 1080p + 参考视频 + 仅 3 秒（按最低 5 秒计）+ 生成音频
  const r = evaluateBillingRules(
    cfg,
    { resolution: "1080p", hasReferenceVideo: true, generateAudio: true },
    { output_video_sec: 3, input_video_sec: 10 },
  )!;
  // 5*0.18 (0.9) + 10*0.02 (0.2) + 3*0.04 (0.12) = 1.22
  assert.equal(formatAmount(r.totalScaled), "1.22000000");
  assert.deepEqual(r.matchedRules, ["视频输出分档: 1080p + 参考视频", "音频生成附加费: 带原生音频"]);
});

test("嵌套 if-else 与模型默认兜底计费（defaultItems）", () => {
  const cfg: BillingConfig = {
    version: 1,
    groups: [
      {
        name: "嵌套判断",
        mode: "first_match",
        branches: [
          {
            label: "视频任务",
            when: { field: "operation", op: "eq", value: "video_generate" },
            children: [
              {
                mode: "first_match",
                branches: [
                  {
                    label: "4K",
                    when: { field: "resolution", op: "eq", value: "4K" },
                    items: [{ metric: "output_video_sec", unit: "per_unit", unitPrice: "0.5" }],
                  },
                ],
                elseBranch: {
                  label: "非 4K",
                  items: [{ metric: "output_video_sec", unit: "per_unit", unitPrice: "0.2" }],
                },
              },
            ],
          },
        ],
      },
    ],
    defaultItems: [{ metric: "requests", unit: "flat", unitPrice: "0.05" }],
  };
  assert.ok(billingConfigSchema.safeParse(cfg).success);

  const nested = evaluateBillingRules(cfg, { operation: "video_generate", resolution: "4K" }, { output_video_sec: 4 })!;
  assert.equal(formatAmount(nested.totalScaled), "2.00000000");
  assert.equal(nested.usedDefault, false);

  // 不命中任何规则组时自动按 defaultItems 计费
  const fallback = evaluateBillingRules(cfg, { operation: "chat" }, {})!;
  assert.equal(formatAmount(fallback.totalScaled), "0.05000000");
  assert.equal(fallback.usedDefault, true);
  assert.deepEqual(fallback.matchedRules, ["默认计费"]);
});

test("computeCost 与 estimateCredits 集成规则引擎并统一应用优先级倍率与折扣", () => {
  const cfg = BILLING_PRESETS.image_gen.config;
  const cost = computeCost({
    tiers: [],
    billingRules: cfg,
    facts: { resolution: "2K" },
    metrics: { output_images: 2, input_images: 3 },
    contextTokens: 0,
    inputTokens: 0,
    outputTokens: 0,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
    priorityTier: "priority",
    priorityMultipliers: { priority: 2 },
    discount: "0.5",
    period: ALL_PERIOD,
  })!;
  // 2*0.08 + (3-2)*0.01 = 0.17；× 2 × 0.5 = 0.17
  assert.equal(cost.tierId, null);
  assert.equal(cost.amountOriginal, "0.17000000");

  const credits = estimateCredits({
    tiers: [],
    billingRules: cfg,
    facts: { resolution: "2K" },
    metrics: { output_images: 1 },
    billingMode: "credit",
    currency: null,
    priorityMultipliers: {},
    period: ALL_PERIOD,
    inputTokens: 0,
    outputTokens: 0,
    currencies: [],
  });
  // credit 模式 0.08 -> 80000 (1e-6)
  assert.equal(credits, 80_000n);
});

test("extractGatewayFacts 与 extractImageFacts 准确提取条件与输入图片数", () => {
  const gemFacts = extractGatewayFacts({
    apiType: "gemini_generate_content",
    body: {
      contents: [
        {
          role: "user",
          parts: [
            { text: "改一下背景" },
            { inlineData: { mimeType: "image/png", data: "aaa" } },
            { inlineData: { mimeType: "image/jpeg", data: "bbb" } },
          ],
        },
      ],
      tools: [{ googleSearch: {} }],
      generationConfig: {
        responseModalities: ["TEXT", "IMAGE"],
        imageConfig: { aspectRatio: "16:9", imageSize: "2K" },
      },
    },
    priorityTier: null,
    period: ALL_PERIOD,
    contextTokens: 100,
    outputImages: 1,
  });
  assert.equal(gemFacts.operation, "image_edit");
  assert.equal(gemFacts.resolution, "2K");
  assert.equal(gemFacts.aspectRatio, "16:9");
  assert.equal(gemFacts.size, "2720x1530");
  assert.equal(gemFacts.inputImages, 2);
  assert.equal(gemFacts.hasReferenceImage, true);
  assert.equal(gemFacts.webSearch, true);

  const form = new FormData();
  form.set("quality", "high");
  form.set("size", "1024x1536");
  form.append("image", new Blob(["1"]), "a.png");
  form.append("image", new Blob(["2"]), "b.png");
  const imgFacts = extractImageFacts({
    operation: "edits",
    body: null,
    form,
    priorityTier: null,
    period: ALL_PERIOD,
    outputImages: 1,
  });
  assert.equal(imgFacts.operation, "image_edit");
  assert.equal(imgFacts.quality, "high");
  assert.equal(imgFacts.size, "1024x1536");
  assert.equal(imgFacts.inputImages, 2);
});

test("mergeUsage 解析 Gemini 多模态模态明细与联网搜索次数", () => {
  const u: Usage = {};
  mergeUsage(u, {
    candidates: [
      {
        groundingMetadata: { webSearchQueries: ["AI news"] },
        content: { parts: [{ text: "ok" }] },
      },
    ],
    usageMetadata: {
      promptTokenCount: 1500,
      cachedContentTokenCount: 200,
      candidatesTokenCount: 400,
      thoughtsTokenCount: 100,
      promptTokensDetails: [
        { modality: "TEXT", tokenCount: 500 },
        { modality: "IMAGE", tokenCount: 1000 },
      ],
      cacheTokensDetails: [{ modality: "TEXT", tokenCount: 200 }],
      candidatesTokensDetails: [
        { modality: "TEXT", tokenCount: 100 },
        { modality: "IMAGE", tokenCount: 300 },
      ],
    },
  });
  assert.equal(u.inputTokens, 1300);
  assert.equal(u.inputTextTokens, 300);
  assert.equal(u.inputImageTokens, 1000);
  assert.equal(u.outputTokens, 500);
  assert.equal(u.outputTextTokens, 100);
  assert.equal(u.outputImageTokens, 300);
  assert.equal(u.outputReasoningTokens, 100);
  assert.equal(u.webSearchCalls, 1);
});
