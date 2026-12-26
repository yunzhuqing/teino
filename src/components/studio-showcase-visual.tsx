"use client";

import { useEffect, useState } from "react";
import { Bot, Clapperboard, ImagePlus, LayoutTemplate, Network, Pause, Play, Table2, type LucideIcon } from "lucide-react";
import type { FlowProviderLane } from "./gateway-flow-visual";

export type StudioTabId = "gateway" | "images" | "videos" | "pages" | "sheets" | "agents";

interface TabDef {
  id: StudioTabId;
  label: string;
  tag: string;
  telemetry: string;
  icon: LucideIcon;
}

const TABS: readonly TabDef[] = [
  {
    id: "gateway",
    label: "AI 网关",
    tag: "ROUTING",
    telemetry: "MULTI-PROTOCOL IR · TAG FILTER · PRIORITY & WEIGHTED FAILOVER",
    icon: Network,
  },
  {
    id: "images",
    label: "图片创作",
    tag: "LIVE STUDIO",
    telemetry: "TEXT & REF IMAGE → 13 ASPECT RATIOS · 1K–8K · MULTI-UPSTREAM",
    icon: ImagePlus,
  },
  {
    id: "videos",
    label: "视频生成",
    tag: "CINEMA",
    telemetry: "STORYBOARD & MOTION CURVE → 24FPS · 1080P · KEYFRAME SYNTHESIS",
    icon: Clapperboard,
  },
  {
    id: "pages",
    label: "页面生成",
    tag: "WEB UI",
    telemetry: "PROMPT → DESIGN TOKENS → RESPONSIVE INTERACTIVE WEB PAGE",
    icon: LayoutTemplate,
  },
  {
    id: "sheets",
    label: "表格生成",
    tag: "DATA GRID",
    telemetry: "STRUCTURED TABLES · FORMULAS (=SUM / =GROWTH) · INSTANT CHARTS",
    icon: Table2,
  },
  {
    id: "agents",
    label: "Agent",
    tag: "AUTONOMOUS",
    telemetry: "GOAL PLANNER → TOOL EXECUTION (SEARCH · CODE · API) → DELIVERY",
    icon: Bot,
  },
];

const PROTOCOLS = [
  { id: "chat", label: "OpenAI Chat", path: "/v1/chat", y: 40, tone: "#2dd4bf" },
  { id: "responses", label: "Responses", path: "/v1/responses", y: 95, tone: "#14b8a6" },
  { id: "anthropic", label: "Anthropic", path: "/v1/messages", y: 150, tone: "#f59e0b" },
  { id: "gemini", label: "Gemini / Img", path: "/v1beta · img", y: 205, tone: "#38bdf8" },
] as const;

const DEFAULT_UPSTREAMS: FlowProviderLane[] = [
  { name: "Primary Pool", share: 62 },
  { name: "Weighted Tier", share: 28 },
  { name: "Failover Edge", share: 10 },
];

const UPSTREAM_Y = [60, 122, 184] as const;

export function StudioShowcaseVisual({
  defaultTab = "gateway",
  autoCycle = true,
  providers,
  totalRequests,
  successRate,
  avgLatency,
}: {
  defaultTab?: StudioTabId;
  autoCycle?: boolean;
  providers?: FlowProviderLane[];
  totalRequests?: number;
  successRate?: number | null;
  avgLatency?: number | null;
}) {
  const [activeTab, setActiveTab] = useState<StudioTabId>(defaultTab);
  const [paused, setPaused] = useState(!autoCycle);
  const [hoveredProtocol, setHoveredProtocol] = useState<string | null>(null);
  const [hoveredUpstream, setHoveredUpstream] = useState<number | null>(null);

  useEffect(() => {
    if (paused) return;
    if (typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const timer = setInterval(() => {
      setActiveTab((prev) => {
        const idx = TABS.findIndex((t) => t.id === prev);
        return TABS[(idx + 1) % TABS.length].id;
      });
    }, 4800);
    return () => clearInterval(timer);
  }, [paused]);

  const currentTab = TABS.find((t) => t.id === activeTab) ?? TABS[0];
  const lanes = providers && providers.length > 0 ? providers.slice(0, 3) : DEFAULT_UPSTREAMS;
  const isLive = Boolean(providers && providers.length > 0);

  let telemetry = currentTab.telemetry;
  if (activeTab === "gateway") {
    const proto = PROTOCOLS.find((p) => p.id === hoveredProtocol);
    const lane = hoveredUpstream !== null ? lanes[hoveredUpstream] : null;
    if (proto) {
      telemetry = `INGRESS ${proto.path} → IR NORMALIZE → PRIORITY ROUTER`;
    } else if (lane) {
      telemetry = `UPSTREAM ${lane.name}${lane.share !== undefined ? ` · ${lane.share}% TRAFFIC SHARE` : ""}`;
    } else if (isLive) {
      telemetry = `LIVE ROUTER · ${totalRequests ?? 0} REQ/24H${successRate != null ? ` · ${successRate}% OK` : ""}${avgLatency ? ` · ${avgLatency}ms` : ""}`;
    }
  }

  return (
    <div className="relative w-full min-w-0 overflow-hidden rounded-2xl border border-teal-950/20 bg-[#111c1b] p-4 text-stone-100 shadow-[0_24px_56px_-24px_rgba(12,24,23,0.75),inset_0_1px_0_rgba(255,255,255,0.08)] sm:p-5">
      {/* 柔和的翡翠青与暖琥珀底光 */}
      <div aria-hidden className="pointer-events-none absolute -top-24 -left-16 size-60 rounded-full bg-teal-500/20 blur-3xl" />
      <div aria-hidden className="pointer-events-none absolute -right-14 -bottom-24 size-56 rounded-full bg-amber-500/15 blur-3xl" />

      {/* 顶部模式切换栏：6 大能力一键预览 */}
      <div className="relative mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-white/8 pb-3">
        <div role="tablist" aria-label="Rarewing 平台能力演示" className="flex min-w-0 flex-wrap items-center gap-1">
          {TABS.map(({ id, label, icon: Icon }) => {
            const active = id === activeTab;
            return (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => {
                  setActiveTab(id);
                  setPaused(true);
                }}
                className={`inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[11.5px] font-medium transition duration-200 outline-none focus-visible:ring-2 focus-visible:ring-teal-400/70 ${
                  active
                    ? "bg-teal-500/22 text-teal-100 ring-1 ring-teal-400/45 shadow-[0_0_16px_-4px_rgba(45,212,191,0.45)]"
                    : "text-stone-400 hover:bg-white/[0.06] hover:text-stone-100"
                }`}
              >
                <Icon className={`size-3.5 shrink-0 ${active ? "text-amber-300" : "text-stone-400"}`} />
                <span>{label}</span>
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={() => setPaused((p) => !p)}
          aria-label={paused ? "继续自动轮播演示" : "暂停自动轮播演示"}
          title={paused ? "自动轮播" : "暂停轮播"}
          className="inline-flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-white/10 bg-white/[0.04] text-stone-300 transition hover:border-teal-400/40 hover:text-teal-200"
        >
          {paused ? <Play className="size-3" /> : <Pause className="size-3" />}
        </button>
      </div>

      {/* 主舞台：固定纵横比 SVG，切换零抖动 */}
      <div key={activeTab} className="stage-enter relative w-full min-w-0">
        {activeTab === "gateway" ? (
          <GatewayScene
            lanes={lanes}
            isLive={isLive}
            hoveredProtocol={hoveredProtocol}
            hoveredUpstream={hoveredUpstream}
            onHoverProtocol={setHoveredProtocol}
            onHoverUpstream={setHoveredUpstream}
          />
        ) : null}
        {activeTab === "images" ? <ImagesScene /> : null}
        {activeTab === "videos" ? <VideosScene /> : null}
        {activeTab === "pages" ? <PagesScene /> : null}
        {activeTab === "sheets" ? <SheetsScene /> : null}
        {activeTab === "agents" ? <AgentsScene /> : null}
      </div>

      {/* 底部遥测栏 */}
      <div className="relative mt-2.5 flex min-w-0 items-center justify-between gap-2 rounded-xl border border-white/8 bg-black/25 px-3 py-2 font-mono text-[10.5px] text-stone-300">
        <span className="min-w-0 flex-1 truncate">{telemetry}</span>
        <span className="shrink-0 rounded bg-teal-500/15 px-1.5 py-0.5 text-[9.5px] text-teal-200">{currentTab.tag}</span>
      </div>
    </div>
  );
}

function GatewayScene({
  lanes,
  isLive,
  hoveredProtocol,
  hoveredUpstream,
  onHoverProtocol,
  onHoverUpstream,
}: {
  lanes: FlowProviderLane[];
  isLive: boolean;
  hoveredProtocol: string | null;
  hoveredUpstream: number | null;
  onHoverProtocol: (id: string | null) => void;
  onHoverUpstream: (idx: number | null) => void;
}) {
  return (
    <svg viewBox="0 0 540 246" className="block h-auto w-full select-none" role="img" aria-label="多协议 AI 网关实时路由拓扑">
      <defs>
        <linearGradient id="stJade" x1="0%" y1="0%" x2="100%" y2="0%">
          <stop offset="0%" stopColor="#14b8a6" stopOpacity="0.18" />
          <stop offset="50%" stopColor="#2dd4bf" stopOpacity="0.95" />
          <stop offset="100%" stopColor="#14b8a6" stopOpacity="0.3" />
        </linearGradient>
        <linearGradient id="stCopper" x1="0%" y1="0%" x2="100%" y2="0%">
          <stop offset="0%" stopColor="#d97706" stopOpacity="0.2" />
          <stop offset="50%" stopColor="#fbbf24" stopOpacity="0.95" />
          <stop offset="100%" stopColor="#f59e0b" stopOpacity="0.35" />
        </linearGradient>
        <radialGradient id="stCore" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#14b8a6" stopOpacity="0.45" />
          <stop offset="65%" stopColor="#0f766e" stopOpacity="0.12" />
          <stop offset="100%" stopColor="#0f766e" stopOpacity="0" />
        </radialGradient>
      </defs>

      {PROTOCOLS.map((proto, idx) => {
        const pathD = `M 142 ${proto.y} C 194 ${proto.y}, 202 122, 240 122`;
        const hi = hoveredProtocol === proto.id;
        const dim = hoveredProtocol !== null && !hi;
        return (
          <g key={proto.id} style={{ opacity: dim ? 0.25 : 1, transition: "opacity 200ms ease" }}>
            <path d={pathD} fill="none" stroke="rgba(255,255,255,0.11)" strokeWidth={hi ? 2 : 1.3} />
            <path
              d={pathD}
              fill="none"
              stroke={proto.id === "anthropic" ? "url(#stCopper)" : "url(#stJade)"}
              strokeWidth={hi ? 2.5 : 1.85}
              strokeLinecap="round"
              className={idx % 2 === 0 ? "flow-pulse" : "flow-pulse-slow"}
              style={{ animationDelay: `${idx * -0.75}s` }}
            />
          </g>
        );
      })}

      {lanes.map((lane, idx) => {
        const y = UPSTREAM_Y[idx] ?? 122;
        const pathD = `M 300 122 C 344 122, 352 ${y}, 396 ${y}`;
        const hi = hoveredUpstream === idx;
        const dim = hoveredUpstream !== null && !hi;
        return (
          <g key={`${lane.name}-${idx}`} style={{ opacity: dim ? 0.25 : 1, transition: "opacity 200ms ease" }}>
            <path d={pathD} fill="none" stroke="rgba(255,255,255,0.11)" strokeWidth={hi ? 2 : 1.3} />
            <path
              d={pathD}
              fill="none"
              stroke={idx === 1 ? "url(#stCopper)" : "url(#stJade)"}
              strokeWidth={hi ? 2.5 : 1.85}
              strokeLinecap="round"
              className={idx === 0 ? "flow-pulse" : "flow-pulse-slow"}
              style={{ animationDelay: `${idx * -0.85 - 0.3}s` }}
            />
          </g>
        );
      })}

      {PROTOCOLS.map((proto) => {
        const selected = hoveredProtocol === proto.id;
        return (
          <g
            key={proto.id}
            transform={`translate(10, ${proto.y - 18})`}
            className="cursor-pointer"
            onMouseEnter={() => onHoverProtocol(proto.id)}
            onMouseLeave={() => onHoverProtocol(null)}
            onFocus={() => onHoverProtocol(proto.id)}
            onBlur={() => onHoverProtocol(null)}
            tabIndex={0}
            role="button"
            aria-label={`${proto.label} ${proto.path}`}
          >
            <rect
              width="132"
              height="36"
              rx="10"
              fill={selected ? "rgba(20,184,166,0.16)" : "rgba(255,255,255,0.045)"}
              stroke={selected ? "rgba(45,212,191,0.72)" : "rgba(255,255,255,0.11)"}
              strokeWidth="1"
            />
            <circle cx="15" cy="18" r="3.5" fill={proto.tone} />
            <text x="26" y="15" fill="#f5f5f4" fontSize="10.8" fontWeight="600" fontFamily="var(--font-display)">
              {proto.label}
            </text>
            <text x="26" y="28" fill="#a8a29e" fontSize="9" fontFamily="var(--font-mono)">
              {proto.path}
            </text>
          </g>
        );
      })}

      <g transform="translate(270, 122)">
        <circle r="52" fill="url(#stCore)" className="core-breathe" />
        <circle r="37" fill="none" stroke="rgba(45,212,191,0.22)" strokeWidth="1" className="flow-track" />
        <circle r="29" fill="#132927" stroke="rgba(45,212,191,0.58)" strokeWidth="1.4" />
        <text y="-4" textAnchor="middle" fill="#ccfbf1" fontSize="8" fontWeight="700" letterSpacing="0.45" fontFamily="var(--font-display)">
          RAREWING
        </text>
        <text y="10" textAnchor="middle" fill="#f59e0b" fontSize="8" fontWeight="600" letterSpacing="0.9" fontFamily="var(--font-mono)">
          CORE
        </text>
      </g>

      {lanes.map((lane, idx) => {
        const y = UPSTREAM_Y[idx] ?? 122;
        const selected = hoveredUpstream === idx;
        const label = lane.name.length > 14 ? `${lane.name.slice(0, 13)}…` : lane.name;
        const badge = lane.share !== undefined ? `${lane.share}%` : `P${idx + 1}`;
        return (
          <g
            key={`${lane.name}-${idx}`}
            transform={`translate(396, ${y - 21})`}
            className="cursor-pointer"
            onMouseEnter={() => onHoverUpstream(idx)}
            onMouseLeave={() => onHoverUpstream(null)}
            onFocus={() => onHoverUpstream(idx)}
            onBlur={() => onHoverUpstream(null)}
            tabIndex={0}
            role="button"
            aria-label={`${lane.name} ${badge}`}
          >
            <rect
              width="134"
              height="42"
              rx="11"
              fill={selected ? "rgba(245,158,11,0.14)" : "rgba(255,255,255,0.045)"}
              stroke={selected ? "rgba(251,191,36,0.65)" : "rgba(255,255,255,0.11)"}
              strokeWidth="1"
            />
            <text x="12" y="18" fill="#f5f5f4" fontSize="10.8" fontWeight="600" fontFamily="var(--font-display)">
              {label}
            </text>
            <text x="12" y="32" fill="#a8a29e" fontSize="9" fontFamily="var(--font-mono)">
              {isLive ? `${lane.requests ?? 0} req` : idx === 0 ? "priority 100" : idx === 1 ? "weighted" : "backup"}
            </text>
            <rect x="92" y="12" width="32" height="18" rx="6" fill={idx === 1 ? "rgba(245,158,11,0.16)" : "rgba(45,212,191,0.15)"} />
            <text x="108" y="24" textAnchor="middle" fill={idx === 1 ? "#fcd34d" : "#5eead4"} fontSize="9.5" fontWeight="600" fontFamily="var(--font-mono)">
              {badge}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

function ImagesScene() {
  return (
    <svg viewBox="0 0 540 246" className="block h-auto w-full select-none" role="img" aria-label="AI 图片创作与局部编辑动画演示">
      <defs>
        <linearGradient id="imgCard1" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#0f766e" />
          <stop offset="55%" stopColor="#115e59" />
          <stop offset="100%" stopColor="#1e293b" />
        </linearGradient>
        <linearGradient id="imgCard2" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#d97706" stopOpacity="0.88" />
          <stop offset="55%" stopColor="#0f766e" stopOpacity="0.92" />
          <stop offset="100%" stopColor="#0c1918" />
        </linearGradient>
        <linearGradient id="scanLight" x1="0%" y1="0%" x2="100%" y2="0%">
          <stop offset="0%" stopColor="#2dd4bf" stopOpacity="0" />
          <stop offset="50%" stopColor="#5eead4" stopOpacity="0.38" />
          <stop offset="100%" stopColor="#2dd4bf" stopOpacity="0" />
        </linearGradient>
        <clipPath id="artClip">
          <rect x="276" y="24" width="244" height="198" rx="16" />
        </clipPath>
      </defs>

      {/* 左侧 Prompt 与参数控制卡 */}
      <rect x="14" y="24" width="222" height="198" rx="16" fill="rgba(255,255,255,0.04)" stroke="rgba(255,255,255,0.1)" />
      <text x="30" y="48" fill="#5eead4" fontSize="9.5" fontWeight="600" fontFamily="var(--font-mono)">
        PROMPT COMPOSER
      </text>
      <rect x="30" y="60" width="190" height="58" rx="10" fill="rgba(0,0,0,0.28)" stroke="rgba(255,255,255,0.08)" />
      <text x="42" y="81" fill="#f5f5f4" fontSize="11" fontFamily="var(--font-sans)">
        极简翡翠矿石建筑，晨光漫射
      </text>
      <text x="42" y="100" fill="#a8a29e" fontSize="10" fontFamily="var(--font-sans)">
        柔和胶片颗粒，建筑摄影构图
      </text>

      {/* 比例与分辨率参数标签 */}
      <rect x="30" y="132" width="54" height="24" rx="7" fill="rgba(45,212,191,0.15)" stroke="rgba(45,212,191,0.35)" />
      <text x="57" y="148" textAnchor="middle" fill="#99f6e4" fontSize="10" fontFamily="var(--font-mono)">
        4:5
      </text>
      <rect x="92" y="132" width="54" height="24" rx="7" fill="rgba(245,158,11,0.15)" stroke="rgba(245,158,11,0.35)" />
      <text x="119" y="148" textAnchor="middle" fill="#fcd34d" fontSize="10" fontFamily="var(--font-mono)">
        4K
      </text>
      <rect x="154" y="132" width="66" height="24" rx="7" fill="rgba(255,255,255,0.06)" />
      <text x="187" y="148" textAnchor="middle" fill="#d6d3d1" fontSize="9.5" fontFamily="var(--font-mono)">
        Edit Ready
      </text>

      {/* 生成按钮 */}
      <rect x="30" y="174" width="190" height="32" rx="10" fill="#0f766e" />
      <text x="125" y="194" textAnchor="middle" fill="#ffffff" fontSize="11" fontWeight="600" fontFamily="var(--font-display)">
        SYNTHESIZING 2 VARIANTS
      </text>

      {/* 连接光线 */}
      <path d="M 236 123 C 254 123, 258 123, 276 123" fill="none" stroke="rgba(45,212,191,0.28)" strokeWidth="1.5" />
      <path d="M 236 123 C 254 123, 258 123, 276 123" fill="none" stroke="#5eead4" strokeWidth="2.4" strokeLinecap="round" className="flow-pulse" />

      {/* 右侧画布渲染舞台 */}
      <g clipPath="url(#artClip)">
        <rect x="276" y="24" width="244" height="198" rx="16" fill="url(#imgCard2)" />
        {/* 建筑几何与晨光构图 */}
        <circle cx="458" cy="76" r="34" fill="#fbbf24" fillOpacity="0.82" className="core-breathe" />
        <path d="M 276 178 L 352 108 L 418 158 L 474 116 L 520 162 L 520 222 L 276 222 Z" fill="#0d2624" fillOpacity="0.85" />
        <rect x="312" y="88" width="66" height="98" rx="6" fill="url(#imgCard1)" stroke="rgba(255,255,255,0.2)" />
        <rect x="326" y="106" width="16" height="24" rx="2" fill="#fde68a" fillOpacity="0.7" />
        <rect x="350" y="106" width="16" height="24" rx="2" fill="#99f6e4" fillOpacity="0.55" />
        <rect x="326" y="140" width="40" height="30" rx="3" fill="rgba(255,255,255,0.12)" />
        {/* 渲染扫描光带 */}
        <rect x="276" y="24" width="110" height="198" fill="url(#scanLight)" className="scan-sweep" />
      </g>
      <rect x="276" y="24" width="244" height="198" rx="16" fill="none" stroke="rgba(255,255,255,0.16)" />
      <rect x="290" y="190" width="106" height="20" rx="6" fill="rgba(17,28,27,0.78)" />
      <text x="343" y="203" textAnchor="middle" fill="#ccfbf1" fontSize="9.2" fontFamily="var(--font-mono)">
        IMAGE · 2048×2560
      </text>
    </svg>
  );
}

function VideosScene() {
  return (
    <svg viewBox="0 0 540 246" className="block h-auto w-full select-none" role="img" aria-label="AI 视频生成与多轨时间线动画演示">
      <defs>
        <linearGradient id="vidFrame" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#134e4a" />
          <stop offset="60%" stopColor="#0f2928" />
          <stop offset="100%" stopColor="#291e14" />
        </linearGradient>
      </defs>

      {/* 上方 16:9 视频画幅预览 */}
      <rect x="22" y="14" width="496" height="126" rx="14" fill="url(#vidFrame)" stroke="rgba(255,255,255,0.14)" />
      <circle cx="395" cy="56" r="28" fill="#f59e0b" fillOpacity="0.32" className="core-breathe" />
      <path d="M 22 106 Q 150 68, 276 96 T 518 82 L 518 140 L 22 140 Z" fill="#0d9488" fillOpacity="0.28" />
      <path d="M 22 118 Q 190 88, 340 112 T 518 98" fill="none" stroke="#5eead4" strokeWidth="2" className="flow-pulse" />
      <rect x="36" y="26" width="96" height="20" rx="6" fill="rgba(0,0,0,0.45)" />
      <text x="84" y="39" textAnchor="middle" fill="#fcd34d" fontSize="9.5" fontFamily="var(--font-mono)">
        REC · 00:04:12
      </text>
      <rect x="424" y="26" width="80" height="20" rx="6" fill="rgba(45,212,191,0.18)" />
      <text x="464" y="39" textAnchor="middle" fill="#ccfbf1" fontSize="9.5" fontFamily="var(--font-mono)">
        24FPS · HD
      </text>

      {/* 下方故事板时间线轨道 */}
      <rect x="22" y="152" width="496" height="82" rx="12" fill="rgba(255,255,255,0.04)" stroke="rgba(255,255,255,0.1)" />
      <text x="36" y="170" fill="#a8a29e" fontSize="9" fontFamily="var(--font-mono)">
        VIDEO TRACK
      </text>
      <rect x="116" y="159" width="112" height="22" rx="6" fill="rgba(20,184,166,0.24)" stroke="rgba(45,212,191,0.45)" />
      <text x="172" y="173" textAnchor="middle" fill="#ccfbf1" fontSize="9.2" fontFamily="var(--font-mono)">
        Shot 01 · Dolly In
      </text>
      <rect x="234" y="159" width="132" height="22" rx="6" fill="rgba(245,158,11,0.22)" stroke="rgba(251,191,36,0.45)" />
      <text x="300" y="173" textAnchor="middle" fill="#fde68a" fontSize="9.2" fontFamily="var(--font-mono)">
        Shot 02 · Morph Pan
      </text>
      <rect x="372" y="159" width="130" height="22" rx="6" fill="rgba(56,189,248,0.2)" stroke="rgba(56,189,248,0.4)" />
      <text x="437" y="173" textAnchor="middle" fill="#bae6fd" fontSize="9.2" fontFamily="var(--font-mono)">
        Shot 03 · Resolve
      </text>

      <text x="36" y="205" fill="#a8a29e" fontSize="9" fontFamily="var(--font-mono)">
        MOTION KEY
      </text>
      <path d="M 118 206 C 175 186, 225 220, 290 196 C 345 178, 415 218, 496 196" fill="none" stroke="rgba(255,255,255,0.16)" strokeWidth="1.5" />
      <path d="M 118 206 C 175 186, 225 220, 290 196 C 345 178, 415 218, 496 196" fill="none" stroke="#f59e0b" strokeWidth="2.2" className="flow-pulse-slow" />

      {/* 滑动播放指针 */}
      <g className="playhead-glide">
        <line x1="126" y1="152" x2="126" y2="234" stroke="#fbbf24" strokeWidth="2" />
        <polygon points="121,152 131,152 126,159" fill="#fbbf24" />
      </g>
    </svg>
  );
}

function PagesScene() {
  return (
    <svg viewBox="0 0 540 246" className="block h-auto w-full select-none" role="img" aria-label="AI 页面生成实时组件拼装演示">
      {/* 浏览器窗口外壳 */}
      <rect x="24" y="16" width="492" height="214" rx="14" fill="rgba(255,255,255,0.04)" stroke="rgba(255,255,255,0.12)" />
      <line x1="24" y1="44" x2="516" y2="44" stroke="rgba(255,255,255,0.09)" />
      <circle cx="42" cy="30" r="4" fill="#f87171" fillOpacity="0.7" />
      <circle cx="56" cy="30" r="4" fill="#fbbf24" fillOpacity="0.7" />
      <circle cx="70" cy="30" r="4" fill="#34d399" fillOpacity="0.7" />
      <rect x="148" y="22" width="244" height="16" rx="6" fill="rgba(0,0,0,0.3)" />
      <text x="270" y="33" textAnchor="middle" fill="#a8a29e" fontSize="9" fontFamily="var(--font-mono)">
        rarewing.app / generated-landing
      </text>

      {/* Hero 区装配块 */}
      <g className="animate-rise" style={{ "--stagger": 0 } as React.CSSProperties}>
        <rect x="44" y="58" width="238" height="78" rx="10" fill="rgba(20,184,166,0.1)" stroke="rgba(45,212,191,0.3)" />
        <rect x="58" y="72" width="132" height="12" rx="4" fill="#ccfbf1" fillOpacity="0.88" />
        <rect x="58" y="91" width="192" height="7" rx="3" fill="rgba(255,255,255,0.28)" />
        <rect x="58" y="109" width="76" height="18" rx="6" fill="#0f766e" />
        <rect x="142" y="109" width="60" height="18" rx="6" fill="rgba(255,255,255,0.1)" />
      </g>

      {/* 右上角可视化组件块 */}
      <g className="animate-rise" style={{ "--stagger": 1 } as React.CSSProperties}>
        <rect x="296" y="58" width="200" height="78" rx="10" fill="rgba(245,158,11,0.1)" stroke="rgba(251,191,36,0.3)" />
        <path d="M 314 118 L 352 96 L 392 108 L 434 78 L 478 88" fill="none" stroke="#fbbf24" strokeWidth="2.2" className="flow-pulse" />
        <circle cx="434" cy="78" r="4" fill="#fbbf24" />
      </g>

      {/* 底部三列响应式卡片 */}
      {[0, 1, 2].map((i) => (
        <g key={i} className="animate-rise" style={{ "--stagger": i + 2 } as React.CSSProperties}>
          <rect x={44 + i * 154} y="150" width="142" height="64" rx="10" fill="rgba(255,255,255,0.05)" stroke="rgba(255,255,255,0.1)" />
          <rect x={58 + i * 154} y="164" width="24" height="24" rx="6" fill={i === 1 ? "rgba(245,158,11,0.2)" : "rgba(45,212,191,0.2)"} />
          <rect x={90 + i * 154} y="167" width="72" height="8" rx="3" fill="rgba(255,255,255,0.65)" />
          <rect x={90 + i * 154} y="180" width="54" height="6" rx="3" fill="rgba(255,255,255,0.25)" />
          <rect x={58 + i * 154} y="198" width="114" height="5" rx="2.5" fill="rgba(45,212,191,0.22)" />
        </g>
      ))}
    </svg>
  );
}

function SheetsScene() {
  const rows = [
    { name: "Q1 · 图像工坊", rev: "$48,200", growth: "+24%", w: 94 },
    { name: "Q2 · 模型路由", rev: "$67,900", growth: "+41%", w: 128 },
    { name: "Q3 · 页面与表格", rev: "$84,500", growth: "+29%", w: 152 },
    { name: "Q4 · Agent 自动化", rev: "$112,400", growth: "+56%", w: 174 },
  ];
  return (
    <svg viewBox="0 0 540 246" className="block h-auto w-full select-none" role="img" aria-label="AI 表格生成与公式可视化演示">
      {/* 公式栏 */}
      <rect x="20" y="16" width="500" height="32" rx="10" fill="rgba(255,255,255,0.05)" stroke="rgba(255,255,255,0.11)" />
      <rect x="30" y="23" width="38" height="18" rx="5" fill="rgba(45,212,191,0.2)" />
      <text x="49" y="35" textAnchor="middle" fill="#99f6e4" fontSize="9.5" fontWeight="600" fontFamily="var(--font-mono)">
        fx
      </text>
      <text x="80" y="35" fill="#fde68a" fontSize="10.5" fontFamily="var(--font-mono)">
        =SUM(B2:B5)  →  $313,000  ·  AVG GROWTH +37.5%
      </text>

      {/* 表头 */}
      <rect x="20" y="58" width="500" height="172" rx="12" fill="rgba(255,255,255,0.035)" stroke="rgba(255,255,255,0.1)" />
      <line x1="20" y1="86" x2="520" y2="86" stroke="rgba(255,255,255,0.1)" />
      <text x="36" y="76" fill="#a8a29e" fontSize="9.5" fontFamily="var(--font-mono)">
        SEGMENT
      </text>
      <text x="176" y="76" fill="#a8a29e" fontSize="9.5" fontFamily="var(--font-mono)">
        VOLUME
      </text>
      <text x="266" y="76" fill="#a8a29e" fontSize="9.5" fontFamily="var(--font-mono)">
        DELTA
      </text>
      <text x="334" y="76" fill="#a8a29e" fontSize="9.5" fontFamily="var(--font-mono)">
        DISTRIBUTION
      </text>

      {rows.map((row, idx) => {
        const y = 114 + idx * 32;
        return (
          <g key={row.name}>
            {idx > 0 ? <line x1="20" y1={y - 22} x2="520" y2={y - 22} stroke="rgba(255,255,255,0.06)" /> : null}
            {idx === 3 ? (
              <rect x="24" y={y - 19} width="492" height="28" rx="6" fill="rgba(45,212,191,0.09)" stroke="rgba(45,212,191,0.32)" />
            ) : null}
            <text x="36" y={y} fill="#f5f5f4" fontSize="10.8" fontFamily="var(--font-sans)">
              {row.name}
            </text>
            <text x="176" y={y} fill="#e7e5e4" fontSize="10.5" fontFamily="var(--font-mono)">
              {row.rev}
            </text>
            <text x="266" y={y} fill="#34d399" fontSize="10.2" fontWeight="600" fontFamily="var(--font-mono)">
              {row.growth}
            </text>
            <rect x="334" y={y - 9} width="172" height="8" rx="4" fill="rgba(255,255,255,0.07)" />
            <rect
              x="334"
              y={y - 9}
              width={row.w}
              height="8"
              rx="4"
              fill={idx === 3 ? "#f59e0b" : "#14b8a6"}
              className="animate-bar"
              style={{ "--stagger": idx } as React.CSSProperties}
            />
          </g>
        );
      })}
    </svg>
  );
}

function AgentsScene() {
  const tools = [
    { label: "Web Search", y: 58, tone: "#2dd4bf" },
    { label: "Code & SQL", y: 123, tone: "#f59e0b" },
    { label: "Image / Page", y: 188, tone: "#38bdf8" },
  ];
  return (
    <svg viewBox="0 0 540 246" className="block h-auto w-full select-none" role="img" aria-label="Agent 多步骤规划与工具执行流演示">
      {/* Goal -> Planner -> Tools -> Deliverable */}
      <path d="M 118 123 L 166 123" fill="none" stroke="rgba(255,255,255,0.16)" strokeWidth="1.5" />
      <path d="M 118 123 L 166 123" fill="none" stroke="#5eead4" strokeWidth="2.4" className="flow-pulse" />

      {tools.map((tool, idx) => {
        const leftPath = `M 254 123 C 282 123, 286 ${tool.y}, 314 ${tool.y}`;
        const rightPath = `M 418 ${tool.y} C 438 ${tool.y}, 442 123, 456 123`;
        return (
          <g key={tool.label}>
            <path d={leftPath} fill="none" stroke="rgba(255,255,255,0.13)" strokeWidth="1.3" />
            <path
              d={leftPath}
              fill="none"
              stroke={tool.tone}
              strokeWidth="2.2"
              strokeLinecap="round"
              className={idx === 1 ? "flow-pulse-slow" : "flow-pulse"}
              style={{ animationDelay: `${idx * -0.7}s` }}
            />
            <path d={rightPath} fill="none" stroke="rgba(255,255,255,0.13)" strokeWidth="1.3" />
            <path
              d={rightPath}
              fill="none"
              stroke={tool.tone}
              strokeWidth="2.2"
              strokeLinecap="round"
              className="flow-pulse"
              style={{ animationDelay: `${idx * -0.7 - 0.5}s` }}
            />
          </g>
        );
      })}

      {/* 节点 1：Goal */}
      <rect x="14" y="97" width="104" height="52" rx="12" fill="rgba(255,255,255,0.05)" stroke="rgba(255,255,255,0.14)" />
      <text x="66" y="119" textAnchor="middle" fill="#f5f5f4" fontSize="11" fontWeight="600" fontFamily="var(--font-display)">
        USER GOAL
      </text>
      <text x="66" y="135" textAnchor="middle" fill="#a8a29e" fontSize="9" fontFamily="var(--font-mono)">
        natural prompt
      </text>

      {/* 节点 2：Agent Planner */}
      <g>
        <circle cx="210" cy="123" r="46" fill="rgba(20,184,166,0.14)" className="core-breathe" />
        <rect x="166" y="92" width="88" height="62" rx="14" fill="#132927" stroke="rgba(45,212,191,0.62)" strokeWidth="1.4" />
        <text x="210" y="118" textAnchor="middle" fill="#ccfbf1" fontSize="11" fontWeight="700" fontFamily="var(--font-display)">
          AGENT
        </text>
        <text x="210" y="134" textAnchor="middle" fill="#fbbf24" fontSize="8.8" fontFamily="var(--font-mono)">
          PLAN · LOOP
        </text>
      </g>

      {/* 节点 3：Tools */}
      {tools.map((tool) => (
        <g key={tool.label} transform={`translate(314, ${tool.y - 19})`}>
          <rect width="104" height="38" rx="10" fill="rgba(255,255,255,0.05)" stroke="rgba(255,255,255,0.12)" />
          <circle cx="14" cy="19" r="3.5" fill={tool.tone} />
          <text x="25" y="23" fill="#f5f5f4" fontSize="10.2" fontWeight="600" fontFamily="var(--font-display)">
            {tool.label}
          </text>
        </g>
      ))}

      {/* 节点 4：Deliverable */}
      <rect x="456" y="92" width="72" height="62" rx="12" fill="rgba(245,158,11,0.14)" stroke="rgba(251,191,36,0.55)" />
      <text x="492" y="118" textAnchor="middle" fill="#fef3c7" fontSize="10.5" fontWeight="700" fontFamily="var(--font-display)">
        OUTPUT
      </text>
      <text x="492" y="134" textAnchor="middle" fill="#5eead4" fontSize="8.8" fontFamily="var(--font-mono)">
        VERIFIED
      </text>
    </svg>
  );
}
