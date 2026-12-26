export const PRODUCT_CATEGORY_IDS = ["image", "video", "openai", "anthropic", "gemini"] as const;
export type ProductCategoryId = (typeof PRODUCT_CATEGORY_IDS)[number];

export interface ProductCategoryMeta {
  id: ProductCategoryId;
  label: string;
  shortLabel: string;
  color: string;
  softBg: string;
}

export const PRODUCT_CATEGORIES: Record<ProductCategoryId, ProductCategoryMeta> = {
  image: {
    id: "image",
    label: "图片创作",
    shortLabel: "图片",
    color: "#0f766e",
    softBg: "rgba(15, 118, 110, 0.12)",
  },
  video: {
    id: "video",
    label: "视频生成",
    shortLabel: "视频",
    color: "#d97706",
    softBg: "rgba(217, 119, 6, 0.14)",
  },
  openai: {
    id: "openai",
    label: "OpenAI 网关",
    shortLabel: "OpenAI",
    color: "#0284c7",
    softBg: "rgba(2, 132, 199, 0.12)",
  },
  anthropic: {
    id: "anthropic",
    label: "Claude 网关",
    shortLabel: "Claude",
    color: "#c2410c",
    softBg: "rgba(194, 65, 12, 0.12)",
  },
  gemini: {
    id: "gemini",
    label: "Gemini 网关",
    shortLabel: "Gemini",
    color: "#059669",
    softBg: "rgba(5, 150, 105, 0.12)",
  },
};

export interface CreditSummary {
  left: number;
  used: number;
  total: number;
  periodUsed: number;
  leftPercent: number;
  usedPercent: number;
}

export function buildCreditSummary({
  left,
  used,
  periodUsed,
}: {
  left: number;
  used: number;
  periodUsed: number;
}): CreditSummary {
  const safeLeft = Number.isFinite(left) ? left : 0;
  const safeUsed = Number.isFinite(used) ? Math.max(0, used) : 0;
  const safePeriodUsed = Number.isFinite(periodUsed) ? Math.max(0, periodUsed) : 0;
  const positiveLeft = Math.max(0, safeLeft);
  const total = positiveLeft + safeUsed;
  const leftPercent = total > 0 ? Math.round((positiveLeft / total) * 1000) / 10 : 0;
  const usedPercent = total > 0 ? Math.round((safeUsed / total) * 1000) / 10 : 0;

  return {
    left: safeLeft,
    used: safeUsed,
    total,
    periodUsed: safePeriodUsed,
    leftPercent,
    usedPercent,
  };
}

export interface ProductUsageInput {
  requests: number;
  success: number;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  cost: string;
  credits: number;
}

export interface ProductConsumeItem {
  product: ProductCategoryId;
  label: string;
  shortLabel: string;
  color: string;
  softBg: string;
  requests: number;
  success: number;
  credits: number;
  cost: string;
  tokens: number;
}

export function buildProductBreakdown(byProduct: Map<ProductCategoryId, ProductUsageInput>): ProductConsumeItem[] {
  const items: ProductConsumeItem[] = [];
  for (const id of PRODUCT_CATEGORY_IDS) {
    const usage = byProduct.get(id);
    if (!usage || (usage.requests === 0 && usage.credits === 0 && Number(usage.cost) === 0)) continue;
    const meta = PRODUCT_CATEGORIES[id];
    items.push({
      product: id,
      label: meta.label,
      shortLabel: meta.shortLabel,
      color: meta.color,
      softBg: meta.softBg,
      requests: usage.requests,
      success: usage.success,
      credits: usage.credits,
      cost: usage.cost,
      tokens: usage.inputTokens + usage.outputTokens + usage.cacheReadTokens + usage.cacheWriteTokens,
    });
  }
  return items.sort(
    (a, b) => b.credits - a.credits || Number(b.cost) - Number(a.cost) || b.requests - a.requests,
  );
}

export interface DailyRequestInput {
  requests: number;
  success: number;
  credits: number;
  cost: string;
}

export interface DailyRequestPoint {
  date: string;
  shortDate: string;
  requests: number;
  success: number;
  failed: number;
  credits: number;
  cost: string;
}

const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_DAILY_POINTS = 366;

/** 将 [from, to] 区间内每一天补齐为连续序列（无请求日补 0），最多保留最近 366 天 */
export function fillDailyRequestSeries(
  from: string,
  to: string,
  byDate: Map<string, DailyRequestInput>,
): DailyRequestPoint[] {
  const startMs = Date.parse(`${from}T00:00:00Z`);
  const endMs = Date.parse(`${to}T00:00:00Z`);
  if (Number.isNaN(startMs) || Number.isNaN(endMs) || startMs > endMs) return [];

  const totalDays = Math.floor((endMs - startMs) / DAY_MS) + 1;
  const clampedStartMs = totalDays > MAX_DAILY_POINTS ? endMs - (MAX_DAILY_POINTS - 1) * DAY_MS : startMs;

  const series: DailyRequestPoint[] = [];
  for (let ms = clampedStartMs; ms <= endMs; ms += DAY_MS) {
    const date = new Date(ms).toISOString().slice(0, 10);
    const entry = byDate.get(date);
    const requests = entry?.requests ?? 0;
    const success = entry?.success ?? 0;
    series.push({
      date,
      shortDate: date.slice(5),
      requests,
      success,
      failed: Math.max(0, requests - success),
      credits: entry?.credits ?? 0,
      cost: entry?.cost ?? "0",
    });
  }
  return series;
}

export interface DailySeriesSummary {
  totalRequests: number;
  avgPerDay: number;
  activeDays: number;
  peakDay: DailyRequestPoint | null;
}

export function summarizeDailySeries(series: readonly DailyRequestPoint[]): DailySeriesSummary {
  if (series.length === 0) {
    return { totalRequests: 0, avgPerDay: 0, activeDays: 0, peakDay: null };
  }
  let totalRequests = 0;
  let activeDays = 0;
  let peakDay: DailyRequestPoint | null = null;
  for (const point of series) {
    totalRequests += point.requests;
    if (point.requests > 0) activeDays += 1;
    if (!peakDay || point.requests > peakDay.requests) peakDay = point;
  }
  const avgPerDay = Math.round((totalRequests / series.length) * 10) / 10;
  return {
    totalRequests,
    avgPerDay,
    activeDays,
    peakDay: peakDay && peakDay.requests > 0 ? peakDay : null,
  };
}

/** 计算单调平滑三次贝塞尔折线与闭合面积路径（不产生负向过冲） */
export function buildSmoothAreaPath(
  points: readonly { x: number; y: number }[],
  baselineY: number,
): { linePath: string; areaPath: string } {
  if (points.length === 0) return { linePath: "", areaPath: "" };
  if (points.length === 1) {
    const p = points[0];
    const linePath = `M ${p.x.toFixed(2)} ${p.y.toFixed(2)}`;
    const areaPath = `${linePath} L ${p.x.toFixed(2)} ${baselineY.toFixed(2)} Z`;
    return { linePath, areaPath };
  }

  const n = points.length;
  const slopes: number[] = [];
  for (let i = 0; i < n - 1; i++) {
    const dx = points[i + 1].x - points[i].x;
    slopes.push(dx === 0 ? 0 : (points[i + 1].y - points[i].y) / dx);
  }

  // Fritsch-Carlson 单调切线：严格避免在 0 值附近出现低于基线的过冲
  const tangents: number[] = new Array(n).fill(0);
  tangents[0] = slopes[0];
  tangents[n - 1] = slopes[n - 2];
  for (let i = 1; i < n - 1; i++) {
    if (slopes[i - 1] * slopes[i] <= 0) {
      tangents[i] = 0;
    } else {
      tangents[i] = (slopes[i - 1] + slopes[i]) / 2;
    }
  }
  for (let i = 0; i < n - 1; i++) {
    const m = slopes[i];
    if (m === 0) {
      tangents[i] = 0;
      tangents[i + 1] = 0;
    } else {
      const a = tangents[i] / m;
      const b = tangents[i + 1] / m;
      const sq = a * a + b * b;
      if (sq > 9) {
        const scale = 3 / Math.sqrt(sq);
        tangents[i] = scale * a * m;
        tangents[i + 1] = scale * b * m;
      }
    }
  }

  const segs: string[] = [`M ${points[0].x.toFixed(2)} ${points[0].y.toFixed(2)}`];
  for (let i = 0; i < n - 1; i++) {
    const p0 = points[i];
    const p1 = points[i + 1];
    const dx = p1.x - p0.x;
    const c1x = p0.x + dx / 3;
    const c1y = Math.min(baselineY, p0.y + (tangents[i] * dx) / 3);
    const c2x = p1.x - dx / 3;
    const c2y = Math.min(baselineY, p1.y - (tangents[i + 1] * dx) / 3);
    segs.push(
      `C ${c1x.toFixed(2)} ${c1y.toFixed(2)}, ${c2x.toFixed(2)} ${c2y.toFixed(2)}, ${p1.x.toFixed(2)} ${p1.y.toFixed(2)}`,
    );
  }

  const linePath = segs.join(" ");
  const last = points[n - 1];
  const first = points[0];
  const areaPath = `${linePath} L ${last.x.toFixed(2)} ${baselineY.toFixed(2)} L ${first.x.toFixed(2)} ${baselineY.toFixed(2)} Z`;
  return { linePath, areaPath };
}
