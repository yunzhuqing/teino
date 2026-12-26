import type { CSSProperties } from "react";
import Link from "next/link";
import { ArrowUpRight, Bot, Clapperboard, ImagePlus, LayoutTemplate, Table2, type LucideIcon } from "lucide-react";

interface StudioItem {
  key: string;
  title: string;
  desc: string;
  path: string;
  icon: LucideIcon;
  tone: string;
  live?: boolean;
}

const STUDIOS: readonly StudioItem[] = [
  {
    key: "images",
    title: "图片创作",
    desc: "文生图、局部编辑与多分辨率画幅输出",
    path: "/images",
    icon: ImagePlus,
    tone: "bg-teal-700/12 text-teal-800",
    live: true,
  },
  {
    key: "videos",
    title: "视频生成",
    desc: "文字与参考图驱动的多镜头视频创作",
    path: "/videos/generate",
    icon: Clapperboard,
    tone: "bg-amber-600/12 text-amber-800",
  },
  {
    key: "pages",
    title: "页面生成",
    desc: "一句话构建响应式交互网页与着陆页",
    path: "/pages",
    icon: LayoutTemplate,
    tone: "bg-sky-700/12 text-sky-800",
  },
  {
    key: "sheets",
    title: "表格生成",
    desc: "自动生成结构化表格、公式与可视化视图",
    path: "/sheets",
    icon: Table2,
    tone: "bg-emerald-700/12 text-emerald-800",
  },
  {
    key: "agents",
    title: "Agent 智能体",
    desc: "自主规划、工具调用与多步骤任务执行",
    path: "/agents",
    icon: Bot,
    tone: "bg-stone-800/10 text-stone-800",
  },
];

export function StudioLaunchpad({ prefix = "/workspace", staggerStart = 1 }: { prefix?: "/workspace"; staggerStart?: number }) {
  return (
    <section className="glass animate-rise p-6" style={{ "--stagger": staggerStart } as CSSProperties}>
      <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <h2 className="font-display text-base font-semibold text-stone-950">AI 创作工坊</h2>
          <p className="mt-0.5 text-xs text-stone-500">基于同一套多模型网关，直接生成图片、视频、页面、表格与 Agent 工作流</p>
        </div>
        <span className="font-mono text-[11px] text-teal-800/80">MULTIMODAL STUDIO</span>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        {STUDIOS.map(({ key, title, desc, path, icon: Icon, tone, live }) => (
          <Link
            key={key}
            href={`${prefix}${path}`}
            className="group flex flex-col justify-between gap-3 rounded-xl border border-stone-900/8 bg-white/72 p-4 transition duration-200 hover:-translate-y-0.5 hover:border-teal-700/25 hover:bg-white hover:shadow-[0_12px_26px_-18px_rgba(15,118,110,0.45)]"
          >
            <div className="flex items-center justify-between gap-2">
              <span className={`flex size-9 items-center justify-center rounded-xl transition-transform duration-200 group-hover:scale-105 ${tone}`}>
                <Icon className="size-4.5" />
              </span>
              {live ? (
                <span className="rounded-md bg-emerald-600/12 px-1.5 py-0.5 font-mono text-[10px] font-medium text-emerald-800">
                  LIVE
                </span>
              ) : (
                <span className="rounded-md bg-stone-900/6 px-1.5 py-0.5 text-[10px] text-stone-500">即将上线</span>
              )}
            </div>

            <div>
              <div className="flex items-center justify-between gap-1 text-sm font-semibold text-stone-900 group-hover:text-teal-900">
                <span>{title}</span>
                <ArrowUpRight className="size-3.5 shrink-0 text-stone-400 transition duration-200 group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-teal-700" />
              </div>
              <p className="mt-1 text-xs leading-relaxed text-stone-500">{desc}</p>
            </div>
          </Link>
        ))}
      </div>
    </section>
  );
}
