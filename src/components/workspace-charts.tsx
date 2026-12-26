"use client";

import { useEffect, useId, useMemo, useState, type CSSProperties } from "react";
import Link from "next/link";
import {
  Activity,
  AreaChart,
  ArrowUpRight,
  BarChart2,
  Clapperboard,
  Coins,
  Cpu,
  ImagePlus,
  MessageSquare,
  Sparkles,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import { formatCreditAmount, formatMoney, formatNumber } from "./ui";
import {
  buildSmoothAreaPath,
  PRODUCT_CATEGORIES,
  summarizeDailySeries,
  type CreditSummary,
  type DailyRequestPoint,
  type ProductCategoryId,
  type ProductConsumeItem,
} from "@/lib/workspace-analytics";

const PRODUCT_ICONS: Record<ProductCategoryId, LucideIcon> = {
  image: ImagePlus,
  video: Clapperboard,
  openai: MessageSquare,
  anthropic: Sparkles,
  gemini: Cpu,
};

function useMountedAnimation() {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    if (typeof window === "undefined") return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setReady(true);
      return;
    }
    const id = requestAnimationFrame(() => setReady(true));
    return () => cancelAnimationFrame(id);
  }, []);
  return ready;
}

function niceAxisMax(maxValue: number): number {
  if (maxValue <= 0) return 4;
  if (maxValue <= 4) return 4;
  const magnitude = Math.pow(10, Math.floor(Math.log10(maxValue)));
  const normalized = maxValue / magnitude;
  const step = normalized <= 1.2 ? 1.2 : normalized <= 2 ? 2 : normalized <= 4 ? 4 : normalized <= 5 ? 5 : normalized <= 8 ? 8 : 10;
  return Math.ceil((step * magnitude) / 4) * 4;
}

/**
 * 图表 1：积分额度径向仪表盘（剩余 / 已消耗 / 总计）
 * 采用 240° 开放式双段径向弧 + 分段容量条，悬停或聚焦任意区块可在中心联动展示详情。
 */
export function CreditGaugeChart({
  credits,
  stagger = 4,
}: {
  credits: CreditSummary;
  stagger?: number;
}) {
  const ready = useMountedAnimation();
  const gradId = useId();
  const [focused, setFocused] = useState<"left" | "used" | null>(null);

  const radius = 84;
  const strokeWidth = 16;
  const cx = 112;
  const cy = 104;
  const sweepDeg = 240;
  const circumference = 2 * Math.PI * radius;
  const trackLength = circumference * (sweepDeg / 360);

  const hasQuota = credits.total > 0;
  const leftRatio = hasQuota ? Math.max(0, Math.min(1, credits.leftPercent / 100)) : 0;
  const usedRatio = hasQuota ? Math.max(0, Math.min(1, credits.usedPercent / 100)) : 0;
  const gapLen = leftRatio > 0.01 && usedRatio > 0.01 ? 8 : 0;

  const leftLen = ready ? Math.max(0, trackLength * leftRatio - gapLen / 2) : 0;
  const usedLen = ready ? Math.max(0, trackLength * usedRatio - gapLen / 2) : 0;
  const usedStartOffset = leftLen + (leftLen > 0 ? gapLen : 0);

  // 150° 起点 -> 顺时针扫过 240° 到达 30°
  const startRotation = 150;
  const isOverdrawn = credits.left < 0;

  // 生成外圈微刻度（13 个刻度点）
  const ticks = useMemo(() => {
    const out: { x1: number; y1: number; x2: number; y2: number; major: boolean }[] = [];
    for (let i = 0; i <= 12; i++) {
      const deg = startRotation + (sweepDeg * i) / 12;
      const rad = (deg * Math.PI) / 180;
      const major = i % 3 === 0;
      const r1 = radius + 13;
      const r2 = radius + (major ? 19 : 16);
      out.push({
        x1: cx + r1 * Math.cos(rad),
        y1: cy + r1 * Math.sin(rad),
        x2: cx + r2 * Math.cos(rad),
        y2: cy + r2 * Math.sin(rad),
        major,
      });
    }
    return out;
  }, []);

  const centerTitle =
    focused === "left"
      ? "当前剩余积分"
      : focused === "used"
        ? "累计已消耗"
        : isOverdrawn
          ? "额度已透支"
          : "剩余额度占比";

  const centerValue =
    focused === "left"
      ? formatCreditAmount(credits.left)
      : focused === "used"
        ? formatCreditAmount(credits.used)
        : hasQuota
          ? `${credits.leftPercent.toFixed(1)}%`
          : "0%";

  const centerSub =
    focused === "left"
      ? `占总额度 ${credits.leftPercent.toFixed(1)}%`
      : focused === "used"
        ? `当前周期消耗 ${formatCreditAmount(credits.periodUsed)}`
        : hasQuota
          ? `总计 ${formatCreditAmount(credits.total)} 积分`
          : "暂无充值与消费记录";

  return (
    <section
      className="glass animate-rise flex h-full flex-col justify-between p-5 sm:p-6"
      style={{ "--stagger": stagger } as CSSProperties}
      aria-label="积分额度总览"
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="font-display text-base font-semibold text-stone-950">积分额度总览</h2>
            <span className="rounded-md bg-teal-700/10 px-1.5 py-0.5 font-mono text-[10px] font-medium text-teal-800">
              CREDITS
            </span>
          </div>
          <p className="mt-0.5 text-xs text-stone-500">全部 API Key 剩余余额、累计消耗与总额度</p>
        </div>
        <Link
          href="/workspace/keys"
          className="inline-flex shrink-0 items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-teal-700 transition hover:bg-teal-700/8 hover:text-teal-900"
        >
          管理 Key
          <ArrowUpRight className="size-3.5" aria-hidden="true" />
        </Link>
      </div>

      {/* 径向仪表盘 */}
      <div className="relative mx-auto my-2 flex w-full max-w-[240px] items-center justify-center">
        <svg viewBox="0 0 224 180" className="w-full overflow-visible" role="img" aria-label={`剩余 ${formatCreditAmount(credits.left)} 积分，已消耗 ${formatCreditAmount(credits.used)} 积分，总计 ${formatCreditAmount(credits.total)} 积分`}>
          <defs>
            <linearGradient id={`${gradId}-left`} x1="0%" y1="100%" x2="100%" y2="0%">
              <stop offset="0%" stopColor="#0f766e" />
              <stop offset="100%" stopColor="#14b8a6" />
            </linearGradient>
            <linearGradient id={`${gradId}-used`} x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#d97706" />
              <stop offset="100%" stopColor="#c2410c" />
            </linearGradient>
          </defs>

          {/* 外圈建筑刻度 */}
          <g aria-hidden="true">
            {ticks.map((t, i) => (
              <line
                key={i}
                x1={t.x1}
                y1={t.y1}
                x2={t.x2}
                y2={t.y2}
                stroke={t.major ? "rgba(28, 25, 23, 0.2)" : "rgba(28, 25, 23, 0.09)"}
                strokeWidth={t.major ? 1.5 : 1}
                strokeLinecap="round"
              />
            ))}
          </g>

          {/* 背景轨道 */}
          <circle
            cx={cx}
            cy={cy}
            r={radius}
            fill="none"
            stroke="rgba(28, 25, 23, 0.08)"
            strokeWidth={strokeWidth}
            strokeLinecap="round"
            strokeDasharray={`${trackLength} ${circumference}`}
            transform={`rotate(${startRotation} ${cx} ${cy})`}
          />

          {/* 剩余积分弧 */}
          {leftRatio > 0 && (
            <circle
              cx={cx}
              cy={cy}
              r={radius}
              fill="none"
              stroke={`url(#${gradId}-left)`}
              strokeWidth={focused === "left" ? strokeWidth + 3 : strokeWidth}
              strokeLinecap="round"
              strokeDasharray={`${leftLen} ${circumference}`}
              strokeDashoffset={0}
              transform={`rotate(${startRotation} ${cx} ${cy})`}
              opacity={focused === "used" ? 0.38 : 1}
              className="cursor-pointer transition-all duration-700 ease-[cubic-bezier(0.22,1,0.36,1)]"
              onMouseEnter={() => setFocused("left")}
              onMouseLeave={() => setFocused(null)}
            />
          )}

          {/* 已消耗积分弧 */}
          {usedRatio > 0 && (
            <circle
              cx={cx}
              cy={cy}
              r={radius}
              fill="none"
              stroke={isOverdrawn ? "#dc2626" : `url(#${gradId}-used)`}
              strokeWidth={focused === "used" ? strokeWidth + 3 : strokeWidth}
              strokeLinecap="round"
              strokeDasharray={`${usedLen} ${circumference}`}
              strokeDashoffset={-usedStartOffset}
              transform={`rotate(${startRotation} ${cx} ${cy})`}
              opacity={focused === "left" ? 0.38 : 1}
              className="cursor-pointer transition-all duration-700 ease-[cubic-bezier(0.22,1,0.36,1)]"
              onMouseEnter={() => setFocused("used")}
              onMouseLeave={() => setFocused(null)}
            />
          )}
        </svg>

        <div className="pointer-events-none absolute inset-x-4 top-[52%] -translate-y-1/2 text-center">
          <div className="text-[11px] font-medium text-stone-500">{centerTitle}</div>
          <div className={`mt-1 font-display text-3xl font-semibold tracking-tight tabular-nums ${isOverdrawn && !focused ? "text-rose-600" : "text-stone-950"}`}>
            {centerValue}
          </div>
          <div className="mt-1 text-[11px] text-stone-500 tabular-nums">{centerSub}</div>
        </div>
      </div>

      {/* 三项精确数值卡片：剩余 / 已消耗 / 总计 */}
      <div className="grid grid-cols-3 gap-2.5">
        <button
          type="button"
          onMouseEnter={() => setFocused("left")}
          onMouseLeave={() => setFocused(null)}
          onFocus={() => setFocused("left")}
          onBlur={() => setFocused(null)}
          className={`cursor-pointer rounded-xl border p-3 text-left transition ${
            focused === "left"
              ? "border-teal-600/35 bg-teal-700/[0.06]"
              : "border-stone-900/8 bg-white/70 hover:border-teal-700/20"
          }`}
        >
          <div className="flex items-center gap-1.5 text-[11px] text-stone-500">
            <span className="size-2 rounded-full bg-teal-600" aria-hidden="true" />
            剩余
          </div>
          <div className={`mt-1.5 font-mono text-sm font-semibold tabular-nums ${isOverdrawn ? "text-rose-600" : "text-stone-950"}`}>
            {formatCreditAmount(credits.left)}
          </div>
          <div className="mt-0.5 font-mono text-[10px] text-teal-700 tabular-nums">
            {credits.leftPercent.toFixed(1)}%
          </div>
        </button>

        <button
          type="button"
          onMouseEnter={() => setFocused("used")}
          onMouseLeave={() => setFocused(null)}
          onFocus={() => setFocused("used")}
          onBlur={() => setFocused(null)}
          className={`cursor-pointer rounded-xl border p-3 text-left transition ${
            focused === "used"
              ? "border-amber-600/35 bg-amber-600/[0.07]"
              : "border-stone-900/8 bg-white/70 hover:border-amber-700/20"
          }`}
        >
          <div className="flex items-center gap-1.5 text-[11px] text-stone-500">
            <span className="size-2 rounded-full bg-amber-600" aria-hidden="true" />
            已消耗
          </div>
          <div className="mt-1.5 font-mono text-sm font-semibold text-stone-950 tabular-nums">
            {formatCreditAmount(credits.used)}
          </div>
          <div className="mt-0.5 font-mono text-[10px] text-amber-700 tabular-nums">
            本周期 {formatCreditAmount(credits.periodUsed)}
          </div>
        </button>

        <div className="rounded-xl border border-stone-900/8 bg-white/70 p-3 text-left">
          <div className="flex items-center gap-1.5 text-[11px] text-stone-500">
            <span className="size-2 rounded-full bg-stone-800" aria-hidden="true" />
            总计
          </div>
          <div className="mt-1.5 font-mono text-sm font-semibold text-stone-950 tabular-nums">
            {formatCreditAmount(credits.total)}
          </div>
          <div className="mt-0.5 font-mono text-[10px] text-stone-500 tabular-nums">
            100%
          </div>
        </div>
      </div>

      {/* 底部水平容量条 */}
      <div className="mt-3.5">
        <div className="flex h-2 w-full overflow-hidden rounded-full bg-stone-900/8" aria-hidden="true">
          <div
            className="h-full bg-gradient-to-r from-teal-700 to-teal-500 transition-all duration-700 ease-[cubic-bezier(0.22,1,0.36,1)]"
            style={{ width: ready ? `${credits.leftPercent}%` : "0%" }}
          />
          <div
            className="h-full bg-gradient-to-r from-amber-500 to-orange-600 transition-all duration-700 ease-[cubic-bezier(0.22,1,0.36,1)]"
            style={{ width: ready ? `${credits.usedPercent}%` : "0%" }}
          />
        </div>
      </div>
    </section>
  );
}

type ProductMetric = "credits" | "cost" | "requests";

/**
 * 图表 2：各产品消耗分布（交互式环形 Donut 图 + 排行水平对比条）
 * 支持在「积分消耗 / 费用 / 请求数」三个维度间即时切换，环形切片与右侧列表双向联动高亮。
 */
export function ProductConsumeChart({
  products,
  baseCurrency,
  stagger = 5,
}: {
  products: ProductConsumeItem[];
  baseCurrency: string | null;
  stagger?: number;
}) {
  const ready = useMountedAnimation();
  const hasCredits = products.some((p) => p.credits > 0);
  const hasCost = products.some((p) => Number(p.cost) > 0);
  const [metric, setMetric] = useState<ProductMetric>(hasCredits ? "credits" : hasCost ? "cost" : "requests");
  const [activeId, setActiveId] = useState<ProductCategoryId | null>(null);

  const valueOf = (item: ProductConsumeItem): number => {
    if (metric === "credits") return item.credits;
    if (metric === "cost") return Number(item.cost);
    return item.requests;
  };

  const formatMetric = (val: number): string => {
    if (metric === "credits") return `${formatCreditAmount(val)} 积分`;
    if (metric === "cost") return formatMoney(val, baseCurrency);
    return `${formatNumber(val)} 次`;
  };

  const formatCompact = (val: number): string => {
    if (metric === "credits") return formatCreditAmount(val);
    if (metric === "cost") return formatMoney(val, baseCurrency);
    return formatNumber(val);
  };

  const sorted = useMemo(
    () => [...products].sort((a, b) => valueOf(b) - valueOf(a) || b.requests - a.requests),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [products, metric],
  );

  const totalMetric = sorted.reduce((sum, item) => sum + valueOf(item), 0);
  const maxMetric = sorted[0] ? valueOf(sorted[0]) : 0;

  const radius = 72;
  const circumference = 2 * Math.PI * radius;
  const nonZeroCount = sorted.filter((item) => valueOf(item) > 0).length;
  const gapPx = nonZeroCount > 1 ? 4.5 : 0;

  const slices = useMemo(() => {
    let offset = 0;
    return sorted
      .filter((item) => valueOf(item) > 0)
      .map((item) => {
        const val = valueOf(item);
        const share = totalMetric > 0 ? val / totalMetric : 0;
        const rawLen = circumference * share;
        const segLen = Math.max(2, rawLen - gapPx);
        const seg = { item, val, share, segLen, offset };
        offset += rawLen;
        return seg;
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sorted, totalMetric, circumference, gapPx]);

  const activeItem = activeId ? sorted.find((p) => p.product === activeId) ?? null : null;
  const activeShare = activeItem && totalMetric > 0 ? (valueOf(activeItem) / totalMetric) * 100 : 0;

  const metricTabs: { id: ProductMetric; label: string }[] = [
    { id: "credits", label: "积分" },
    { id: "cost", label: "费用" },
    { id: "requests", label: "请求数" },
  ];

  return (
    <section
      className="glass animate-rise flex h-full flex-col justify-between p-5 sm:p-6"
      style={{ "--stagger": stagger } as CSSProperties}
      aria-label="各产品消耗分布"
    >
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="font-display text-base font-semibold text-stone-950">各产品消耗分布</h2>
            <span className="rounded-md bg-amber-600/12 px-1.5 py-0.5 font-mono text-[10px] font-medium text-amber-800">
              BY PRODUCT
            </span>
          </div>
          <p className="mt-0.5 text-xs text-stone-500">图片创作、视频生成与各 AI 网关协议的消费占比</p>
        </div>

        <div className="inline-flex rounded-xl border border-stone-900/10 bg-white/70 p-0.5 text-xs" role="group" aria-label="切换消耗指标">
          {metricTabs.map((tab) => {
            const selected = metric === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                aria-pressed={selected}
                onClick={() => setMetric(tab.id)}
                className={`cursor-pointer rounded-lg px-2.5 py-1 font-medium transition ${
                  selected
                    ? "bg-teal-700 text-white shadow-xs"
                    : "text-stone-600 hover:text-stone-950"
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
      </div>

      {products.length === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center rounded-2xl border border-dashed border-stone-900/12 bg-stone-900/[0.02] px-6 py-10 text-center">
          <div className="flex items-center gap-2">
            {(["image", "video", "openai", "anthropic", "gemini"] as const).map((id) => {
              const Icon = PRODUCT_ICONS[id];
              const meta = PRODUCT_CATEGORIES[id];
              return (
                <span
                  key={id}
                  className="flex size-9 items-center justify-center rounded-xl border border-stone-900/8 bg-white/80"
                  style={{ color: meta.color }}
                  title={meta.label}
                >
                  <Icon className="size-4" aria-hidden="true" />
                </span>
              );
            })}
          </div>
          <p className="mt-3 text-sm font-medium text-stone-800">所选时间内暂无产品消耗</p>
          <p className="mt-1 max-w-xs text-xs text-stone-500">
            在图片创作页生成图片，或通过 API Key 调用网关模型后，这里会实时按产品线汇总消耗分布。
          </p>
        </div>
      ) : (
        <div className="grid flex-1 items-center gap-6 md:grid-cols-[196px_minmax(0,1fr)]">
          {/* 左侧：交互式环形 Donut 图 */}
          <div className="relative mx-auto flex size-[196px] shrink-0 items-center justify-center">
            <svg viewBox="0 0 196 196" className="size-full -rotate-90" role="img" aria-label="各产品消耗环形分布图">
              <circle cx="98" cy="98" r={radius} fill="none" stroke="rgba(28, 25, 23, 0.07)" strokeWidth="20" />
              {slices.map(({ item, segLen, offset }) => {
                const isActive = activeId === item.product;
                const dimmed = activeId !== null && !isActive;
                return (
                  <circle
                    key={item.product}
                    cx="98"
                    cy="98"
                    r={radius}
                    fill="none"
                    stroke={item.color}
                    strokeWidth={isActive ? 25 : 20}
                    strokeLinecap="butt"
                    strokeDasharray={`${ready ? segLen : 0} ${circumference}`}
                    strokeDashoffset={-offset}
                    opacity={dimmed ? 0.35 : 1}
                    className="cursor-pointer transition-all duration-500 ease-[cubic-bezier(0.22,1,0.36,1)]"
                    onMouseEnter={() => setActiveId(item.product)}
                    onMouseLeave={() => setActiveId(null)}
                  />
                );
              })}
            </svg>
            <div className="pointer-events-none absolute inset-6 flex flex-col items-center justify-center rounded-full text-center">
              <div className="max-w-[116px] truncate text-[11px] font-medium text-stone-500">
                {activeItem ? activeItem.label : metric === "credits" ? "周期总积分" : metric === "cost" ? "周期总费用" : "周期总请求"}
              </div>
              <div className="mt-1 max-w-[126px] truncate font-display text-xl font-semibold tracking-tight text-stone-950 tabular-nums">
                {activeItem ? formatCompact(valueOf(activeItem)) : formatCompact(totalMetric)}
              </div>
              <div className="mt-0.5 font-mono text-[11px] text-stone-500 tabular-nums">
                {activeItem
                  ? `${activeShare.toFixed(1)}% · ${formatNumber(activeItem.requests)} req`
                  : `${products.length} 个产品线`}
              </div>
            </div>
          </div>

          {/* 右侧：排行水平比例条（与环形图双向联动） */}
          <div className="min-w-0 space-y-2.5">
            {sorted.map((item, idx) => {
              const Icon = PRODUCT_ICONS[item.product];
              const val = valueOf(item);
              const sharePct = totalMetric > 0 ? (val / totalMetric) * 100 : 0;
              const barPct = maxMetric > 0 ? Math.max(val > 0 ? 4 : 0, (val / maxMetric) * 100) : 0;
              const isActive = activeId === item.product;
              return (
                <button
                  key={item.product}
                  type="button"
                  onMouseEnter={() => setActiveId(item.product)}
                  onMouseLeave={() => setActiveId(null)}
                  onFocus={() => setActiveId(item.product)}
                  onBlur={() => setActiveId(null)}
                  className={`block w-full cursor-pointer rounded-xl border px-3 py-2.5 text-left transition ${
                    isActive
                      ? "border-stone-900/15 bg-white shadow-xs"
                      : "border-transparent bg-white/55 hover:border-stone-900/8 hover:bg-white/85"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <div className="flex min-w-0 items-center gap-2">
                      <span
                        className="flex size-7 shrink-0 items-center justify-center rounded-lg"
                        style={{ backgroundColor: item.softBg, color: item.color }}
                      >
                        <Icon className="size-3.5" aria-hidden="true" />
                      </span>
                      <div className="min-w-0">
                        <div className="truncate font-medium text-stone-900">{item.label}</div>
                        <div className="text-[11px] text-stone-500 tabular-nums">
                          {formatNumber(item.requests)} 次请求
                          {item.tokens > 0 ? ` · ${formatNumber(item.tokens)} tokens` : ""}
                        </div>
                      </div>
                    </div>
                    <div className="shrink-0 text-right font-mono tabular-nums">
                      <div className="text-xs font-semibold text-stone-900">{formatMetric(val)}</div>
                      <div className="text-[10px] text-stone-500">{sharePct.toFixed(1)}%</div>
                    </div>
                  </div>
                  <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-stone-900/8" aria-hidden="true">
                    <div
                      className="h-full rounded-full transition-all duration-700 ease-[cubic-bezier(0.22,1,0.36,1)]"
                      style={{
                        width: ready ? `${barPct}%` : "0%",
                        backgroundColor: item.color,
                        transitionDelay: `${idx * 45}ms`,
                      }}
                    />
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
}

type DailyChartMode = "area" | "bar";

/**
 * 图表 3：每日请求量趋势图（平滑梯度面积折线 / 堆叠柱状图双模式 + 交互式十字准线浮层）
 */
export function DailyRequestsChart({
  daily,
  baseCurrency,
  stagger = 6,
}: {
  daily: DailyRequestPoint[];
  baseCurrency: string | null;
  stagger?: number;
}) {
  const ready = useMountedAnimation();
  const gradId = useId();
  const [mode, setMode] = useState<DailyChartMode>("area");
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const summary = useMemo(() => summarizeDailySeries(daily), [daily]);
  const maxRaw = useMemo(() => daily.reduce((m, d) => Math.max(m, d.requests), 0), [daily]);
  const yMax = niceAxisMax(maxRaw);

  const width = 880;
  const height = 248;
  const pad = { top: 20, right: 18, bottom: 32, left: 46 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;
  const baselineY = pad.top + plotH;

  const yTicks = [0, yMax * 0.25, yMax * 0.5, yMax * 0.75, yMax];

  const coords = useMemo(() => {
    const n = daily.length;
    if (n === 0) return [];
    const step = n === 1 ? 0 : plotW / (n - 1);
    const barSlot = plotW / Math.max(1, n);
    return daily.map((point, i) => {
      const x =
        mode === "bar"
          ? pad.left + barSlot * i + barSlot / 2
          : n === 1
            ? pad.left + plotW / 2
            : pad.left + step * i;
      const ratio = yMax > 0 ? point.requests / yMax : 0;
      const y = baselineY - ratio * plotH;
      const successH = yMax > 0 ? (point.success / yMax) * plotH : 0;
      const failedH = yMax > 0 ? (point.failed / yMax) * plotH : 0;
      return { point, x, y, successH, failedH, index: i };
    });
  }, [daily, mode, plotW, plotH, pad.left, baselineY, yMax]);

  const { linePath, areaPath } = useMemo(
    () => buildSmoothAreaPath(coords.map(({ x, y }) => ({ x, y })), baselineY),
    [coords, baselineY],
  );

  // 智能计算 X 轴标签间隔，防止日期重叠
  const xLabelStep = daily.length <= 8 ? 1 : daily.length <= 16 ? 2 : daily.length <= 35 ? 5 : Math.ceil(daily.length / 7);
  const barWidth = Math.max(4, Math.min(26, (plotW / Math.max(1, daily.length)) * 0.62));
  const hovered = hoverIdx !== null ? coords[hoverIdx] ?? null : null;

  return (
    <section
      className="glass animate-rise p-5 sm:p-6"
      style={{ "--stagger": stagger } as CSSProperties}
      aria-label="每日请求趋势"
    >
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="font-display text-base font-semibold text-stone-950">每日请求趋势</h2>
            <span className="rounded-md bg-sky-700/10 px-1.5 py-0.5 font-mono text-[10px] font-medium text-sky-800">
              DAILY TRAFFIC
            </span>
          </div>
          <p className="mt-0.5 text-xs text-stone-500">
            按北京时间统计的每日总请求量（悬停或键盘聚焦查看当日成功/失败与积分明细）
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="hidden items-center gap-3 pr-2 text-[11px] text-stone-500 sm:flex">
            <span className="inline-flex items-center gap-1.5">
              <span className="size-2 rounded-full bg-teal-600" aria-hidden="true" />
              成功请求
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="size-2 rounded-full bg-rose-500" aria-hidden="true" />
              失败请求
            </span>
          </div>
          <div className="inline-flex rounded-xl border border-stone-900/10 bg-white/70 p-0.5 text-xs" role="group" aria-label="切换图表形态">
            <button
              type="button"
              aria-pressed={mode === "area"}
              onClick={() => setMode("area")}
              className={`inline-flex cursor-pointer items-center gap-1 rounded-lg px-2.5 py-1 font-medium transition ${
                mode === "area" ? "bg-teal-700 text-white shadow-xs" : "text-stone-600 hover:text-stone-950"
              }`}
            >
              <AreaChart className="size-3.5" aria-hidden="true" />
              面积折线
            </button>
            <button
              type="button"
              aria-pressed={mode === "bar"}
              onClick={() => setMode("bar")}
              className={`inline-flex cursor-pointer items-center gap-1 rounded-lg px-2.5 py-1 font-medium transition ${
                mode === "bar" ? "bg-teal-700 text-white shadow-xs" : "text-stone-600 hover:text-stone-950"
              }`}
            >
              <BarChart2 className="size-3.5" aria-hidden="true" />
              柱状图
            </button>
          </div>
        </div>
      </div>

      {/* 顶部摘要指标条 */}
      <div className="mb-4 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
        <div className="rounded-xl border border-stone-900/8 bg-white/65 px-3.5 py-2.5">
          <div className="text-[11px] text-stone-500">区间总请求</div>
          <div className="mt-0.5 font-mono text-base font-semibold text-stone-950 tabular-nums">
            {formatNumber(summary.totalRequests)}
          </div>
        </div>
        <div className="rounded-xl border border-stone-900/8 bg-white/65 px-3.5 py-2.5">
          <div className="text-[11px] text-stone-500">日均请求</div>
          <div className="mt-0.5 font-mono text-base font-semibold text-stone-950 tabular-nums">
            {summary.avgPerDay.toLocaleString("en-US", { maximumFractionDigits: 1 })}
          </div>
        </div>
        <div className="rounded-xl border border-stone-900/8 bg-white/65 px-3.5 py-2.5">
          <div className="text-[11px] text-stone-500">单日峰值</div>
          <div className="mt-0.5 flex items-baseline gap-1.5 font-mono text-base font-semibold text-teal-800 tabular-nums">
            <span>{summary.peakDay ? formatNumber(summary.peakDay.requests) : "0"}</span>
            {summary.peakDay ? <span className="text-[11px] font-normal text-stone-500">{summary.peakDay.shortDate}</span> : null}
          </div>
        </div>
        <div className="rounded-xl border border-stone-900/8 bg-white/65 px-3.5 py-2.5">
          <div className="text-[11px] text-stone-500">活跃天数</div>
          <div className="mt-0.5 font-mono text-base font-semibold text-stone-950 tabular-nums">
            {summary.activeDays} <span className="text-xs font-normal text-stone-400">/ {daily.length} 天</span>
          </div>
        </div>
      </div>

      {daily.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-stone-900/12 bg-stone-900/[0.02] px-6 py-12 text-center">
          <Activity className="size-6 text-stone-400" aria-hidden="true" />
          <p className="mt-2 text-sm font-medium text-stone-700">暂无日期数据</p>
        </div>
      ) : (
        <div className="relative" onMouseLeave={() => setHoverIdx(null)}>
          {/* 悬停浮层 Tooltip */}
          {hovered && (
            <div
              className="pointer-events-none absolute top-1 z-20 min-w-[186px] rounded-xl border border-stone-900/12 bg-stone-950/92 px-3.5 py-2.5 text-xs text-stone-100 shadow-xl backdrop-blur-md transition-[left] duration-100"
              style={{
                left: `clamp(8px, calc(${(hovered.x / width) * 100}% - 93px), calc(100% - 196px))`,
              }}
            >
              <div className="flex items-center justify-between gap-3 border-b border-white/10 pb-1.5 font-mono text-[11px] text-stone-300">
                <span>{hovered.point.date}</span>
                <span className="text-teal-300">{formatNumber(hovered.point.requests)} req</span>
              </div>
              <div className="mt-1.5 space-y-1 font-mono text-[11px] tabular-nums">
                <div className="flex items-center justify-between">
                  <span className="text-stone-400">成功 / 失败</span>
                  <span>
                    <span className="text-emerald-300">{formatNumber(hovered.point.success)}</span>
                    <span className="text-stone-500"> / </span>
                    <span className={hovered.point.failed > 0 ? "text-rose-300" : "text-stone-400"}>
                      {formatNumber(hovered.point.failed)}
                    </span>
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-stone-400">消耗积分</span>
                  <span className="text-amber-300">{formatCreditAmount(hovered.point.credits)}</span>
                </div>
                {Number(hovered.point.cost) > 0 && (
                  <div className="flex items-center justify-between">
                    <span className="text-stone-400">费用</span>
                    <span>{formatMoney(hovered.point.cost, baseCurrency)}</span>
                  </div>
                )}
              </div>
            </div>
          )}

          <svg
            viewBox={`0 0 ${width} ${height}`}
            className="h-[248px] w-full overflow-visible select-none"
            role="img"
            aria-label={`从 ${daily[0]?.date} 到 ${daily.at(-1)?.date} 的每日请求量趋势图，共 ${summary.totalRequests} 次请求`}
          >
            <defs>
              <linearGradient id={`${gradId}-area`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#0f766e" stopOpacity="0.28" />
                <stop offset="68%" stopColor="#14b8a6" stopOpacity="0.07" />
                <stop offset="100%" stopColor="#14b8a6" stopOpacity="0" />
              </linearGradient>
              <linearGradient id={`${gradId}-bar`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#0f766e" />
                <stop offset="100%" stopColor="#14b8a6" stopOpacity="0.78" />
              </linearGradient>
            </defs>

            {/* 水平网格线与 Y 轴刻度 */}
            <g aria-hidden="true">
              {yTicks.map((tick, i) => {
                const y = baselineY - (yMax > 0 ? (tick / yMax) * plotH : 0);
                return (
                  <g key={i}>
                    <line
                      x1={pad.left}
                      y1={y}
                      x2={width - pad.right}
                      y2={y}
                      stroke={i === 0 ? "rgba(28, 25, 23, 0.14)" : "rgba(28, 25, 23, 0.07)"}
                      strokeDasharray={i === 0 ? undefined : "3 4"}
                    />
                    <text
                      x={pad.left - 8}
                      y={y + 3.5}
                      textAnchor="end"
                      className="fill-stone-400 font-mono text-[10px]"
                    >
                      {formatNumber(Math.round(tick))}
                    </text>
                  </g>
                );
              })}
            </g>

            {/* 悬停垂直参考线 */}
            {hovered && (
              <line
                x1={hovered.x}
                y1={pad.top}
                x2={hovered.x}
                y2={baselineY}
                stroke="rgba(15, 118, 110, 0.35)"
                strokeWidth="1.25"
                strokeDasharray="3 3"
              />
            )}

            {/* 模式 A：平滑面积折线图 */}
            {mode === "area" ? (
              <g>
                {areaPath && (
                  <path
                    d={areaPath}
                    fill={`url(#${gradId}-area)`}
                    opacity={ready ? 1 : 0}
                    className="transition-opacity duration-700"
                  />
                )}
                {linePath && (
                  <path
                    d={linePath}
                    fill="none"
                    stroke="#0f766e"
                    strokeWidth="2.4"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    opacity={ready ? 1 : 0}
                    className="transition-opacity duration-500"
                  />
                )}
                {/* 非零数据点（或在数据较少时显示全部点） */}
                {coords.map(({ point, x, y, index }) => {
                  const isHovered = hoverIdx === index;
                  const showDot = isHovered || (daily.length <= 15 && point.requests > 0);
                  if (!showDot) return null;
                  return (
                    <g key={point.date}>
                      {isHovered && <circle cx={x} cy={y} r={8} fill="rgba(15, 118, 110, 0.16)" />}
                      <circle
                        cx={x}
                        cy={y}
                        r={isHovered ? 4.5 : 3}
                        fill={point.failed > 0 && point.failed === point.requests ? "#dc2626" : "#0f766e"}
                        stroke="#fffdf8"
                        strokeWidth={isHovered ? 2.2 : 1.5}
                      />
                    </g>
                  );
                })}
              </g>
            ) : (
              /* 模式 B：堆叠柱状图（成功 + 失败） */
              <g>
                {coords.map(({ point, x, successH, failedH, index }) => {
                  const isHovered = hoverIdx === index;
                  const totalH = ready ? successH + failedH : 0;
                  const sH = ready ? successH : 0;
                  const fH = ready ? failedH : 0;
                  const rx = Math.min(5, barWidth / 2);
                  return (
                    <g key={point.date} opacity={hoverIdx !== null && !isHovered ? 0.52 : 1} className="transition-opacity duration-150">
                      {totalH > 0 ? (
                        <>
                          {sH > 0 && (
                            <rect
                              x={x - barWidth / 2}
                              y={baselineY - sH}
                              width={barWidth}
                              height={Math.max(2, sH)}
                              rx={fH > 0 ? 0 : rx}
                              fill={`url(#${gradId}-bar)`}
                              className="transition-all duration-500 ease-[cubic-bezier(0.22,1,0.36,1)]"
                            />
                          )}
                          {fH > 0 && (
                            <rect
                              x={x - barWidth / 2}
                              y={baselineY - sH - fH}
                              width={barWidth}
                              height={Math.max(2, fH)}
                              rx={rx}
                              fill="#e11d48"
                              className="transition-all duration-500 ease-[cubic-bezier(0.22,1,0.36,1)]"
                            />
                          )}
                        </>
                      ) : (
                        <rect
                          x={x - barWidth / 2}
                          y={baselineY - 2}
                          width={barWidth}
                          height={2}
                          rx={1}
                          fill="rgba(28, 25, 23, 0.08)"
                        />
                      )}
                    </g>
                  );
                })}
              </g>
            )}

            {/* X 轴日期标签 */}
            <g aria-hidden="true">
              {coords.map(({ point, x, index }) => {
                const isFirst = index === 0;
                const isLast = index === coords.length - 1;
                if (!isFirst && !isLast) {
                  if (index % xLabelStep !== 0) return null;
                  if (coords.length - 1 - index < Math.max(1, Math.floor(xLabelStep * 0.6))) return null;
                }
                return (
                  <text
                    key={point.date}
                    x={x}
                    y={height - 8}
                    textAnchor={isFirst ? "start" : isLast ? "end" : "middle"}
                    className={`font-mono text-[10px] ${hoverIdx === index ? "fill-teal-800 font-semibold" : "fill-stone-400"}`}
                  >
                    {point.shortDate}
                  </text>
                );
              })}
            </g>

            {/* 透明交互命中区（支持鼠标悬停与键盘 Tab 聚焦） */}
            <g>
              {coords.map(({ point, x, index }) => {
                const hitW = plotW / Math.max(1, daily.length);
                return (
                  <rect
                    key={point.date}
                    x={Math.max(pad.left, x - hitW / 2)}
                    y={pad.top}
                    width={hitW}
                    height={plotH}
                    fill="transparent"
                    tabIndex={0}
                    role="button"
                    aria-label={`${point.date}：${point.requests} 次请求，成功 ${point.success} 次，消耗 ${formatCreditAmount(point.credits)} 积分`}
                    className="cursor-crosshair outline-none"
                    onMouseEnter={() => setHoverIdx(index)}
                    onFocus={() => setHoverIdx(index)}
                    onBlur={() => setHoverIdx(null)}
                  />
                );
              })}
            </g>
          </svg>
        </div>
      )}
    </section>
  );
}

/**
 * 顶部精简状态徽章（供工作台页面快速展示额度提醒）
 */
export function CreditStatusPill({ left, total }: { left: number; total: number }) {
  if (left < 0) {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full border border-rose-600/20 bg-rose-50 px-2.5 py-1 text-[11px] font-medium text-rose-700">
        <Wallet className="size-3.5" aria-hidden="true" />
        余额已透支
      </span>
    );
  }
  const pct = total > 0 ? (left / total) * 100 : 0;
  if (total > 0 && pct <= 15) {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-600/20 bg-amber-50 px-2.5 py-1 text-[11px] font-medium text-amber-800">
        <Coins className="size-3.5" aria-hidden="true" />
        余量偏低（{pct.toFixed(0)}%）
      </span>
    );
  }
  return null;
}
