import assert from "node:assert/strict";
import { test } from "node:test";
import {
  buildCreditSummary,
  buildProductBreakdown,
  buildSmoothAreaPath,
  fillDailyRequestSeries,
  summarizeDailySeries,
  type ProductCategoryId,
  type ProductUsageInput,
} from "./workspace-analytics";

test("buildCreditSummary 准确计算剩余、已消耗、总额度与百分比，并兼容透支和零额度", () => {
  const normal = buildCreditSummary({ left: 650, used: 350, periodUsed: 120 });
  assert.equal(normal.left, 650);
  assert.equal(normal.used, 350);
  assert.equal(normal.total, 1000);
  assert.equal(normal.periodUsed, 120);
  assert.equal(normal.leftPercent, 65);
  assert.equal(normal.usedPercent, 35);

  const overdrawn = buildCreditSummary({ left: -12.5, used: 100, periodUsed: 40 });
  assert.equal(overdrawn.left, -12.5);
  assert.equal(overdrawn.total, 100);
  assert.equal(overdrawn.leftPercent, 0);
  assert.equal(overdrawn.usedPercent, 100);

  const empty = buildCreditSummary({ left: 0, used: 0, periodUsed: 0 });
  assert.equal(empty.total, 0);
  assert.equal(empty.leftPercent, 0);
  assert.equal(empty.usedPercent, 0);
});

test("buildProductBreakdown 过滤零消耗产品并按积分与请求量降序排列", () => {
  const map = new Map<ProductCategoryId, ProductUsageInput>([
    ["openai", { requests: 40, success: 39, inputTokens: 1000, outputTokens: 500, cacheReadTokens: 100, cacheWriteTokens: 0, cost: "1.2", credits: 12 }],
    ["image", { requests: 15, success: 15, inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, cost: "3.5", credits: 35 }],
    ["video", { requests: 0, success: 0, inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, cost: "0", credits: 0 }],
    ["anthropic", { requests: 20, success: 18, inputTokens: 2000, outputTokens: 800, cacheReadTokens: 0, cacheWriteTokens: 0, cost: "2.1", credits: 21 }],
  ]);

  const breakdown = buildProductBreakdown(map);
  assert.deepEqual(
    breakdown.map((b) => b.product),
    ["image", "anthropic", "openai"],
  );
  assert.equal(breakdown[0].label, "图片创作");
  assert.equal(breakdown[2].tokens, 1600);
});

test("fillDailyRequestSeries 补齐连续日期零值并统计日均与峰值", () => {
  const byDate = new Map([
    ["2026-12-20", { requests: 10, success: 9, credits: 5.5, cost: "0.55" }],
    ["2026-12-22", { requests: 25, success: 25, credits: 12, cost: "1.2" }],
  ]);
  const series = fillDailyRequestSeries("2026-12-20", "2026-12-23", byDate);
  assert.equal(series.length, 4);
  assert.deepEqual(
    series.map((d) => ({ date: d.date, requests: d.requests, failed: d.failed })),
    [
      { date: "2026-12-20", requests: 10, failed: 1 },
      { date: "2026-12-21", requests: 0, failed: 0 },
      { date: "2026-12-22", requests: 25, failed: 0 },
      { date: "2026-12-23", requests: 0, failed: 0 },
    ],
  );

  const summary = summarizeDailySeries(series);
  assert.equal(summary.totalRequests, 35);
  assert.equal(summary.activeDays, 2);
  assert.equal(summary.avgPerDay, 8.8);
  assert.equal(summary.peakDay?.date, "2026-12-22");
  assert.equal(summary.peakDay?.requests, 25);

  // 超长日期跨度自动截断到最近 366 天
  const huge = fillDailyRequestSeries("2020-01-01", "2026-12-26", new Map());
  assert.equal(huge.length, 366);
  assert.equal(huge.at(-1)?.date, "2026-12-26");
});

test("buildSmoothAreaPath 生成单调平滑路径且控制点不跌破基线", () => {
  const { linePath, areaPath } = buildSmoothAreaPath(
    [
      { x: 0, y: 100 },
      { x: 50, y: 20 },
      { x: 100, y: 100 },
      { x: 150, y: 100 },
    ],
    100,
  );
  assert.ok(linePath.startsWith("M 0.00 100.00"));
  assert.ok(linePath.includes("C "));
  assert.ok(areaPath.endsWith("L 150.00 100.00 L 0.00 100.00 Z"));
});
