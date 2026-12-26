"use client";

import { useEffect, useRef, useState } from "react";

/**
 * 数值平滑递增动效：SSR 首屏即输出真实终值，客户端在非 reduced-motion 环境下从 0 柔和过渡到目标值。
 */
export function AnimatedCounter({
  value,
  suffix = "",
  compact = false,
  decimals = 0,
}: {
  value: number;
  suffix?: string;
  compact?: boolean;
  decimals?: number;
}) {
  const [display, setDisplay] = useState(value);
  const prevValue = useRef<number | null>(null);

  useEffect(() => {
    if (typeof window === "undefined") return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setDisplay(value);
      prevValue.current = value;
      return;
    }

    const from = prevValue.current ?? 0;
    prevValue.current = value;
    if (from === value) {
      setDisplay(value);
      return;
    }

    const duration = 680;
    const start = performance.now();
    let raf = 0;

    const step = (now: number) => {
      const t = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      setDisplay(from + (value - from) * eased);
      if (t < 1) {
        raf = requestAnimationFrame(step);
      } else {
        setDisplay(value);
      }
    };

    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [value]);

  const formatted = compact
    ? new Intl.NumberFormat("en-US", {
        notation: Math.abs(display) >= 10000 ? "compact" : "standard",
        maximumFractionDigits: decimals || 1,
      }).format(decimals === 0 ? Math.round(display) : display)
    : new Intl.NumberFormat("en-US", {
        minimumFractionDigits: decimals,
        maximumFractionDigits: decimals,
      }).format(decimals === 0 ? Math.round(display) : display);

  return (
    <span className="tabular-nums">
      {formatted}
      {suffix}
    </span>
  );
}

/**
 * 路由成功率环形指示器：挂载时以顺滑缓动展开进度弧。
 */
export function SuccessRateRing({ rate }: { rate: number | null }) {
  const pct = rate == null ? 0 : Math.max(0, Math.min(100, rate));
  const [animatedPct, setAnimatedPct] = useState(pct);

  useEffect(() => {
    if (typeof window === "undefined") return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setAnimatedPct(pct);
      return;
    }
    setAnimatedPct(0);
    const id = requestAnimationFrame(() => setAnimatedPct(pct));
    return () => cancelAnimationFrame(id);
  }, [pct]);

  const r = 17;
  const circumference = 2 * Math.PI * r;
  const dashOffset = circumference - (animatedPct / 100) * circumference;

  return (
    <svg width="42" height="42" viewBox="0 0 42 42" aria-hidden className="shrink-0 -rotate-90">
      <circle cx="21" cy="21" r={r} fill="none" stroke="rgba(28, 25, 23, 0.08)" strokeWidth="3.5" />
      <circle
        cx="21"
        cy="21"
        r={r}
        fill="none"
        stroke={rate == null ? "#a8a29e" : rate >= 98 ? "#0f766e" : rate >= 90 ? "#d97706" : "#dc2626"}
        strokeWidth="3.5"
        strokeLinecap="round"
        strokeDasharray={circumference}
        strokeDashoffset={dashOffset}
        style={{ transition: "stroke-dashoffset 820ms cubic-bezier(0.22, 1, 0.36, 1)" }}
      />
    </svg>
  );
}
