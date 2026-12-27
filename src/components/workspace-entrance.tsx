"use client";

import { useRef, useState, type CSSProperties, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ChevronDown,
  ChevronUp,
  FolderOpen,
  History,
  Images,
  Layers,
  Loader2,
  Maximize2,
  Plus,
  Sparkles,
  User,
  WandSparkles,
  X,
} from "lucide-react";
import { Pill } from "./ui";
import type { SavedImageItem } from "@/lib/gateway/image-storage";
import { buildFolderEditHref, MAX_UPLOAD_IMAGES, toggleImageSelection } from "@/lib/image-upload";
import type { ImagePlaygroundModel } from "@/lib/playground";

type CreativeMode = "image" | "video";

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
  imageModels,
  recentImages,
  initialCursor = null,
}: {
  userName: string;
  imageModels: ImagePlaygroundModel[];
  recentImages: SavedImageItem[];
  initialCursor?: string | null;
}) {
  const router = useRouter();
  const [mode, setMode] = useState<CreativeMode>("image");
  const [prompt, setPrompt] = useState("");
  const [model, setModel] = useState(imageModels[0]?.name ?? "");
  const [aspectRatio, setAspectRatio] = useState<(typeof ASPECT_RATIOS)[number]>("1:1");
  const [resolution, setResolution] = useState<(typeof RESOLUTIONS)[number]>("2K");
  const [recentList, setRecentList] = useState<SavedImageItem[]>(recentImages);
  const [nextCursor, setNextCursor] = useState<string | null>(initialCursor);
  const [loadingMore, setLoadingMore] = useState(false);
  const [attachedItems, setAttachedItems] = useState<SavedImageItem[]>([]);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [dismissedLastWork, setDismissedLastWork] = useState(false);
  const [selectionNotice, setSelectionNotice] = useState("");
  const [previewItem, setPreviewItem] = useState<SavedImageItem | null>(null);

  const promptRef = useRef<HTMLTextAreaElement>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);

  const latestImage = recentList[0] ?? null;
  const attachedIndexMap = new Map(attachedItems.map((item, idx) => [item.key, idx]));
  const showLastWorkRibbon = Boolean(latestImage && !dismissedLastWork && attachedItems.length === 0 && !pickerOpen);

  function toggleAttachItem(item: SavedImageItem) {
    setSelectionNotice("");
    const result = toggleImageSelection(attachedItems, item, MAX_UPLOAD_IMAGES);
    if (result.limitReached) {
      setSelectionNotice(`最多同时选择 ${MAX_UPLOAD_IMAGES} 张参考图`);
      return;
    }
    setAttachedItems(result.items);
    if (result.items.length > attachedItems.length) {
      setMode("image");
    }
  }

  function removeAttachedKey(key: string) {
    setSelectionNotice("");
    setAttachedItems((prev) => prev.filter((item) => item.key !== key));
  }

  function clearAttached() {
    setSelectionNotice("");
    setAttachedItems([]);
  }

  function attachLatest() {
    if (!latestImage) return;
    setSelectionNotice("");
    if (!attachedIndexMap.has(latestImage.key)) {
      const result = toggleImageSelection(attachedItems, latestImage, MAX_UPLOAD_IMAGES);
      if (result.limitReached) {
        setSelectionNotice(`最多同时选择 ${MAX_UPLOAD_IMAGES} 张参考图`);
        return;
      }
      setAttachedItems(result.items);
    }
    setMode("image");
    promptRef.current?.focus();
  }

  function togglePicker() {
    setMode("image");
    setSelectionNotice("");
    setPickerOpen((open) => !open);
  }

  async function loadMoreRecent() {
    if (!nextCursor || loadingMore) return;
    setLoadingMore(true);
    try {
      const params = new URLSearchParams({ limit: "12", cursor: nextCursor });
      const res = await fetch(`/api/images/folder?${params.toString()}`);
      if (!res.ok) return;
      const data = (await res.json().catch(() => null)) as {
        items?: SavedImageItem[];
        nextCursor?: string | null;
      } | null;
      if (!data || !Array.isArray(data.items)) return;
      setRecentList((prev) => {
        const seen = new Set(prev.map((item) => item.key));
        const incoming = data.items!.filter((item) => !seen.has(item.key));
        return [...prev, ...incoming];
      });
      setNextCursor(data.nextCursor ?? null);
    } finally {
      setLoadingMore(false);
    }
  }

  function openLightbox(item: SavedImageItem) {
    setPreviewItem(item);
    dialogRef.current?.showModal();
  }

  function closeLightbox() {
    dialogRef.current?.close();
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
    for (const item of attachedItems) {
      params.append("ref", item.key);
    }
    const qs = params.toString();
    router.push(qs ? `/workspace/images?${qs}` : "/workspace/images");
  }

  function applyRecipe(recipe: StyleRecipe) {
    setMode("image");
    setPrompt(recipe.prompt);
    setAspectRatio(recipe.ratio);
    promptRef.current?.focus();
  }

  function cycleResolution() {
    const idx = RESOLUTIONS.indexOf(resolution);
    setResolution(RESOLUTIONS[(idx + 1) % RESOLUTIONS.length]);
  }

  const promptPlaceholder =
    mode === "video"
      ? "视频生成即将上线：先记录你的分镜创意，点击右侧按钮查看视频工坊入口……"
      : attachedItems.length > 1
        ? `描述你想如何融合或编辑这 ${attachedItems.length} 张参考图，比如合成场景、统一风格或局部替换……`
        : attachedItems.length === 1
          ? "描述你想如何修改所选参考图，比如调整光影、更换背景或风格……"
          : "描述你脑海中的画面、光影、材质与构图……（按 ⌘↵ 直达创作，或点击下方风格灵感一键填充）";

  const submitLabel =
    mode === "video"
      ? "前往视频页"
      : attachedItems.length > 1
        ? `基于 ${attachedItems.length} 张参考图创作`
        : attachedItems.length === 1
          ? "基于参考图创作"
          : "开始创作";

  const previewIndex = previewItem ? (attachedIndexMap.get(previewItem.key) ?? -1) : -1;

  return (
    <div className="mx-auto max-w-5xl py-2 sm:py-6">
      <section
        className="glass animate-rise relative overflow-hidden rounded-[24px] p-5 sm:p-7"
        style={{ "--stagger": 0 } as CSSProperties}
        aria-label="创作入口"
      >
        <span
          aria-hidden="true"
          className="absolute inset-x-0 top-0 h-[2.5px] bg-gradient-to-r from-teal-700 via-teal-500 to-amber-500"
        />

        {/* Header: Title + Mode Switcher */}
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="font-mono text-xs font-medium tracking-[0.14em] text-teal-800 uppercase">
              CREATIVE WORKSPACE{userName ? ` · ${userName}` : ""}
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
                ["image", "图片创作"],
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
                    active ? "bg-white text-teal-900 shadow-xs" : "text-stone-600 hover:text-stone-950"
                  }`}
                >
                  {label}
                  {key === "video" ? <span className="ml-1 text-[11px] text-amber-700">Soon</span> : null}
                </button>
              );
            })}
          </div>
        </div>

        {/* Single Unified Tactile Input Composer */}
        <form
          onSubmit={handleComposerSubmit}
          className="mt-5 overflow-hidden rounded-2xl border border-stone-900/12 bg-white/95 shadow-[0_20px_44px_-26px_rgba(15,118,110,0.25),inset_0_1px_0_rgba(255,255,255,1)] transition focus-within:border-teal-600/50 focus-within:ring-4 focus-within:ring-teal-700/10"
        >
          {/* Top Ribbon Inside Input: Attached References Strip */}
          {attachedItems.length > 0 ? (
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-900/8 bg-teal-700/[0.03] px-3.5 py-2.5">
              <div className="flex flex-wrap items-center gap-2">
                {attachedItems.map((item, idx) => (
                  <div
                    key={item.key}
                    className="flex items-center gap-2 rounded-xl border border-teal-700/20 bg-white py-1 pr-2 pl-1 shadow-2xs"
                  >
                    <button
                      type="button"
                      onClick={() => openLightbox(item)}
                      aria-label={`预览参考图 ${idx + 1} ${itemTitle(item)}`}
                      className="relative size-8 shrink-0 cursor-pointer overflow-hidden rounded-lg bg-stone-200/70"
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={imageSrc(item.key)} alt={itemTitle(item)} className="size-full object-cover" />
                      <span className="absolute bottom-0 left-0 rounded-tr bg-stone-950/80 px-1 font-mono text-[10px] font-semibold text-white tabular-nums">
                        {idx + 1}
                      </span>
                    </button>
                    <span className="max-w-[140px] truncate text-xs font-medium text-stone-800" title={itemTitle(item)}>
                      {itemTitle(item)}
                    </span>
                    <button
                      type="button"
                      onClick={() => removeAttachedKey(item.key)}
                      aria-label={`移除参考图 ${itemTitle(item)}`}
                      className="cursor-pointer rounded-md p-0.5 text-stone-400 transition hover:bg-rose-50 hover:text-rose-600"
                    >
                      <X className="size-3.5" aria-hidden="true" />
                    </button>
                  </div>
                ))}
              </div>

              <div className="flex shrink-0 items-center gap-2 text-xs">
                <span className="font-mono text-[11px] text-stone-500 tabular-nums">
                  {attachedItems.length}/{MAX_UPLOAD_IMAGES}
                </span>
                {recentList.length > 0 ? (
                  <button
                    type="button"
                    onClick={togglePicker}
                    className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-teal-700/25 bg-white px-2 py-1 font-medium text-teal-800 transition hover:bg-teal-700/8"
                  >
                    <Plus className="size-3" aria-hidden="true" />
                    <span>{pickerOpen ? "收起作品" : "继续添加"}</span>
                  </button>
                ) : null}
                <button
                  type="button"
                  onClick={clearAttached}
                  className="cursor-pointer font-medium text-stone-500 hover:text-rose-600 hover:underline"
                >
                  清空
                </button>
              </div>
            </div>
          ) : null}

          {/* Inline Recent Works Multi-Select Picker */}
          {pickerOpen && recentList.length > 0 ? (
            <div className="border-b border-stone-900/8 bg-stone-900/[0.02] px-3.5 py-3">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center gap-1.5 font-semibold text-stone-800">
                    <Images className="size-3.5 text-teal-700" aria-hidden="true" />
                    选择近期作品
                  </span>
                  {selectionNotice ? (
                    <span className="font-medium text-rose-600">{selectionNotice}</span>
                  ) : (
                    <span className="text-stone-500">点击多选，按顺序作为参考图</span>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <span className="font-mono text-[11px] text-stone-500 tabular-nums">
                    已选 {attachedItems.length}/{MAX_UPLOAD_IMAGES}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setPickerOpen(false);
                      promptRef.current?.focus();
                    }}
                    className="cursor-pointer rounded-lg bg-teal-700/10 px-2.5 py-1 font-medium text-teal-900 transition hover:bg-teal-700 hover:text-white"
                  >
                    完成
                  </button>
                </div>
              </div>

              <div className="mt-2.5 grid max-h-56 grid-cols-3 gap-2 overflow-y-auto pr-0.5 sm:grid-cols-4 md:grid-cols-6">
                {recentList.map((item) => {
                  const selectedIdx = attachedIndexMap.get(item.key) ?? -1;
                  const selected = selectedIdx >= 0;
                  return (
                    <div key={item.key} className="group relative">
                      <button
                        type="button"
                        aria-pressed={selected}
                        aria-label={`${selected ? "取消选择" : "选择"} ${itemTitle(item)}`}
                        onClick={() => toggleAttachItem(item)}
                        className={`relative block aspect-square w-full cursor-pointer overflow-hidden rounded-xl border bg-stone-200/70 text-left transition ${
                          selected
                            ? "border-teal-600 ring-2 ring-teal-600/25"
                            : "border-stone-900/10 hover:border-teal-700/40"
                        }`}
                      >
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={imageSrc(item.key)}
                          alt={itemTitle(item)}
                          loading="lazy"
                          className={`size-full object-cover transition-transform duration-300 ${
                            selected ? "scale-[1.02]" : "group-hover:scale-105"
                          }`}
                        />
                        {selected ? (
                          <span className="absolute inset-0 bg-teal-900/12" aria-hidden="true" />
                        ) : null}
                        <span
                          aria-hidden="true"
                          className={`absolute top-1.5 left-1.5 flex size-5 items-center justify-center rounded-full font-mono text-[11px] font-semibold tabular-nums transition ${
                            selected
                              ? "bg-teal-700 text-white shadow-xs"
                              : "border border-white/80 bg-stone-950/35 text-transparent group-hover:bg-stone-950/55"
                          }`}
                        >
                          {selected ? selectedIdx + 1 : ""}
                        </span>
                        <span className="absolute inset-x-0 bottom-0 truncate bg-gradient-to-t from-stone-950/75 via-stone-950/35 to-transparent px-1.5 pt-4 pb-1 text-[11px] font-medium text-white">
                          {itemTitle(item)}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => openLightbox(item)}
                        aria-label={`预览 ${itemTitle(item)}`}
                        title="放大预览"
                        className="absolute top-1.5 right-1.5 flex size-6 cursor-pointer items-center justify-center rounded-full bg-stone-950/55 text-white opacity-0 transition hover:bg-stone-950/80 group-hover:opacity-100 focus-visible:opacity-100"
                      >
                        <Maximize2 className="size-3" aria-hidden="true" />
                      </button>
                    </div>
                  );
                })}

                {nextCursor ? (
                  <button
                    type="button"
                    onClick={loadMoreRecent}
                    disabled={loadingMore}
                    className="flex aspect-square w-full cursor-pointer flex-col items-center justify-center gap-1 rounded-xl border border-dashed border-stone-900/15 bg-white/70 text-xs font-medium text-stone-600 transition hover:border-teal-700/35 hover:bg-white hover:text-teal-900 disabled:cursor-wait disabled:opacity-60"
                  >
                    {loadingMore ? (
                      <Loader2 className="size-4 animate-spin text-teal-700" aria-hidden="true" />
                    ) : (
                      <Plus className="size-4 text-teal-700" aria-hidden="true" />
                    )}
                    <span>{loadingMore ? "加载中" : "加载更多"}</span>
                  </button>
                ) : null}
              </div>
            </div>
          ) : null}

          {/* Collapsed Last Work Ribbon */}
          {showLastWorkRibbon && latestImage ? (
            <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-stone-900/8 bg-stone-900/[0.025] px-3.5 py-2">
              <div className="flex min-w-0 items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => openLightbox(latestImage)}
                  aria-label={`预览上次创作 ${itemTitle(latestImage)}`}
                  className="group relative size-9 shrink-0 cursor-pointer overflow-hidden rounded-lg border border-stone-900/10 bg-stone-200/70"
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={imageSrc(latestImage.key)}
                    alt={itemTitle(latestImage)}
                    className="size-full object-cover transition-transform duration-300 group-hover:scale-105"
                  />
                </button>
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 text-xs">
                    <span className="inline-flex shrink-0 items-center gap-1 font-medium text-stone-500">
                      <History className="size-3 text-teal-700" aria-hidden="true" />
                      上次创作
                    </span>
                    <span className="truncate font-semibold text-stone-900" title={itemTitle(latestImage)}>
                      {itemTitle(latestImage)}
                    </span>
                    <Pill className={`hidden shrink-0 gap-1 sm:inline-flex ${sourcePillTone(latestImage)}`}>
                      {latestImage.source === "user" ? (
                        <User size={10} aria-hidden="true" />
                      ) : (
                        <Sparkles size={10} aria-hidden="true" />
                      )}
                      {sourceLabel(latestImage)}
                    </Pill>
                    <span className="hidden shrink-0 font-mono text-[11px] text-stone-400 tabular-nums md:inline">
                      · {formatShortTime(latestImage.createdAt)}
                    </span>
                  </div>
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-1.5">
                <button
                  type="button"
                  onClick={attachLatest}
                  className="cursor-pointer rounded-lg border border-stone-900/10 bg-white px-2.5 py-1 text-xs font-medium text-stone-700 transition hover:border-teal-700/30 hover:text-teal-900"
                >
                  引用
                </button>
                {recentList.length > 1 ? (
                  <button
                    type="button"
                    onClick={togglePicker}
                    className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-stone-900/10 bg-white px-2.5 py-1 text-xs font-medium text-stone-700 transition hover:border-teal-700/30 hover:text-teal-900"
                  >
                    <Images className="size-3 text-teal-700" aria-hidden="true" />
                    多选近期作品
                  </button>
                ) : null}
                <Link
                  href={buildFolderEditHref("/workspace/images", [latestImage.key])}
                  className="inline-flex items-center gap-1 rounded-lg bg-teal-700/10 px-2.5 py-1 text-xs font-medium text-teal-900 transition hover:bg-teal-700 hover:text-white"
                >
                  <WandSparkles className="size-3" aria-hidden="true" />
                  继续编辑
                </Link>
                <button
                  type="button"
                  onClick={() => setDismissedLastWork(true)}
                  aria-label="收起上次创作提示"
                  title="收起"
                  className="cursor-pointer rounded-lg p-1 text-stone-400 transition hover:bg-stone-900/6 hover:text-stone-700"
                >
                  <X className="size-3.5" aria-hidden="true" />
                </button>
              </div>
            </div>
          ) : null}

          {/* Main Prompt Area */}
          <div className="p-3.5">
            <textarea
              ref={promptRef}
              rows={4}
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

            {/* Bottom Controls Bar */}
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-stone-900/8 pt-3">
              <div className="flex flex-wrap items-center gap-1.5 text-xs">
                {imageModels.length > 0 && (
                  <label className="inline-flex max-w-[220px] cursor-pointer items-center gap-1.5 rounded-xl bg-stone-900/[0.045] px-2.5 py-1.5 font-medium text-stone-700 transition hover:bg-teal-700/10 hover:text-teal-900">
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

              <div className="flex flex-wrap items-center gap-2">
                {recentList.length > 0 ? (
                  <button
                    type="button"
                    onClick={togglePicker}
                    aria-expanded={pickerOpen}
                    className={`inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-xl border px-3 text-xs font-medium transition ${
                      pickerOpen || attachedItems.length > 0
                        ? "border-teal-700/30 bg-teal-700/10 text-teal-900"
                        : "border-stone-900/10 bg-white/80 text-stone-700 hover:border-teal-700/25 hover:bg-white hover:text-teal-900"
                    }`}
                  >
                    <Images className="size-3.5 text-teal-700" aria-hidden="true" />
                    <span>近期作品</span>
                    {attachedItems.length > 0 ? (
                      <span className="rounded-md bg-teal-700 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-white tabular-nums">
                        {attachedItems.length}
                      </span>
                    ) : null}
                    {pickerOpen ? (
                      <ChevronUp className="size-3.5 text-teal-700" aria-hidden="true" />
                    ) : (
                      <ChevronDown className="size-3.5 text-stone-400" aria-hidden="true" />
                    )}
                  </button>
                ) : null}
                <Link href="/workspace/images/folder" className="btn-ghost h-9 px-3 text-xs">
                  <FolderOpen className="size-3.5 text-teal-700" aria-hidden="true" />
                  图片文件夹
                </Link>
                <button type="submit" className="btn-primary h-9 px-4 text-xs font-semibold">
                  <Sparkles className="size-3.5" aria-hidden="true" />
                  <span>{submitLabel}</span>
                  <span className="hidden rounded bg-white/15 px-1.5 py-0.5 font-mono text-[11px] sm:inline">⌘↵</span>
                </button>
              </div>
            </div>
          </div>
        </form>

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
      </section>

      {/* Lightbox Modal for Work Preview */}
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
                    toggleAttachItem(previewItem);
                    closeLightbox();
                  }}
                  className="btn-ghost h-9 px-3.5 text-xs font-medium"
                >
                  {previewIndex >= 0 ? `移出参考图 (#${previewIndex + 1})` : "加入参考图"}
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
