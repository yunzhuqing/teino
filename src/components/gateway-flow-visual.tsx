"use client";

import { useState } from "react";

export interface FlowProviderLane {
  name: string;
  requests?: number;
  share?: number;
}

const PROTOCOLS = [
  { id: "chat", label: "OpenAI Chat", path: "/v1/chat", y: 44, tone: "#2dd4bf" },
  { id: "responses", label: "Responses", path: "/v1/responses", y: 102, tone: "#14b8a6" },
  { id: "anthropic", label: "Anthropic", path: "/v1/messages", y: 160, tone: "#f59e0b" },
  { id: "gemini", label: "Gemini / Img", path: "/v1beta · img", y: 218, tone: "#38bdf8" },
] as const;

const DEFAULT_UPSTREAMS: FlowProviderLane[] = [
  { name: "Primary Pool", share: 62 },
  { name: "Weighted Tier", share: 28 },
  { name: "Failover Edge", share: 10 },
];

const UPSTREAM_Y = [66, 131, 196] as const;

export function GatewayFlowVisual({
  providers,
  totalRequests,
  successRate,
  avgLatency,
  mode = "dashboard",
}: {
  providers?: FlowProviderLane[];
  totalRequests?: number;
  successRate?: number | null;
  avgLatency?: number | null;
  mode?: "dashboard" | "landing";
}) {
  const [activeProtocol, setActiveProtocol] = useState<string | null>(null);
  const [activeUpstream, setActiveUpstream] = useState<number | null>(null);

  const lanes: FlowProviderLane[] =
    providers && providers.length > 0
      ? providers.slice(0, 3)
      : DEFAULT_UPSTREAMS;

  const isLive = Boolean(providers && providers.length > 0);
  const selectedProtocol = PROTOCOLS.find((p) => p.id === activeProtocol);
  const selectedLane = activeUpstream !== null ? lanes[activeUpstream] : null;

  const telemetryLine = selectedProtocol
    ? `INGRESS ${selectedProtocol.path} → IR NORMALIZE → PRIORITY ROUTER`
    : selectedLane
      ? `UPSTREAM ${selectedLane.name}${selectedLane.share !== undefined ? ` · ${selectedLane.share}% TRAFFIC SHARE` : ""}`
      : isLive
        ? `LIVE ROUTER · ${totalRequests ?? 0} REQ/24H${successRate != null ? ` · ${successRate}% OK` : ""}${avgLatency ? ` · ${avgLatency}ms` : ""}`
        : "MULTI-PROTOCOL IR · TAG FILTER · PRIORITY & WEIGHTED FAILOVER";

  return (
    <div className="relative w-full min-w-0 overflow-hidden rounded-2xl border border-teal-950/20 bg-[#111c1b] p-4 text-stone-100 shadow-[0_24px_56px_-24px_rgba(12,24,23,0.75),inset_0_1px_0_rgba(255,255,255,0.08)] sm:p-5">
      {/* 柔和的翡翠青与暖琥珀环境底光 */}
      <div
        aria-hidden
        className="pointer-events-none absolute -top-20 -left-16 size-56 rounded-full bg-teal-500/20 blur-3xl"
      />
      <div
        aria-hidden
        className="pointer-events-none absolute -right-14 -bottom-20 size-52 rounded-full bg-amber-500/15 blur-3xl"
      />

      {/* 顶部实时状态栏 */}
      <div className="relative mb-3 flex items-center justify-between gap-2 border-b border-white/8 pb-2.5">
        <div className="flex min-w-0 items-center gap-2">
          <span className="inline-flex size-2 shrink-0 rounded-full bg-emerald-400 shadow-[0_0_10px_#34d399]" />
          <span className="truncate font-mono text-[11px] font-medium tracking-wider text-teal-200/90 uppercase">
            {mode === "landing" ? "RAREWING ROUTING ENGINE" : "LIVE TOPOLOGY"}
          </span>
        </div>
        <span className="shrink-0 rounded-md border border-white/10 bg-white/[0.04] px-2 py-0.5 font-mono text-[10px] text-stone-300">
          {isLive ? `${lanes.length} ACTIVE UPSTREAMS` : "AUTO FAILOVER"}
        </span>
      </div>

      {/* SVG 交互式动态路由拓扑图 */}
      <div className="relative w-full min-w-0">
        <svg
          viewBox="0 0 540 262"
          className="block h-auto w-full select-none"
          role="img"
          aria-label="Rarewing AI Gateway 多协议路由与故障转移实时拓扑图"
        >
          <defs>
            <linearGradient id="jadeLane" x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stopColor="#14b8a6" stopOpacity="0.18" />
              <stop offset="50%" stopColor="#2dd4bf" stopOpacity="0.95" />
              <stop offset="100%" stopColor="#14b8a6" stopOpacity="0.3" />
            </linearGradient>
            <linearGradient id="copperLane" x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stopColor="#d97706" stopOpacity="0.2" />
              <stop offset="50%" stopColor="#fbbf24" stopOpacity="0.95" />
              <stop offset="100%" stopColor="#f59e0b" stopOpacity="0.35" />
            </linearGradient>
            <radialGradient id="coreGlow" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="#14b8a6" stopOpacity="0.45" />
              <stop offset="65%" stopColor="#0f766e" stopOpacity="0.12" />
              <stop offset="100%" stopColor="#0f766e" stopOpacity="0" />
            </radialGradient>
          </defs>

          {/* 左侧协议 -> 核心路由 贝塞尔流线 */}
          {PROTOCOLS.map((proto, idx) => {
            const pathD = `M 142 ${proto.y} C 194 ${proto.y}, 202 131, 240 131`;
            const isHighlighted = activeProtocol === proto.id;
            const isDimmed = activeProtocol !== null && !isHighlighted;
            return (
              <g key={proto.id} style={{ opacity: isDimmed ? 0.25 : 1, transition: "opacity 220ms ease" }}>
                <path
                  d={pathD}
                  fill="none"
                  stroke="rgba(255,255,255,0.11)"
                  strokeWidth={isHighlighted ? 2 : 1.35}
                />
                <path
                  d={pathD}
                  fill="none"
                  stroke={proto.id === "anthropic" ? "url(#copperLane)" : "url(#jadeLane)"}
                  strokeWidth={isHighlighted ? 2.6 : 1.9}
                  strokeLinecap="round"
                  className={idx % 2 === 0 ? "flow-pulse" : "flow-pulse-slow"}
                  style={{ animationDelay: `${idx * -0.75}s` }}
                />
              </g>
            );
          })}

          {/* 核心路由 -> 右侧上游供应商 贝塞尔流线 */}
          {lanes.map((lane, idx) => {
            const targetY = UPSTREAM_Y[idx] ?? 131;
            const pathD = `M 300 131 C 344 131, 352 ${targetY}, 396 ${targetY}`;
            const isHighlighted = activeUpstream === idx;
            const isDimmed = activeUpstream !== null && !isHighlighted;
            return (
              <g key={`${lane.name}-${idx}`} style={{ opacity: isDimmed ? 0.25 : 1, transition: "opacity 220ms ease" }}>
                <path
                  d={pathD}
                  fill="none"
                  stroke="rgba(255,255,255,0.11)"
                  strokeWidth={isHighlighted ? 2 : 1.35}
                />
                <path
                  d={pathD}
                  fill="none"
                  stroke={idx === 1 ? "url(#copperLane)" : "url(#jadeLane)"}
                  strokeWidth={isHighlighted ? 2.6 : 1.9}
                  strokeLinecap="round"
                  className={idx === 0 ? "flow-pulse" : "flow-pulse-slow"}
                  style={{ animationDelay: `${idx * -0.9 - 0.35}s` }}
                />
              </g>
            );
          })}

          {/* 左侧协议入口节点 */}
          {PROTOCOLS.map((proto) => {
            const selected = activeProtocol === proto.id;
            return (
              <g
                key={proto.id}
                transform={`translate(10, ${proto.y - 19})`}
                className="cursor-pointer"
                onMouseEnter={() => setActiveProtocol(proto.id)}
                onMouseLeave={() => setActiveProtocol(null)}
                onFocus={() => setActiveProtocol(proto.id)}
                onBlur={() => setActiveProtocol(null)}
                tabIndex={0}
                role="button"
                aria-label={`${proto.label} ${proto.path}`}
              >
                <rect
                  width="132"
                  height="38"
                  rx="10"
                  fill={selected ? "rgba(20, 184, 166, 0.16)" : "rgba(255, 255, 255, 0.045)"}
                  stroke={selected ? "rgba(45, 212, 191, 0.72)" : "rgba(255, 255, 255, 0.11)"}
                  strokeWidth="1"
                />
                <circle cx="15" cy="19" r="3.5" fill={proto.tone} />
                <text x="26" y="16" fill="#f5f5f4" fontSize="11" fontWeight="600" fontFamily="var(--font-display)">
                  {proto.label}
                </text>
                <text x="26" y="29" fill="#a8a29e" fontSize="9.2" fontFamily="var(--font-mono)">
                  {proto.path}
                </text>
              </g>
            );
          })}

          {/* 中央核心路由引擎 */}
          <g transform="translate(270, 131)">
            <circle r="54" fill="url(#coreGlow)" className="core-breathe" />
            <circle r="38" fill="none" stroke="rgba(45, 212, 191, 0.22)" strokeWidth="1" className="flow-track" />
            <circle r="30" fill="#132927" stroke="rgba(45, 212, 191, 0.58)" strokeWidth="1.4" />
            <text y="-4" textAnchor="middle" fill="#ccfbf1" fontSize="8.2" fontWeight="700" letterSpacing="0.5" fontFamily="var(--font-display)">
              RAREWING
            </text>
            <text y="10" textAnchor="middle" fill="#f59e0b" fontSize="8" fontWeight="600" letterSpacing="0.9" fontFamily="var(--font-mono)">
              IR CORE
            </text>
          </g>

          {/* 右侧上游供应商节点 */}
          {lanes.map((lane, idx) => {
            const y = UPSTREAM_Y[idx] ?? 131;
            const selected = activeUpstream === idx;
            const label = lane.name.length > 14 ? `${lane.name.slice(0, 13)}…` : lane.name;
            const badge = lane.share !== undefined ? `${lane.share}%` : `P${idx + 1}`;
            return (
              <g
                key={`${lane.name}-${idx}`}
                transform={`translate(396, ${y - 22})`}
                className="cursor-pointer"
                onMouseEnter={() => setActiveUpstream(idx)}
                onMouseLeave={() => setActiveUpstream(null)}
                onFocus={() => setActiveUpstream(idx)}
                onBlur={() => setActiveUpstream(null)}
                tabIndex={0}
                role="button"
                aria-label={`${lane.name} ${badge}`}
              >
                <rect
                  width="134"
                  height="44"
                  rx="11"
                  fill={selected ? "rgba(245, 158, 11, 0.14)" : "rgba(255, 255, 255, 0.045)"}
                  stroke={selected ? "rgba(251, 191, 36, 0.65)" : "rgba(255, 255, 255, 0.11)"}
                  strokeWidth="1"
                />
                <text x="12" y="19" fill="#f5f5f4" fontSize="11" fontWeight="600" fontFamily="var(--font-display)">
                  {label}
                </text>
                <text x="12" y="33" fill="#a8a29e" fontSize="9.2" fontFamily="var(--font-mono)">
                  {isLive ? `${lane.requests ?? 0} req` : idx === 0 ? "priority 100" : idx === 1 ? "weighted" : "backup"}
                </text>
                <rect x="92" y="13" width="32" height="18" rx="6" fill={idx === 1 ? "rgba(245,158,11,0.16)" : "rgba(45,212,191,0.15)"} />
                <text x="108" y="25" textAnchor="middle" fill={idx === 1 ? "#fcd34d" : "#5eead4"} fontSize="9.5" fontWeight="600" fontFamily="var(--font-mono)">
                  {badge}
                </text>
              </g>
            );
          })}
        </svg>
      </div>

      {/* 底部实时路由遥测读数 */}
      <div className="relative mt-2.5 flex min-w-0 items-center justify-between gap-2 rounded-xl border border-white/8 bg-black/25 px-3 py-2 font-mono text-[10.5px] text-stone-300">
        <span className="min-w-0 flex-1 truncate">{telemetryLine}</span>
        <span className="shrink-0 text-teal-300/80">HOVER NODE</span>
      </div>
    </div>
  );
}
