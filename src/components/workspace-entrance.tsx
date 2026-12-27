"use client";

import { useState, type CSSProperties, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  ArrowUpRight,
  BarChart3,
  Bot,
  Clapperboard,
  FolderOpen,
  ImagePlus,
  LayoutTemplate,
  Sparkles,
  Upload,
  User,
  Wallet,
  WandSparkles,
  type LucideIcon,
} from "lucide-react";
import { formatCreditAmount, Pill } from "./ui";
import type { SavedImageItem } from "@/lib/gateway/image-storage";
import { buildFolderEditHref } from "@/lib/image-upload";

const QUICK_PROMPTS = [
  "清晨雾气中的极简混凝土建筑，柔和自然光影，建筑摄影风格",
  "陶瓷茶具摆放在温润亚麻桌布上，暖阳斜射，高级静物产品摄影",
  "一艘发光的纸船漂浮在静谧深青色湖面，细腻水彩插画",
] as const;

interface QuickTool {
  key: string;
  title: string;
  desc: string;
  href: string;
  icon: LucideIcon;
  tone: string;
  live?: boolean;
}

const QUICK_TOOLS: readonly QuickTool[] = [
  {
    key: "images",
    title: "图片创作",
    desc: "文生图、多图融合与局部重绘",
    href: "/workspace/images",
    icon: ImagePlus,
    tone: "bg-teal-700/12 text-teal-800",
    live: true,
  },
  {
    key: "folder",
    title: "图片文件夹",
    desc: "浏览成品、上传素材与多选再创作",
    href: "/workspace/images/folder",
    icon: FolderOpen,
    tone: "bg-emerald-700/12 text-emerald-800",
    live: true,
  },
  {
    key: "videos",
    title: "视频生成",
    desc: "文字与参考图驱动的多镜头视频",
    href: "/workspace/videos/generate",
    icon: Clapperboard,
    tone: "bg-amber-600/12 text-amber-800",
  },
  {
    key: "pages",
    title: "页面与表格",
    desc: "快速生成交互网页与结构化数据表",
    href: "/workspace/pages",
    icon: LayoutTemplate,
    tone: "bg-sky-700/12 text-sky-800",
  },
  {
    key: "agents",
    title: "Agent 智能体",
    desc: "自主规划与多步骤工具任务流",
    href: "/workspace/agents",
    icon: Bot,
    tone: "bg-stone-800/10 text-stone-800",
  },
];

function formatShortTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return new Intl.DateTimeFormat("zh-CN", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(d);
}

function imageSrc(key: string): string {
  return `/api/images/folder?${new URLSearchParams({ key }).toString()}`;
}

function itemTitle(item: SavedImageItem): string {
  return item.name || item.model || (item.source === "user" ? "上传图片" : "AI 作品");
}

function sourceLabel(item: SavedImageItem): string {
  if (item.source === "user") return "用户";
  if (item.operation === "edits") return "AI 编辑";
  if (item.operation === "generations") return "AI 生成";
  return "AI";
}

export function WorkspaceEntrance({
  userName,
  balance,
  recentImages,
}: {
  userName: string;
  balance: number;
  recentImages: SavedImageItem[];
}) {
  const router = useRouter();
  const [quickPrompt, setQuickPrompt] = useState("");

  function handleQuickCreate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = quickPrompt.trim();
    if (!trimmed) {
      router.push("/workspace/images");
      return;
    }
    router.push(`/workspace/images?${new URLSearchParams({ prompt: trimmed }).toString()}`);
  }

  return (
    <div className="space-y-5">
      {/* 核心创作入口 Hero */}
      <section
        className="glass animate-rise relative overflow-hidden p-6 sm:p-7"
        style={{ "--stagger": 0 } as CSSProperties}
        aria-label="快速创作入口"
      >
        <span
          aria-hidden="true"
          className="absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r from-teal-700/85 via-teal-500/55 to-amber-500/45"
        />

        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="inline-flex items-center gap-1.5 rounded-full border border-teal-700/15 bg-teal-700/8 px-2.5 py-0.5 font-mono text-[10px] font-medium tracking-[0.14em] text-teal-800 uppercase">
              CREATIVE WORKSPACE
            </div>
            <h1 className="mt-2 font-display text-2xl font-semibold tracking-tight text-stone-950 sm:text-3xl">
              开始今天的创作{userName ? `，${userName}` : ""}
            </h1>
            <p className="mt-1 text-sm text-stone-600">
              输入灵感一键进入图片创作，或从下方快捷入口与近期作品中继续编辑
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Link
              href="/workspace/keys"
              className="inline-flex items-center gap-1.5 rounded-xl border border-stone-900/10 bg-white/80 px-3 py-1.5 text-xs font-medium text-stone-700 transition hover:border-teal-700/25 hover:bg-white hover:text-teal-900"
            >
              <Wallet className="size-3.5 text-teal-700" aria-hidden="true" />
              <span>剩余积分</span>
              <span className={`font-mono font-semibold tabular-nums ${balance < 0 ? "text-rose-600" : "text-stone-950"}`}>
                {formatCreditAmount(balance)}
              </span>
            </Link>
            <Link
              href="/workspace/usage"
              className="inline-flex items-center gap-1.5 rounded-xl border border-stone-900/10 bg-white/60 px-3 py-1.5 text-xs font-medium text-stone-600 transition hover:border-teal-700/25 hover:bg-white hover:text-teal-900"
            >
              <BarChart3 className="size-3.5 text-amber-700" aria-hidden="true" />
              <span>用量与账单</span>
              <ArrowUpRight className="size-3.5" aria-hidden="true" />
            </Link>
          </div>
        </div>

        {/* 一键直达创作提示词栏 */}
        <form onSubmit={handleQuickCreate} className="mt-5">
          <div className="flex flex-col gap-2 rounded-2xl border border-stone-900/12 bg-white/88 p-2 shadow-[0_12px_32px_-22px_rgba(28,25,23,0.35)] transition focus-within:border-teal-600/55 focus-within:ring-4 focus-within:ring-teal-700/10 sm:flex-row sm:items-center">
            <div className="flex min-w-0 flex-1 items-center gap-2.5 px-2.5 py-1">
              <Sparkles className="size-4 shrink-0 text-teal-700" aria-hidden="true" />
              <input
                type="text"
                value={quickPrompt}
                onChange={(e) => setQuickPrompt(e.target.value)}
                maxLength={500}
                aria-label="快速输入图片创作描述"
                placeholder="描述你想生成的画面（如：暖光下的极简建筑海报），按回车直达图片工坊…"
                className="w-full bg-transparent text-sm text-stone-900 placeholder:text-stone-400 outline-none"
              />
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <Link
                href="/workspace/images/folder"
                className="btn-ghost h-10 px-3 text-xs sm:text-sm"
              >
                <FolderOpen className="size-4 text-teal-700" aria-hidden="true" />
                素材文件夹
              </Link>
              <button type="submit" className="btn-primary h-10 px-4 text-xs sm:text-sm">
                <WandSparkles className="size-4" aria-hidden="true" />
                立即创作
                <ArrowRight className="size-3.5" aria-hidden="true" />
              </button>
            </div>
          </div>

          <div className="mt-2.5 flex flex-wrap items-center gap-1.5 text-xs">
            <span className="text-[11px] text-stone-400">试试灵感：</span>
            {QUICK_PROMPTS.map((sample) => (
              <Link
                key={sample}
                href={`/workspace/images?${new URLSearchParams({ prompt: sample }).toString()}`}
                className="max-w-full truncate rounded-lg border border-stone-900/8 bg-white/65 px-2.5 py-1 text-[11px] text-stone-600 transition hover:border-teal-700/25 hover:bg-white hover:text-teal-800"
              >
                {sample}
              </Link>
            ))}
          </div>
        </form>

        {/* 快捷产品入口网格 */}
        <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          {QUICK_TOOLS.map(({ key, title, desc, href, icon: Icon, tone, live }) => (
            <Link
              key={key}
              href={href}
              className="group flex flex-col justify-between gap-2.5 rounded-xl border border-stone-900/8 bg-white/72 p-3.5 transition duration-200 hover:-translate-y-0.5 hover:border-teal-700/25 hover:bg-white hover:shadow-[0_12px_26px_-18px_rgba(15,118,110,0.45)]"
            >
              <div className="flex items-center justify-between gap-2">
                <span className={`flex size-8 items-center justify-center rounded-xl transition-transform duration-200 group-hover:scale-105 ${tone}`}>
                  <Icon className="size-4" aria-hidden="true" />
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
                  <ArrowUpRight className="size-3.5 shrink-0 text-stone-400 transition duration-200 group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-teal-700" aria-hidden="true" />
                </div>
                <p className="mt-0.5 text-xs leading-relaxed text-stone-500">{desc}</p>
              </div>
            </Link>
          ))}
        </div>
      </section>

      {/* 最近创作预览条 */}
      <section
        className="glass animate-rise p-5 sm:p-6"
        style={{ "--stagger": 1 } as CSSProperties}
        aria-label="最近创作"
      >
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <h2 className="font-display text-base font-semibold text-stone-950">最近创作</h2>
              <span className="rounded-md bg-teal-700/10 px-1.5 py-0.5 font-mono text-[10px] font-medium text-teal-800">
                RECENT CREATIONS
              </span>
            </div>
            <p className="mt-0.5 text-xs text-stone-500">你最近生成、编辑或上传的图片，点击即可快速继续编辑</p>
          </div>
          <div className="flex items-center gap-2">
            <Link
              href="/workspace/images/folder"
              className="btn-ghost h-8 px-3 text-xs"
            >
              <Upload className="size-3.5 text-teal-700" aria-hidden="true" />
              上传素材
            </Link>
            <Link
              href="/workspace/images/folder"
              className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-teal-700 transition hover:bg-teal-700/8 hover:text-teal-900"
            >
              查看全部
              <ArrowUpRight className="size-3.5" aria-hidden="true" />
            </Link>
          </div>
        </div>

        {recentImages.length === 0 ? (
          <div className="flex flex-col items-center justify-between gap-4 rounded-2xl border border-dashed border-stone-900/12 bg-stone-900/[0.02] px-6 py-8 text-center sm:flex-row sm:text-left">
            <div className="flex items-center gap-3.5">
              <span className="flex size-11 shrink-0 items-center justify-center rounded-2xl bg-teal-700/10 text-teal-700">
                <ImagePlus className="size-5" aria-hidden="true" />
              </span>
              <div>
                <div className="text-sm font-medium text-stone-900">还没有保存的作品</div>
                <p className="mt-0.5 text-xs text-stone-500">
                  生成或编辑的图片会自动归档到这里，也可以先上传参考图到图片文件夹。
                </p>
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <Link href="/workspace/images/folder" className="btn-ghost h-9 px-3.5 text-xs">
                <Upload className="size-3.5" aria-hidden="true" />
                上传图片
              </Link>
              <Link href="/workspace/images" className="btn-primary h-9 px-4 text-xs">
                <Sparkles className="size-3.5" aria-hidden="true" />
                创作第一张图
              </Link>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-3.5 sm:grid-cols-3 lg:grid-cols-6">
            {recentImages.map((item) => {
              const title = itemTitle(item);
              const isUserUpload = item.source === "user";
              const editHref = buildFolderEditHref("/workspace/images", [item.key]);
              return (
                <article
                  key={item.key}
                  className="group flex flex-col overflow-hidden rounded-xl border border-stone-900/8 bg-white/80 transition duration-200 hover:-translate-y-0.5 hover:border-teal-700/25 hover:bg-white hover:shadow-[0_12px_24px_-16px_rgba(15,118,110,0.4)]"
                >
                  <Link href={editHref} className="relative aspect-square w-full overflow-hidden bg-stone-950/5">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={imageSrc(item.key)}
                      alt={title}
                      loading="lazy"
                      className="size-full object-cover transition-transform duration-300 group-hover:scale-[1.04]"
                    />
                    <span className="absolute inset-x-2 bottom-2 flex items-center justify-center gap-1 rounded-lg bg-stone-950/75 px-2 py-1 text-[11px] font-medium text-white opacity-0 backdrop-blur-sm transition-opacity duration-200 group-hover:opacity-100">
                      <WandSparkles className="size-3" aria-hidden="true" />
                      继续编辑
                    </span>
                  </Link>
                  <div className="flex flex-1 flex-col gap-1 p-2.5">
                    <div className="flex items-center gap-1">
                      <Pill
                        className={`shrink-0 gap-0.5 px-1.5 py-0 text-[10px] ${
                          isUserUpload
                            ? "border-emerald-500/20 bg-emerald-50/90 text-emerald-700"
                            : item.operation === "edits"
                              ? "border-teal-500/20 bg-teal-50/90 text-teal-700"
                              : "border-sky-500/20 bg-sky-50/90 text-sky-700"
                        }`}
                      >
                        {isUserUpload ? <User size={9} aria-hidden="true" /> : <Sparkles size={9} aria-hidden="true" />}
                        {sourceLabel(item)}
                      </Pill>
                      <span className="min-w-0 flex-1 truncate text-[11px] font-medium text-stone-800" title={title}>
                        {title}
                      </span>
                    </div>
                    <div className="font-mono text-[10px] text-stone-400 tabular-nums">
                      {formatShortTime(item.createdAt)}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
