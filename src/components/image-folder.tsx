"use client";

import { useRef, useState, type DragEvent, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Check,
  CheckSquare,
  Download,
  FolderOpen,
  ImagePlus,
  Loader2,
  Maximize2,
  Pencil,
  RefreshCw,
  Sparkles,
  Trash2,
  Upload,
  User,
  WandSparkles,
  X,
} from "lucide-react";
import { EmptyState, PageHeader, Pill } from "./ui";
import type { SavedImageItem, SavedImageSource } from "@/lib/gateway/image-storage";
import { buildFolderEditHref, MAX_UPLOAD_IMAGES, selectUploadFiles } from "@/lib/image-upload";

export interface FolderUserOption {
  id: string;
  name: string;
}

export interface ImageFolderProps {
  initialItems: SavedImageItem[];
  initialCursor: string | null;
  storageAvailable: boolean;
  isAdmin: boolean;
  users?: FolderUserOption[];
}

type SourceFilter = "all" | SavedImageSource;

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatTime(iso: string): string {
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

function imageUrl(key: string, download = false): string {
  const params = new URLSearchParams({ key });
  if (download) params.set("download", "1");
  return `/api/images/folder?${params.toString()}`;
}

function displayTitle(item: SavedImageItem): string {
  return item.name || item.model || (item.source === "user" ? "上传图片" : "未命名图片");
}

function sourceLabel(item: SavedImageItem): string {
  if (item.source === "user") return "用户";
  if (item.operation === "edits") return "AI 编辑";
  if (item.operation === "generations") return "AI 生成";
  return "AI";
}

export function ImageFolder({ initialItems, initialCursor, storageAvailable, isAdmin, users = [] }: ImageFolderProps) {
  const router = useRouter();
  const [items, setItems] = useState<SavedImageItem[]>(initialItems);
  const [nextCursor, setNextCursor] = useState<string | null>(initialCursor);
  const [available, setAvailable] = useState(storageAvailable);
  const [selectedUserId, setSelectedUserId] = useState("");
  const [sourceFilter, setSourceFilter] = useState<SourceFilter>("all");
  const [selectedKeys, setSelectedKeys] = useState<string[]>([]);
  const [selectMode, setSelectMode] = useState(false);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [deletingKey, setDeletingKey] = useState<string | null>(null);
  const [renamingKey, setRenamingKey] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState("");
  const [savingRename, setSavingRename] = useState(false);
  const [error, setError] = useState("");
  const [previewItem, setPreviewItem] = useState<SavedImageItem | null>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const dragDepthRef = useRef(0);

  const userNameMap = new Map(users.map((u) => [u.id, u.name]));
  const createHref = isAdmin ? "/images" : "/console/images";
  const visibleItems = sourceFilter === "all" ? items : items.filter((item) => item.source === sourceFilter);
  const hasSelection = selectedKeys.length > 0;
  const selecting = selectMode || hasSelection;

  function toggleSelect(key: string) {
    setError("");
    setSelectedKeys((prev) => {
      const idx = prev.indexOf(key);
      if (idx >= 0) return prev.filter((k) => k !== key);
      if (prev.length >= MAX_UPLOAD_IMAGES) {
        setError(`最多同时选择 ${MAX_UPLOAD_IMAGES} 张图片进行创作。`);
        return prev;
      }
      return [...prev, key];
    });
  }

  function clearSelection() {
    setSelectedKeys([]);
    setSelectMode(false);
    setError("");
  }

  function openInStudio(keys: readonly string[]) {
    if (!keys.length) return;
    router.push(buildFolderEditHref(createHref, keys));
  }

  function openUploadPicker() {
    if (!available || uploading) return;
    fileInputRef.current?.click();
  }

  async function handleUploadFiles(fileList: FileList | File[]) {
    if (!available || uploading) return;
    const { accepted, error: selectionError } = selectUploadFiles(Array.from(fileList), 0, MAX_UPLOAD_IMAGES);
    if (accepted.length === 0) {
      if (selectionError) setError(selectionError);
      return;
    }

    setUploading(true);
    setError(selectionError);
    try {
      const form = new FormData();
      for (const file of accepted) form.append("files", file);
      if (isAdmin && selectedUserId) form.set("userId", selectedUserId);

      const res = await fetch("/api/images/folder", {
        method: "POST",
        body: form,
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.ok) {
        setError(data?.error?.message || `上传失败（HTTP ${res.status}）`);
        return;
      }

      const uploaded: SavedImageItem[] = Array.isArray(data.items) ? data.items : [];
      if (uploaded.length > 0) {
        setAvailable(true);
        setItems((prev) => {
          const uploadedKeys = new Set(uploaded.map((item) => item.key));
          return [...uploaded, ...prev.filter((item) => !uploadedKeys.has(item.key))];
        });
        if (sourceFilter === "ai") setSourceFilter("all");
      }

      const messages: string[] = [];
      if (selectionError) messages.push(selectionError);
      if (Array.isArray(data.errors) && data.errors.length > 0) {
        messages.push(...data.errors.map((msg: unknown) => String(msg)));
      }
      setError(messages.join("；"));
    } catch (err) {
      setError(err instanceof Error ? err.message : "上传图片失败");
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  }

  function handleDragEnter(event: DragEvent<HTMLDivElement>) {
    if (!available || uploading || !event.dataTransfer.types.includes("Files")) return;
    event.preventDefault();
    dragDepthRef.current += 1;
    setIsDragging(true);
  }

  function handleDragOver(event: DragEvent<HTMLDivElement>) {
    if (!available || uploading || !event.dataTransfer.types.includes("Files")) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "copy";
  }

  function handleDragLeave(event: DragEvent<HTMLDivElement>) {
    if (!available || !event.dataTransfer.types.includes("Files")) return;
    event.preventDefault();
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) setIsDragging(false);
  }

  function handleDrop(event: DragEvent<HTMLDivElement>) {
    if (!available || uploading) return;
    event.preventDefault();
    dragDepthRef.current = 0;
    setIsDragging(false);
    if (event.dataTransfer.files.length > 0) {
      void handleUploadFiles(event.dataTransfer.files);
    }
  }

  function startRename(item: SavedImageItem) {
    if (savingRename) return;
    setError("");
    setRenamingKey(item.key);
    setRenameDraft(item.name ?? item.model ?? "");
  }

  function cancelRename() {
    if (savingRename) return;
    setRenamingKey(null);
    setRenameDraft("");
  }

  async function submitRename(event: FormEvent<HTMLFormElement>, key: string) {
    event.preventDefault();
    if (savingRename) return;
    const trimmed = renameDraft.trim();
    if (!trimmed) {
      setError("图片名称不能为空。");
      return;
    }
    setSavingRename(true);
    setError("");
    try {
      const res = await fetch("/api/images/folder", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ key, name: trimmed }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.ok) {
        setError(data?.error?.message || `重命名失败（HTTP ${res.status}）`);
        return;
      }
      const nextName = String(data.name);
      setItems((prev) => prev.map((item) => (item.key === key ? { ...item, name: nextName } : item)));
      setPreviewItem((prev) => (prev?.key === key ? { ...prev, name: nextName } : prev));
      setRenamingKey(null);
      setRenameDraft("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "重命名图片失败");
    } finally {
      setSavingRename(false);
    }
  }

  async function fetchFolder(opts: { cursor?: string; userId?: string; append?: boolean } = {}) {
    const { cursor, userId = selectedUserId, append = false } = opts;
    if (append) setLoadingMore(true);
    else setLoading(true);
    setError("");
    try {
      const params = new URLSearchParams({ limit: "24" });
      if (cursor) params.set("cursor", cursor);
      if (isAdmin && userId) params.set("userId", userId);
      const res = await fetch(`/api/images/folder?${params.toString()}`, { cache: "no-store" });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data) {
        setError(data?.error?.message || `加载失败（HTTP ${res.status}）`);
        return;
      }
      setAvailable(Boolean(data.storageAvailable));
      setNextCursor(data.nextCursor ?? null);
      setItems((prev) => (append ? [...prev, ...(data.items ?? [])] : (data.items ?? [])));
      if (!append) {
        setSelectedKeys([]);
        setRenamingKey(null);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "加载图片文件夹失败");
    } finally {
      setLoading(false);
      setLoadingMore(false);
    }
  }

  async function handleDelete(key: string) {
    if (deletingKey) return;
    setDeletingKey(key);
    setError("");
    try {
      const res = await fetch(`/api/images/folder?key=${encodeURIComponent(key)}`, { method: "DELETE" });
      if (!res.ok) {
        const data = await res.json().catch(() => null);
        setError(data?.error?.message || `删除失败（HTTP ${res.status}）`);
        return;
      }
      setItems((prev) => prev.filter((item) => item.key !== key));
      setSelectedKeys((prev) => prev.filter((k) => k !== key));
      if (renamingKey === key) setRenamingKey(null);
      if (previewItem?.key === key) {
        dialogRef.current?.close();
        setPreviewItem(null);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "删除图片失败");
    } finally {
      setDeletingKey(null);
    }
  }

  function openPreview(item: SavedImageItem) {
    setPreviewItem(item);
    dialogRef.current?.showModal();
  }

  return (
    <div
      className="relative"
      onDragEnter={handleDragEnter}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept="image/png,image/jpeg,image/webp"
        className="hidden"
        onChange={(e) => {
          if (e.target.files?.length) void handleUploadFiles(e.target.files);
        }}
      />

      {isDragging && (
        <div className="pointer-events-none fixed inset-4 z-50 flex items-center justify-center rounded-3xl border-2 border-dashed border-violet-500 bg-violet-50/90 backdrop-blur-sm">
          <div className="flex flex-col items-center gap-2 text-center text-violet-800">
            <Upload className="size-8" />
            <div className="text-base font-semibold">松开即可上传图片到文件夹</div>
            <div className="text-xs text-violet-600">支持 PNG、JPG、WebP，单张不超过 20 MB，单次最多 {MAX_UPLOAD_IMAGES} 张</div>
          </div>
        </div>
      )}

      <PageHeader
        title="图片文件夹"
        description={isAdmin ? "查看并管理所有用户保存或上传的图片，可直接编辑、重命名或按顺序多选创作新图" : "保存你上传与 AI 生成/编辑的图片，可直接编辑、重命名或按顺序多选创作新图"}
        action={
          <div className="flex flex-wrap items-center gap-2">
            {isAdmin && users.length > 0 && (
              <select
                aria-label="按用户筛选"
                value={selectedUserId}
                disabled={loading || uploading}
                onChange={(e) => {
                  const next = e.target.value;
                  setSelectedUserId(next);
                  void fetchFolder({ userId: next });
                }}
                className="h-9 rounded-xl border border-zinc-900/10 bg-white/80 px-3 text-xs text-zinc-700 outline-none focus:border-violet-400"
              >
                <option value="">全部用户</option>
                {users.map((u) => (
                  <option key={u.id} value={u.id}>{u.name}</option>
                ))}
              </select>
            )}
            {available && (items.length > 0 || sourceFilter !== "all") && (
              <select
                aria-label="按来源筛选"
                value={sourceFilter}
                onChange={(e) => setSourceFilter(e.target.value as SourceFilter)}
                className="h-9 rounded-xl border border-zinc-900/10 bg-white/80 px-3 text-xs text-zinc-700 outline-none focus:border-violet-400"
              >
                <option value="all">全部来源</option>
                <option value="ai">AI</option>
                <option value="user">用户上传</option>
              </select>
            )}
            {available && (
              <button
                type="button"
                disabled={uploading}
                onClick={openUploadPicker}
                className="btn-ghost h-9 px-3 text-xs"
              >
                {uploading ? <Loader2 size={14} className="animate-spin" /> : <Upload size={14} />}
                {uploading ? "上传中…" : "上传图片"}
              </button>
            )}
            {visibleItems.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  if (selecting) clearSelection();
                  else setSelectMode(true);
                }}
                className={`btn-ghost h-9 px-3 text-xs ${selecting ? "border-violet-400 bg-violet-50 text-violet-700" : ""}`}
              >
                <CheckSquare size={14} />
                {selecting ? "退出多选" : "多选创作"}
              </button>
            )}
            <button
              type="button"
              disabled={loading || uploading}
              onClick={() => void fetchFolder()}
              className="btn-ghost h-9 px-3 text-xs"
            >
              <RefreshCw size={14} className={loading ? "animate-spin" : ""} />
              刷新
            </button>
            <Link href={createHref} className="btn-primary h-9 px-3.5 text-xs">
              <ImagePlus size={14} />
              图片创作
            </Link>
          </div>
        }
      />

      {error && (
        <p role="alert" className="mb-4 rounded-xl bg-rose-50 px-4 py-3 text-sm text-rose-700">
          {error}
        </p>
      )}

      {selecting && items.length > 0 && (
        <div className="glass mb-4 flex flex-wrap items-center gap-3 px-4 py-3">
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2 text-xs text-zinc-600">
            <span className="font-medium text-zinc-800">
              {hasSelection ? `已按顺序选择 ${selectedKeys.length} / ${MAX_UPLOAD_IMAGES} 张` : "点击图片按顺序选择（1、2、3…）"}
            </span>
            {hasSelection && (
              <div className="flex flex-wrap items-center gap-1.5">
                {selectedKeys.map((key, idx) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => toggleSelect(key)}
                    title={`点击移除第 ${idx + 1} 张`}
                    className="group/chip relative size-8 overflow-hidden rounded-lg ring-1 ring-violet-400/60"
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={imageUrl(key)} alt={`已选第 ${idx + 1} 张`} className="size-full object-cover" />
                    <span className="absolute inset-0 flex items-center justify-center bg-black/45 text-[10px] font-semibold text-white group-hover/chip:bg-rose-600/80">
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
              onClick={() => openInStudio(selectedKeys)}
              className="btn-primary h-8 px-3.5 text-xs disabled:opacity-50"
            >
              <WandSparkles size={13} />
              {selectedKeys.length > 1 ? `用这 ${selectedKeys.length} 张图创作` : "编辑所选图片"}
            </button>
          </div>
        </div>
      )}

      {!available ? (
        <div className="glass">
          <EmptyState
            icon={<FolderOpen className="size-5" />}
            title="未检测到 R2 图片存储绑定"
            hint="请在 Cloudflare Workers 中绑定 IMAGE_RESULTS（R2 Bucket），上传、生成或编辑成功后的图片会自动保存到该文件夹。"
          />
        </div>
      ) : items.length === 0 ? (
        <div className="glass flex flex-col items-center pb-12">
          <EmptyState
            icon={<FolderOpen className="size-5" />}
            title="图片文件夹还是空的"
            hint="点击下方上传本地 PNG / JPG / WebP 图片（也支持拖拽上传），或在图片创作页生成 / 编辑后自动保存。"
          />
          <button
            type="button"
            disabled={uploading}
            onClick={openUploadPicker}
            className="btn-primary -mt-8 h-9 px-4 text-xs"
          >
            {uploading ? <Loader2 size={14} className="animate-spin" /> : <Upload size={14} />}
            {uploading ? "上传中…" : "上传图片"}
          </button>
        </div>
      ) : visibleItems.length === 0 ? (
        <div className="glass flex flex-col items-center pb-12">
          <EmptyState
            icon={<FolderOpen className="size-5" />}
            title={sourceFilter === "user" ? "暂无用户上传的图片" : "暂无 AI 生成或编辑的图片"}
            hint="你可以切换来源筛选，或直接上传新图片到文件夹。"
          />
          <button
            type="button"
            onClick={() => setSourceFilter("all")}
            className="btn-ghost -mt-8 h-9 px-4 text-xs"
          >
            查看全部来源
          </button>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {visibleItems.map((item) => {
              const owner = isAdmin ? (userNameMap.get(item.userId) ?? item.userId.slice(0, 8)) : null;
              const deleting = deletingKey === item.key;
              const isRenaming = renamingKey === item.key;
              const orderIndex = selectedKeys.indexOf(item.key);
              const isSelected = orderIndex >= 0;
              const title = displayTitle(item);
              const isUserUpload = item.source === "user";
              return (
                <figure
                  key={item.key}
                  className={`glass group flex flex-col overflow-hidden transition-shadow ${isSelected ? "ring-2 ring-violet-500" : ""}`}
                >
                  <div className="relative aspect-square w-full overflow-hidden bg-zinc-950/5">
                    <button
                      type="button"
                      onClick={() => (selecting ? toggleSelect(item.key) : openPreview(item))}
                      className={`size-full ${selecting ? "cursor-pointer" : "cursor-zoom-in"}`}
                      aria-label={selecting ? `${isSelected ? "取消选择" : "选择"}图片 ${title}` : `预览图片 ${title}`}
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={imageUrl(item.key)}
                        alt={title}
                        loading="lazy"
                        className="size-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                      />
                    </button>
                    <button
                      type="button"
                      onClick={() => toggleSelect(item.key)}
                      aria-pressed={isSelected}
                      aria-label={isSelected ? `已选为第 ${orderIndex + 1} 张，点击取消` : "按顺序加入多图创作"}
                      title={isSelected ? `第 ${orderIndex + 1} 张（点击取消）` : "选择用于多图创作"}
                      className={`absolute top-2.5 left-2.5 flex size-7 items-center justify-center rounded-full border-2 text-xs font-semibold transition ${
                        isSelected
                          ? "border-white bg-violet-600 text-white shadow-md"
                          : selecting
                            ? "border-white/90 bg-black/45 text-white hover:bg-violet-600/80"
                            : "border-white/80 bg-black/35 text-white opacity-0 group-hover:opacity-100 focus-visible:opacity-100 hover:bg-violet-600/80"
                      }`}
                    >
                      {isSelected ? orderIndex + 1 : ""}
                    </button>
                    <button
                      type="button"
                      onClick={() => openPreview(item)}
                      aria-label="大图预览"
                      className="absolute top-2.5 right-2.5 rounded-full bg-black/55 p-1.5 text-white opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100 hover:bg-black/75"
                    >
                      <Maximize2 size={14} />
                    </button>
                  </div>
                  <figcaption className="flex flex-1 flex-col gap-2 p-3 text-xs">
                    {isRenaming ? (
                      <form onSubmit={(e) => void submitRename(e, item.key)} className="flex items-center gap-1">
                        <input
                          type="text"
                          value={renameDraft}
                          maxLength={80}
                          autoFocus
                          disabled={savingRename}
                          aria-label="图片名称"
                          placeholder="输入图片名称"
                          onChange={(e) => setRenameDraft(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === "Escape") {
                              e.preventDefault();
                              cancelRename();
                            }
                          }}
                          className="h-7 min-w-0 flex-1 rounded-lg border border-violet-300 bg-white px-2 text-xs text-zinc-800 outline-none focus:border-violet-500"
                        />
                        <button
                          type="submit"
                          disabled={savingRename}
                          aria-label="保存名称"
                          className="btn-primary h-7 px-2 text-xs"
                        >
                          {savingRename ? <Loader2 size={12} className="animate-spin" /> : <Check size={12} />}
                        </button>
                        <button
                          type="button"
                          disabled={savingRename}
                          onClick={cancelRename}
                          aria-label="取消重命名"
                          className="btn-ghost h-7 px-1.5 text-xs"
                        >
                          <X size={12} />
                        </button>
                      </form>
                    ) : (
                      <div className="flex items-center gap-1.5">
                        <Pill
                          className={`shrink-0 gap-1 ${
                            isUserUpload
                              ? "border-emerald-500/20 bg-emerald-50/90 text-emerald-700"
                              : item.operation === "edits"
                                ? "border-violet-500/20 bg-violet-50/90 text-violet-700"
                                : "border-sky-500/20 bg-sky-50/90 text-sky-700"
                          }`}
                        >
                          {isUserUpload ? <User size={11} /> : <Sparkles size={11} />}
                          {sourceLabel(item)}
                        </Pill>
                        <span className="min-w-0 flex-1 truncate font-medium text-zinc-800" title={title}>
                          {title}
                        </span>
                      </div>
                    )}
                    {item.name && item.model && !isRenaming && (
                      <div className="truncate text-[11px] text-zinc-500" title={item.model}>
                        {item.model}
                      </div>
                    )}
                    <div className="flex items-center justify-between text-[11px] text-zinc-500">
                      <span>{owner ? `${owner} · ` : ""}{formatTime(item.createdAt)}</span>
                      <span className="tabular-nums">{formatBytes(item.size)}</span>
                    </div>
                    <div className="mt-auto flex items-center justify-end gap-1 pt-1">
                      <Link
                        href={buildFolderEditHref(createHref, [item.key])}
                        className="btn-ghost h-7 px-2 text-xs text-violet-700 hover:bg-violet-50"
                      >
                        <WandSparkles size={13} />
                        编辑
                      </Link>
                      <button
                        type="button"
                        disabled={savingRename}
                        onClick={() => startRename(item)}
                        aria-label="重命名图片"
                        title="重命名"
                        className="btn-ghost h-7 px-2 text-xs"
                      >
                        <Pencil size={13} />
                      </button>
                      <a
                        href={imageUrl(item.key, true)}
                        download
                        aria-label="下载图片"
                        title="下载"
                        className="btn-ghost h-7 px-2 text-xs"
                      >
                        <Download size={13} />
                      </a>
                      <button
                        type="button"
                        disabled={deleting}
                        onClick={() => void handleDelete(item.key)}
                        aria-label="删除图片"
                        title="删除"
                        className="btn-ghost h-7 px-2 text-xs text-rose-600 hover:bg-rose-50"
                      >
                        {deleting ? <Loader2 size={13} className="animate-spin" /> : <Trash2 size={13} />}
                      </button>
                    </div>
                  </figcaption>
                </figure>
              );
            })}
          </div>

          {nextCursor && (
            <div className="mt-6 flex justify-center">
              <button
                type="button"
                disabled={loadingMore}
                onClick={() => void fetchFolder({ cursor: nextCursor, append: true })}
                className="btn-ghost h-9 px-5 text-xs"
              >
                {loadingMore ? <Loader2 size={14} className="animate-spin" /> : null}
                {loadingMore ? "加载中…" : "加载更多"}
              </button>
            </div>
          )}
        </>
      )}

      <dialog
        ref={dialogRef}
        aria-label="大图预览"
        className="m-auto rounded-2xl bg-transparent p-0 backdrop:bg-zinc-950/80"
        onClick={() => {
          dialogRef.current?.close();
          setPreviewItem(null);
        }}
      >
        {previewItem && (
          <div className="relative" onClick={(e) => e.stopPropagation()}>
            <div className="absolute top-3 left-3 flex items-center gap-1.5 rounded-full bg-black/60 px-3 py-1.5 text-xs font-medium text-white backdrop-blur-sm">
              {previewItem.source === "user" ? <User size={13} className="text-emerald-300" /> : <Sparkles size={13} className="text-violet-300" />}
              <span>{previewItem.source === "user" ? "用户上传" : sourceLabel(previewItem)}</span>
              <span className="max-w-[40vw] truncate text-white/80">· {displayTitle(previewItem)}</span>
            </div>
            <div className="absolute top-3 right-3 flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  const target = previewItem.key;
                  dialogRef.current?.close();
                  setPreviewItem(null);
                  openInStudio([target]);
                }}
                className="inline-flex items-center gap-1.5 rounded-full bg-violet-600 px-3.5 py-2 text-xs font-medium text-white shadow-lg hover:bg-violet-500"
              >
                <WandSparkles size={14} />
                编辑这张图
              </button>
              <button
                type="button"
                aria-label="关闭预览"
                onClick={() => {
                  dialogRef.current?.close();
                  setPreviewItem(null);
                }}
                className="rounded-full bg-black/60 p-2 text-white hover:bg-black/80"
              >
                <X size={18} />
              </button>
            </div>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={imageUrl(previewItem.key)}
              alt={displayTitle(previewItem)}
              className="max-h-[88dvh] max-w-[92vw] rounded-xl object-contain"
            />
          </div>
        )}
      </dialog>
    </div>
  );
}
