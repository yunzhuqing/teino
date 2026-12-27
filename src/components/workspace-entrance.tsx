"use client";

import { useRef, useState, type CSSProperties, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowUpRight,
  BarChart3,
  Bot,
  CheckSquare,
  Clapperboard,
  FolderOpen,
  ImagePlus,
  Layers,
  LayoutTemplate,
  Sparkles,
  Upload,
  User,
  WandSparkles,
  X,
} from "lucide-react";
import { formatCreditAmount, Pill } from "./ui";
import type { SavedImageItem, SavedImageSource } from "@/lib/gateway/image-storage";
import { buildFolderEditHref, MAX_UPLOAD_IMAGES } from "@/lib/image-upload";
import type { ImagePlaygroundModel } from "@/lib/playground";

type CreativeMode = "generate" | "edit" | "video";
type SourceFilter = "all" | SavedImageSource;

const ASPECT_RATIOS = ["1:1", "16:9", "9:16", "4:5"] as const;
const RESOLUTIONS = ["1K", "2K", "4K"] as const;

interface StyleRecipe {
  title: string;
  ratio: (typeof ASPECT_RATIOS)[number];
  swatch: string;
  prompt: string;
}

const STYLE_RECIPES: readonly StyleRecipe[] = [
  {
    title: "建筑光影",
    ratio: "16:9",
    swatch: "linear-gradient(135deg, #134e4a 0%, #2dd4bf 55%, #fef3c7 100%)",
    prompt: "清晨薄雾中的极简清水混凝土美术馆，斜射暖阳切割建筑几何立面，静谧水面倒影，哈苏中画幅建筑摄影",
  },
  {
    title: "器物静物",
    ratio: "4:5",
    swatch: "linear-gradient(135deg, #78350f 0%, #d97706 52%, #f5f5f4 100%)",
    prompt: "手作窑变青瓷茶具置于亚麻质感长桌，窗边自然柔光与柔和阴影，克制高级感商业产品静物摄影",
  },
  {
    title: "水彩绘本",
    ratio: "1:1",
    swatch: "linear-gradient(135deg, #0f766e 0%, #38bdf8 55%, #fde68a 100%)",
    prompt: "一艘微发光的纸船漂浮在深青色静谧森林湖面，岸边点缀萤火微光，温润手工冷压水彩插画",
  },
  {
    title: "胶片人像",
    ratio: "9:16",
    swatch: "linear-gradient(135deg, #9a3412 0%, #f59e0b 50%, #1c1917 100%)",
    prompt: "黄昏海边长廊的逆光侧面人像，微风吹动浅色亚麻衬衫，细腻胶片颗粒与温暖琥珀色调",
  },
  {
    title: "极简海报",
    ratio: "4:5",
    swatch: "linear-gradient(135deg, #1c1917 0%, #0f766e 55%, #d97706 100%)",
    prompt: "瑞士网格排版灵感的抽象矿物几何展海报，暖米色粗纹纸底，深翡翠绿与古铜色立体浮雕形态",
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

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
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

function sourcePillTone(item: SavedImageItem): string {
  if (item.source === "user") return "border-emerald-500/25 bg-emerald-50 text-emerald-800";
  if (item.operation === "edits") return "border-teal-500/25 bg-teal-50 text-teal-800";
  return "border-sky-500/25 bg-sky-50 text-sky-800";
}

export function WorkspaceEntrance({
  userName,
  balance,
  imageModels,
  recentImages,
  hasMoreImages = false,
}: {
  userName: string;
  balance: number;
  imageModels: ImagePlaygroundModel[];
  recentImages: SavedImageItem[];
  hasMoreImages?: boolean;
}) {
  const router = useRouter();
  const [mode, setMode] = useState<CreativeMode>("generate");
  const [prompt, setPrompt] = useState("");
  const [model, setModel] = useState(imageModels[0]?.name ?? "");
  const [aspectRatio, setAspectRatio] = useState<(typeof ASPECT_RATIOS)[number]>("1:1");
  const [resolution, setResolution] = useState<(typeof RESOLUTIONS)[number]>("2K");
  const [attachedKeys, setAttachedKeys] = useState<string[]>([]);

  const [sourceFilter, setSourceFilter] = useState<SourceFilter>("all");
  const [selectMode, setSelectMode] = useState(false);
  const [selectedKeys, setSelectedKeys] = useState<string[]>([]);
  const [previewItem, setPreviewItem] = useState<SavedImageItem | null>(null);
  const [notice, setNotice] = useState("");

  const promptRef = useRef<HTMLTextAreaElement>(null);
  const galleryRef = useRef<HTMLElement>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);

  const itemsByKey = new Map(recentImages.map((item) => [item.key, item]));
  const latestItem = recentImages[0] ?? null;
  const visibleItems =
    sourceFilter === "all" ? recentImages : recentImages.filter((item) => item.source === sourceFilter);
  const hasSelection = selectedKeys.length > 0;
  const selecting = selectMode || hasSelection;
  const folderBadge = recentImages.length > 0 ? `${recentImages.length}${hasMoreImages ? "+" : ""}` : "LIVE";

  function attachRef(key: string) {
    setNotice("");
    setAttachedKeys((prev) => {
      if (prev.includes(key)) {
        setNotice("该图片已在上方参考图列表中。");
        return prev;
      }
      if (prev.length >= MAX_UPLOAD_IMAGES) {
        setNotice(`最多同时引用 ${MAX_UPLOAD_IMAGES} 张参考图。`);
        return prev;
      }
      return [...prev, key];
    });
    setMode("edit");
    promptRef.current?.focus();
  }

  function removeAttached(key: string) {
    setAttachedKeys((prev) => prev.filter((k) => k !== key));
  }

  function toggleSelect(key: string) {
    setNotice("");
    setSelectedKeys((prev) => {
      const idx = prev.indexOf(key);
      if (idx >= 0) return prev.filter((k) => k !== key);
      if (prev.length >= MAX_UPLOAD_IMAGES) {
        setNotice(`最多同时选择 ${MAX_UPLOAD_IMAGES} 张图片进行创作。`);
        return prev;
      }
      return [...prev, key];
    });
  }

  function clearSelection() {
    setSelectedKeys([]);
    setSelectMode(false);
    setNotice("");
  }

  function openLightbox(item: SavedImageItem) {
    setPreviewItem(item);
    dialogRef.current?.showModal();
  }

  function closeLightbox() {
    dialogRef.current?.close();
    setPreviewItem(null);
  }

  function handleComposerSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (mode === "video") {
      router.push("/workspace/videos/generate");
      return;
    }
    const params = new URLSearchParams();
    const trimmed = prompt.trim();
    if (trimmed) params.set("prompt", trimmed);
    if (model) params.set("model", model);
    if (aspectRatio) params.set("aspect_ratio", aspectRatio);
    if (resolution) params.set("resolution", resolution);
    for (const key of attachedKeys) params.append("ref", key);
    const qs = params.toString();
    router.push(qs ? `/workspace/images?${qs}` : "/workspace/images");
  }

  function applyRecipe(recipe: StyleRecipe) {
    setMode((prev) => (prev === "video" ? "generate" : prev));
    setPrompt(recipe.prompt);
    setAspectRatio(recipe.ratio);
    setNotice("");
    promptRef.current?.focus();
  }

  function cycleResolution() {
    const idx = RESOLUTIONS.indexOf(resolution);
    setResolution(RESOLUTIONS[(idx + 1) % RESOLUTIONS.length]);
  }

  const promptPlaceholder =
    mode === "edit"
      ? "描述你想如何修改或融合所选参考图，可用「图1」「图2」指代……"
      : mode === "video"
        ? "视频生成即将上线：先记录你的分镜创意，点击右侧按钮查看视频工坊入口……"
        : "描述你脑海中的画面、光影、材质与构图……（点击下方风格灵感可一键填充，或从右侧/下方引用参考图）";

  const submitLabel =
    mode === "video"
      ? "前往视频页"
      : attachedKeys.length > 0
        ? `基于 ${attachedKeys.length} 张图创作`
        : "开始创作";

  return (
    <div className="space-y-6">
      {/* =========================================================
          SECTION 1: ASYMMETRIC CREATIVE ATELIER HERO (7 + 5 BENTO)
          ========================================================= */}
      <section className="grid gap-5 lg:grid-cols-12" aria-label="快速创作入口">
        {/* Left 7 cols: Studio Command Composer */}
        <div
          className="glass animate-rise relative flex flex-col justify-between overflow-hidden rounded-[24px] p-5 sm:p-6 lg:col-span-7"
          style={{ "--stagger": 0 } as CSSProperties}
        >
          <span
            aria-hidden="true"
            className="absolute inset-x-0 top-0 h-[2.5px] bg-gradient-to-r from-teal-700 via-teal-500 to-amber-500"
          />

          <div>
            {/* Greeting + Mode Tabs */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="font-mono text-xs font-medium tracking-[0.14em] text-teal-800 uppercase">
                  ATELIER ENTRANCE{userName ? ` · ${userName}` : ""}
                </div>
                <h1 className="mt-1 font-display text-2xl font-semibold tracking-tight text-stone-950 sm:text-[28px]">
                  今天想创作什么？
                </h1>
              </div>

              <div
                className="inline-flex rounded-xl border border-stone-900/10 bg-stone-900/[0.04] p-1 text-xs"
                role="tablist"
                aria-label="创作模式"
              >
                {(
                  [
                    ["generate", "文生图"],
                    ["edit", "多图编辑"],
                    ["video", "视频"],
                  ] as const
                ).map(([key, label]) => {
                  const active = mode === key;
                  return (
                    <button
                      key={key}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => setMode(key)}
                      className={`cursor-pointer rounded-lg px-3 py-1.5 font-medium transition ${
                        active
                          ? "bg-white text-teal-900 shadow-xs"
                          : "text-stone-600 hover:text-stone-950"
                      }`}
                    >
                      {label}
                      {key === "video" ? <span className="ml-1 text-[11px] text-amber-700">Soon</span> : null}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Elevated Tactile Composer */}
            <form
              onSubmit={handleComposerSubmit}
              className="mt-5 rounded-2xl border border-stone-900/12 bg-white/95 p-3.5 shadow-[0_20px_44px_-26px_rgba(15,118,110,0.25),inset_0_1px_0_rgba(255,255,255,1)] transition focus-within:border-teal-600/50 focus-within:ring-4 focus-within:ring-teal-700/10"
            >
              {/* Attached Reference Images Strip */}
              {attachedKeys.length > 0 && (
                <div className="mb-3 flex flex-wrap items-center gap-2 border-b border-stone-900/8 pb-3">
                  <div className="flex flex-wrap items-center gap-2">
                    {attachedKeys.map((key, idx) => {
                      const item = itemsByKey.get(key);
                      const title = item ? itemTitle(item) : `参考图 ${idx + 1}`;
                      return (
                        <div
                          key={key}
                          className="flex items-center gap-2 rounded-xl border border-teal-700/20 bg-teal-50/70 py-1 pr-2 pl-1"
                        >
                          <div className="relative size-8 overflow-hidden rounded-lg bg-stone-200/70">
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img src={imageSrc(key)} alt={title} className="size-full object-cover" />
                            <span className="absolute bottom-0 left-0 rounded-tr bg-stone-950/75 px-1 font-mono text-[10px] font-semibold text-white">
                              {idx + 1}
                            </span>
                          </div>
                          <span className="max-w-[110px] truncate text-xs font-medium text-stone-800">{title}</span>
                          <button
                            type="button"
                            onClick={() => removeAttached(key)}
                            aria-label={`移除参考图 ${title}`}
                            className="cursor-pointer rounded-md p-0.5 text-stone-400 transition hover:bg-rose-50 hover:text-rose-600"
                          >
                            <X className="size-3.5" aria-hidden="true" />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                  <button
                    type="button"
                    onClick={() => setAttachedKeys([])}
                    className="ml-auto cursor-pointer text-xs font-medium text-teal-700 hover:underline"
                  >
                    清空参考图
                  </button>
                </div>
              )}

              <textarea
                ref={promptRef}
                rows={3}
                value={prompt}
                maxLength={1000}
                onChange={(e) => setPrompt(e.target.value)}
                onKeyDown={(e) => {
                  if ((e.metaKey || e.ctrlKey) && e.key === "Enter" && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    e.currentTarget.form?.requestSubmit();
                  }
                }}
                aria-label="图片创作描述"
                placeholder={promptPlaceholder}
                className="w-full resize-none bg-transparent text-sm leading-relaxed text-stone-900 placeholder:text-stone-400 outline-none"
              />

              {/* Composer Controls Bar */}
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-stone-900/8 pt-3">
                <div className="flex flex-wrap items-center gap-1.5 text-xs">
                  {imageModels.length > 0 && (
                    <label className="inline-flex max-w-[210px] cursor-pointer items-center gap-1.5 rounded-xl bg-stone-900/[0.045] px-2.5 py-1.5 font-medium text-stone-700 transition hover:bg-teal-700/10 hover:text-teal-900">
                      <Layers className="size-3.5 shrink-0 text-teal-700" aria-hidden="true" />
                      <select
                        aria-label="选择图片模型"
                        value={model}
                        onChange={(e) => setModel(e.target.value)}
                        className="min-w-0 cursor-pointer truncate bg-transparent font-mono text-xs outline-none"
                      >
                        {imageModels.map((m) => (
                          <option key={m.name} value={m.name}>
                            {m.name}
                            {m.protocol === "gemini_generate_content" ? " (Gemini)" : ""}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}

                  <div
                    className="inline-flex items-center rounded-xl bg-stone-900/[0.045] p-0.5 font-mono text-xs"
                    role="group"
                    aria-label="选择画面比例"
                  >
                    {ASPECT_RATIOS.map((r) => {
                      const active = aspectRatio === r;
                      return (
                        <button
                          key={r}
                          type="button"
                          aria-pressed={active}
                          onClick={() => setAspectRatio(r)}
                          className={`cursor-pointer rounded-lg px-2 py-1 transition ${
                            active
                              ? "bg-white font-medium text-teal-900 shadow-xs"
                              : "text-stone-600 hover:text-stone-950"
                          }`}
                        >
                          {r}
                        </button>
                      );
                    })}
                  </div>

                  <button
                    type="button"
                    onClick={cycleResolution}
                    title="点击切换分辨率档位（1K / 2K / 4K）"
                    className="cursor-pointer rounded-xl bg-stone-900/[0.045] px-2.5 py-1.5 font-mono text-xs font-medium text-stone-700 transition hover:bg-teal-700/10 hover:text-teal-900"
                  >
                    {resolution}
                  </button>
                </div>

                <div className="flex items-center gap-2">
                  {recentImages.length > 0 ? (
                    <button
                      type="button"
                      onClick={() => {
                        setMode("edit");
                        galleryRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
                        setNotice("点击下方任意作品的「引用」即可加入上方参考图，或前往图片文件夹上传新素材。");
                      }}
                      className="btn-ghost h-9 px-3 text-xs"
                    >
                      <Upload className="size-3.5 text-teal-700" aria-hidden="true" />
                      添加参考图
                    </button>
                  ) : (
                    <Link href="/workspace/images/folder" className="btn-ghost h-9 px-3 text-xs">
                      <Upload className="size-3.5 text-teal-700" aria-hidden="true" />
                      上传素材
                    </Link>
                  )}
                  <button type="submit" className="btn-primary h-9 px-4 text-xs font-semibold">
                    <Sparkles className="size-3.5" aria-hidden="true" />
                    <span>{submitLabel}</span>
                    <span className="hidden rounded bg-white/15 px-1.5 py-0.5 font-mono text-[11px] sm:inline">⌘↵</span>
                  </button>
                </div>
              </div>
            </form>
          </div>

          {/* Visual Style Recipes */}
          <div className="mt-4">
            <div className="mb-2 flex items-center justify-between text-xs">
              <span className="font-medium text-stone-500">风格灵感 · 点击一键套用</span>
              <span className="font-mono text-[11px] text-stone-400">STYLE RECIPES</span>
            </div>
            <div className="flex gap-2.5 overflow-x-auto pb-1">
              {STYLE_RECIPES.map((recipe) => (
                <button
                  key={recipe.title}
                  type="button"
                  onClick={() => applyRecipe(recipe)}
                  className="group flex shrink-0 cursor-pointer items-center gap-2.5 rounded-xl border border-stone-900/8 bg-white/75 px-2.5 py-2 text-left transition hover:-translate-y-0.5 hover:border-teal-700/30 hover:bg-white"
                >
                  <span
                    className="size-8 shrink-0 rounded-lg shadow-inner"
                    style={{ background: recipe.swatch }}
                    aria-hidden="true"
                  />
                  <div>
                    <div className="text-xs font-semibold text-stone-800 group-hover:text-teal-900">{recipe.title}</div>
                    <div className="font-mono text-[11px] text-stone-400">{recipe.ratio}</div>
                  </div>
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Right 5 cols: Continue Last Creation + Quick Studio Bento */}
        <div className="flex flex-col gap-5 lg:col-span-5">
          {/* Spotlight: Continue Latest Creation */}
          {latestItem && (
            <div
              className="glass animate-rise relative overflow-hidden rounded-[24px] p-4 sm:p-5"
              style={{ "--stagger": 1 } as CSSProperties}
            >
              <div className="mb-3 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="text-sm font-semibold text-stone-950">继续上次创作</span>
                  <span className="rounded-md bg-teal-700/10 px-1.5 py-0.5 font-mono text-[11px] font-medium text-teal-800">
                    LATEST
                  </span>
                </div>
                <span className="font-mono text-xs text-stone-500 tabular-nums">
                  {formatShortTime(latestItem.createdAt)}
                </span>
              </div>

              <div className="grid grid-cols-[108px_minmax(0,1fr)] items-center gap-4">
                <button
                  type="button"
                  onClick={() => openLightbox(latestItem)}
                  className="group relative aspect-square w-full cursor-pointer overflow-hidden rounded-2xl border border-stone-900/10 bg-stone-200/60"
                  aria-label={`预览最新作品 ${itemTitle(latestItem)}`}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={imageSrc(latestItem.key)}
                    alt={itemTitle(latestItem)}
                    className="size-full object-cover transition-transform duration-500 group-hover:scale-105"
                  />
                  <span className="absolute right-1.5 bottom-1.5 rounded-md bg-stone-950/70 px-1.5 py-0.5 font-mono text-[11px] text-white backdrop-blur-xs">
                    预览
                  </span>
                </button>

                <div className="min-w-0 space-y-2.5">
                  <div>
                    <div className="flex items-center gap-1.5">
                      <Pill className={`shrink-0 gap-1 ${sourcePillTone(latestItem)}`}>
                        {latestItem.source === "user" ? (
                          <User size={11} aria-hidden="true" />
                        ) : (
                          <Sparkles size={11} aria-hidden="true" />
                        )}
                        {sourceLabel(latestItem)}
                      </Pill>
                      {latestItem.model && (
                        <span className="truncate font-mono text-xs text-stone-500" title={latestItem.model}>
                          {latestItem.model}
                        </span>
                      )}
                    </div>
                    <h2 className="mt-1 truncate text-base font-semibold text-stone-950" title={itemTitle(latestItem)}>
                      {itemTitle(latestItem)}
                    </h2>
                    <p className="mt-0.5 text-xs text-stone-500 tabular-nums">
                      {formatBytes(latestItem.size)} · 已归档至图片文件夹
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Link
                      href={buildFolderEditHref("/workspace/images", [latestItem.key])}
                      className="btn-primary h-8 px-3 text-xs"
                    >
                      <WandSparkles className="size-3.5" aria-hidden="true" />
                      继续编辑
                    </Link>
                    <button
                      type="button"
                      onClick={() => attachRef(latestItem.key)}
                      className="btn-ghost h-8 px-3 text-xs"
                    >
                      引用到左侧
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Compact 2x2 Quick Studio Modules + Quiet Credit Strip */}
          <div
            className="glass animate-rise flex flex-1 flex-col justify-between rounded-[24px] p-4 sm:p-5"
            style={{ "--stagger": 2 } as CSSProperties}
          >
            <div className="grid grid-cols-2 gap-2.5">
              <Link
                href="/workspace/images/folder"
                className="group flex flex-col justify-between rounded-2xl border border-stone-900/8 bg-white/75 p-3.5 text-left transition hover:-translate-y-0.5 hover:border-teal-700/30 hover:bg-white"
              >
                <div className="flex items-center justify-between">
                  <span className="flex size-8 items-center justify-center rounded-xl bg-teal-700/12 text-teal-800">
                    <FolderOpen className="size-4" aria-hidden="true" />
                  </span>
                  <span className="rounded-md bg-emerald-600/12 px-1.5 py-0.5 font-mono text-[11px] font-medium text-emerald-800">
                    {folderBadge}
                  </span>
                </div>
                <div className="mt-3">
                  <div className="text-sm font-semibold text-stone-900 group-hover:text-teal-900">图片文件夹</div>
                  <div className="text-xs text-stone-500">上传、重命名与多选</div>
                </div>
              </Link>

              <Link
                href="/workspace/videos/generate"
                className="group flex flex-col justify-between rounded-2xl border border-stone-900/8 bg-white/75 p-3.5 text-left transition hover:-translate-y-0.5 hover:border-amber-700/30 hover:bg-white"
              >
                <div className="flex items-center justify-between">
                  <span className="flex size-8 items-center justify-center rounded-xl bg-amber-600/12 text-amber-800">
                    <Clapperboard className="size-4" aria-hidden="true" />
                  </span>
                  <span className="rounded-md bg-stone-900/6 px-1.5 py-0.5 text-[11px] text-stone-500">即将上线</span>
                </div>
                <div className="mt-3">
                  <div className="text-sm font-semibold text-stone-900">视频生成</div>
                  <div className="text-xs text-stone-500">参考图驱动镜头</div>
                </div>
              </Link>

              <Link
                href="/workspace/pages"
                className="group flex flex-col justify-between rounded-2xl border border-stone-900/8 bg-white/75 p-3.5 text-left transition hover:-translate-y-0.5 hover:border-sky-700/30 hover:bg-white"
              >
                <div className="flex items-center justify-between">
                  <span className="flex size-8 items-center justify-center rounded-xl bg-sky-700/12 text-sky-800">
                    <LayoutTemplate className="size-4" aria-hidden="true" />
                  </span>
                  <span className="rounded-md bg-stone-900/6 px-1.5 py-0.5 text-[11px] text-stone-500">即将上线</span>
                </div>
                <div className="mt-3">
                  <div className="text-sm font-semibold text-stone-900">页面与表格</div>
                  <div className="text-xs text-stone-500">网页原型与数据视图</div>
                </div>
              </Link>

              <Link
                href="/workspace/agents"
                className="group flex flex-col justify-between rounded-2xl border border-stone-900/8 bg-white/75 p-3.5 text-left transition hover:-translate-y-0.5 hover:border-stone-900/25 hover:bg-white"
              >
                <div className="flex items-center justify-between">
                  <span className="flex size-8 items-center justify-center rounded-xl bg-stone-900/8 text-stone-800">
                    <Bot className="size-4" aria-hidden="true" />
                  </span>
                  <span className="rounded-md bg-stone-900/6 px-1.5 py-0.5 text-[11px] text-stone-500">即将上线</span>
                </div>
                <div className="mt-3">
                  <div className="text-sm font-semibold text-stone-900">Agent 智能体</div>
                  <div className="text-xs text-stone-500">多步骤工具协同</div>
                </div>
              </Link>
            </div>

            {/* Quiet Footer Strip: Balance + Link to /workspace/usage */}
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-stone-900/8 bg-stone-900/[0.025] px-3.5 py-2.5 text-xs">
              <Link href="/workspace/keys" className="flex items-center gap-2 text-stone-600 transition hover:text-stone-950">
                <span
                  className={`size-2 rounded-full ${balance < 0 ? "bg-rose-600" : "bg-emerald-600"}`}
                  aria-hidden="true"
                />
                <span>剩余积分</span>
                <span className={`font-mono font-semibold tabular-nums ${balance < 0 ? "text-rose-600" : "text-stone-950"}`}>
                  {formatCreditAmount(balance)}
                </span>
              </Link>
              <Link
                href="/workspace/usage"
                className="inline-flex items-center gap-1 font-medium text-teal-800 transition hover:text-teal-950 hover:underline"
              >
                <BarChart3 className="size-3.5 text-amber-700" aria-hidden="true" />
                <span>用量与账单</span>
                <ArrowUpRight className="size-3.5" aria-hidden="true" />
              </Link>
            </div>
          </div>
        </div>
      </section>

      {notice && (
        <p role="status" className="rounded-xl border border-teal-700/15 bg-teal-50/80 px-4 py-2.5 text-xs text-teal-900">
          {notice}
        </p>
      )}

      {/* =========================================================
          SECTION 2: INTERACTIVE RECENT CREATIONS GALLERY
          ========================================================= */}
      <section
        ref={galleryRef}
        className="glass animate-rise rounded-[24px] p-5 sm:p-6"
        style={{ "--stagger": 3 } as CSSProperties}
        aria-label="最近创作"
      >
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <h2 className="font-display text-lg font-semibold tracking-tight text-stone-950">最近创作</h2>
              <span className="rounded-md bg-stone-900/6 px-2 py-0.5 font-mono text-xs text-stone-600 tabular-nums">
                {visibleItems.length} 项
              </span>
            </div>
            <p className="mt-0.5 text-xs text-stone-500">
              自动归档 AI 生成/编辑作品与本地上传素材；支持单图编辑、引用到上方或按顺序多选创作
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {recentImages.length > 0 && (
              <>
                <div
                  className="inline-flex rounded-xl border border-stone-900/10 bg-stone-900/[0.04] p-0.5 text-xs"
                  role="group"
                  aria-label="按来源筛选"
                >
                  {(
                    [
                      ["all", "全部"],
                      ["ai", "AI 创作"],
                      ["user", "用户上传"],
                    ] as const
                  ).map(([val, label]) => {
                    const active = sourceFilter === val;
                    return (
                      <button
                        key={val}
                        type="button"
                        aria-pressed={active}
                        onClick={() => setSourceFilter(val)}
                        className={`cursor-pointer rounded-lg px-2.5 py-1 font-medium transition ${
                          active ? "bg-white text-teal-900 shadow-xs" : "text-stone-600 hover:text-stone-950"
                        }`}
                      >
                        {label}
                      </button>
                    );
                  })}
                </div>

                <button
                  type="button"
                  onClick={() => {
                    if (selecting) clearSelection();
                    else setSelectMode(true);
                  }}
                  className={`btn-ghost h-8 px-3 text-xs ${
                    selecting ? "border-teal-500 bg-teal-50 text-teal-800" : ""
                  }`}
                >
                  <CheckSquare className="size-3.5" aria-hidden="true" />
                  {selecting ? "退出多选" : "多选创作"}
                </button>
              </>
            )}

            <Link
              href="/workspace/images/folder"
              className="inline-flex h-8 items-center gap-1 rounded-xl px-2.5 text-xs font-medium text-teal-800 transition hover:bg-teal-700/8"
            >
              全部文件夹
              <ArrowUpRight className="size-3.5" aria-hidden="true" />
            </Link>
          </div>
        </div>

        {/* Multi-Select Action Bar */}
        {selecting && recentImages.length > 0 && (
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-teal-700/20 bg-teal-700/[0.06] px-4 py-2.5 text-xs">
            <div className="flex flex-wrap items-center gap-2 text-teal-950">
              <span className="font-medium">
                {hasSelection
                  ? `已按顺序选择 ${selectedKeys.length} / ${MAX_UPLOAD_IMAGES} 张`
                  : "点击作品按顺序选择（1、2、3…）"}
              </span>
              {hasSelection && (
                <div className="flex flex-wrap items-center gap-1.5">
                  {selectedKeys.map((key, idx) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => toggleSelect(key)}
                      title={`点击移除第 ${idx + 1} 张`}
                      className="group/chip relative size-7 cursor-pointer overflow-hidden rounded-lg ring-1 ring-teal-600/50"
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={imageSrc(key)} alt={`已选第 ${idx + 1} 张`} className="size-full object-cover" />
                      <span className="absolute inset-0 flex items-center justify-center bg-black/45 font-mono text-[11px] font-semibold text-white group-hover/chip:bg-rose-600/80">
                        <span className="group-hover/chip:hidden">{idx + 1}</span>
                        <X size={12} className="hidden group-hover/chip:block" />
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
            <div className="flex items-center gap-2">
              {hasSelection && (
                <button type="button" onClick={clearSelection} className="btn-ghost h-8 px-3 text-xs">
                  清空
                </button>
              )}
              <button
                type="button"
                disabled={!hasSelection}
                onClick={() => router.push(buildFolderEditHref("/workspace/images", selectedKeys))}
                className="btn-primary h-8 px-3.5 text-xs font-semibold disabled:opacity-45"
              >
                <WandSparkles className="size-3.5" aria-hidden="true" />
                {selectedKeys.length > 1 ? `用这 ${selectedKeys.length} 张图创作` : "编辑所选图片"}
              </button>
            </div>
          </div>
        )}

        {recentImages.length === 0 ? (
          <div className="flex flex-col items-center justify-between gap-4 rounded-2xl border border-dashed border-stone-900/15 bg-stone-900/[0.02] px-6 py-10 text-center sm:flex-row sm:text-left">
            <div className="flex items-center gap-4">
              <span className="flex size-12 shrink-0 items-center justify-center rounded-2xl bg-teal-700/10 text-teal-700">
                <ImagePlus className="size-6" aria-hidden="true" />
              </span>
              <div>
                <div className="text-sm font-semibold text-stone-900">还没有保存的创作</div>
                <p className="mt-0.5 text-xs text-stone-500">
                  在上方输入一段画面描述即可创作第一张作品，也可以直接上传本地参考图。
                </p>
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <Link href="/workspace/images/folder" className="btn-ghost h-9 px-3.5 text-xs font-medium">
                <Upload className="size-3.5" aria-hidden="true" />
                上传参考图
              </Link>
              <button
                type="button"
                onClick={() => {
                  promptRef.current?.focus();
                  window.scrollTo({ top: 0, behavior: "smooth" });
                }}
                className="btn-primary h-9 px-4 text-xs font-semibold"
              >
                <Sparkles className="size-3.5" aria-hidden="true" />
                创作第一张图
              </button>
            </div>
          </div>
        ) : visibleItems.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-3 rounded-2xl border border-dashed border-stone-900/12 bg-stone-900/[0.02] px-6 py-10 text-center">
            <div className="text-sm font-medium text-stone-800">
              {sourceFilter === "user" ? "近期暂无用户上传的素材" : "近期暂无 AI 创作的作品"}
            </div>
            <button type="button" onClick={() => setSourceFilter("all")} className="btn-ghost h-8 px-3.5 text-xs">
              查看全部来源
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-3.5 sm:grid-cols-3 lg:grid-cols-4">
            {visibleItems.map((item) => {
              const title = itemTitle(item);
              const orderIndex = selectedKeys.indexOf(item.key);
              const isSelected = orderIndex >= 0;
              const editHref = buildFolderEditHref("/workspace/images", [item.key]);
              return (
                <article
                  key={item.key}
                  className={`group flex flex-col overflow-hidden rounded-2xl border bg-white/85 transition duration-200 hover:-translate-y-0.5 hover:bg-white hover:shadow-lg ${
                    isSelected
                      ? "border-teal-600 ring-2 ring-teal-500/40"
                      : "border-stone-900/8 hover:border-teal-700/25"
                  }`}
                >
                  <div className="relative aspect-[4/3] w-full overflow-hidden bg-stone-200/50">
                    <button
                      type="button"
                      onClick={() => (selecting ? toggleSelect(item.key) : openLightbox(item))}
                      aria-label={selecting ? `${isSelected ? "取消选择" : "选择"} ${title}` : `预览 ${title}`}
                      className="size-full cursor-pointer"
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={imageSrc(item.key)}
                        alt={title}
                        loading="lazy"
                        className="size-full object-cover transition-transform duration-500 group-hover:scale-105"
                      />
                    </button>

                    {/* Order Selection Circle */}
                    <button
                      type="button"
                      onClick={() => {
                        setSelectMode(true);
                        toggleSelect(item.key);
                      }}
                      aria-pressed={isSelected}
                      aria-label={isSelected ? `已选为第 ${orderIndex + 1} 张，点击取消` : "按顺序加入多图创作"}
                      className={`absolute top-2.5 left-2.5 flex size-7 cursor-pointer items-center justify-center rounded-full border-2 font-mono text-xs font-semibold transition ${
                        isSelected
                          ? "border-white bg-teal-600 text-white shadow-md"
                          : selecting
                            ? "border-white bg-black/45 text-white hover:bg-teal-600"
                            : "border-white/85 bg-black/35 text-white opacity-0 group-hover:opacity-100 focus-visible:opacity-100 hover:bg-teal-600"
                      }`}
                    >
                      {isSelected ? orderIndex + 1 : ""}
                    </button>

                    {/* Hover Quick Actions */}
                    <div className="absolute inset-x-2.5 bottom-2.5 flex items-center gap-1.5 opacity-0 transition-opacity duration-200 group-hover:opacity-100 focus-within:opacity-100">
                      <Link
                        href={editHref}
                        className="flex-1 rounded-xl bg-stone-950/80 py-1.5 text-center text-xs font-medium text-white backdrop-blur-sm transition hover:bg-teal-700"
                      >
                        继续编辑
                      </Link>
                      <button
                        type="button"
                        onClick={() => attachRef(item.key)}
                        className="cursor-pointer rounded-xl bg-white/90 px-2.5 py-1.5 text-xs font-medium text-stone-800 backdrop-blur-sm transition hover:bg-white"
                      >
                        引用
                      </button>
                    </div>
                  </div>

                  <div className="flex flex-1 flex-col gap-1.5 p-3">
                    <div className="flex items-center gap-1.5">
                      <Pill className={`shrink-0 gap-1 ${sourcePillTone(item)}`}>
                        {item.source === "user" ? (
                          <User size={10} aria-hidden="true" />
                        ) : (
                          <Sparkles size={10} aria-hidden="true" />
                        )}
                        {sourceLabel(item)}
                      </Pill>
                      <span className="min-w-0 flex-1 truncate text-xs font-semibold text-stone-900" title={title}>
                        {title}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2 font-mono text-[11px] text-stone-500">
                      <span className="truncate">{item.model ?? "本地上传"}</span>
                      <span className="shrink-0 tabular-nums">{formatShortTime(item.createdAt)}</span>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* Lightbox Modal */}
      <dialog
        ref={dialogRef}
        aria-label="作品预览"
        className="m-auto w-full max-w-2xl rounded-3xl bg-transparent p-3 backdrop:bg-stone-950/75"
        onClick={closeLightbox}
      >
        {previewItem && (
          <div
            className="rounded-3xl border border-stone-900/12 bg-[#fffefa]/96 p-4 shadow-2xl sm:p-5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-3 flex items-center justify-between gap-3">
              <div className="flex min-w-0 items-center gap-2">
                <Pill className={`shrink-0 gap-1 ${sourcePillTone(previewItem)}`}>
                  {previewItem.source === "user" ? (
                    <User size={11} aria-hidden="true" />
                  ) : (
                    <Sparkles size={11} aria-hidden="true" />
                  )}
                  {sourceLabel(previewItem)}
                </Pill>
                <h3 className="truncate text-base font-semibold text-stone-950">{itemTitle(previewItem)}</h3>
              </div>
              <button
                type="button"
                aria-label="关闭预览"
                onClick={closeLightbox}
                className="btn-ghost flex size-8 items-center justify-center rounded-full p-0"
              >
                <X className="size-4" aria-hidden="true" />
              </button>
            </div>
            <div className="flex max-h-[65dvh] items-center justify-center overflow-hidden rounded-2xl border border-stone-900/10 bg-stone-950/5">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={imageSrc(previewItem.key)}
                alt={itemTitle(previewItem)}
                className="max-h-[65dvh] w-auto object-contain"
              />
            </div>
            <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
              <div className="font-mono text-xs text-stone-500 tabular-nums">
                {previewItem.model ?? "本地上传"} · {formatBytes(previewItem.size)} · {formatShortTime(previewItem.createdAt)}
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    attachRef(previewItem.key);
                    closeLightbox();
                  }}
                  className="btn-ghost h-9 px-3.5 text-xs font-medium"
                >
                  引用到创作栏
                </button>
                <Link
                  href={buildFolderEditHref("/workspace/images", [previewItem.key])}
                  className="btn-primary h-9 px-4 text-xs font-semibold"
                >
                  <WandSparkles className="size-3.5" aria-hidden="true" />
                  继续编辑
                </Link>
              </div>
            </div>
          </div>
        )}
      </dialog>
    </div>
  );
}
