"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { Download, FolderOpen, ImagePlus, Loader2, Maximize2, RefreshCw, Trash2, X } from "lucide-react";
import { EmptyState, PageHeader, Pill } from "./ui";
import type { SavedImageItem } from "@/lib/gateway/image-storage";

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

export function ImageFolder({ initialItems, initialCursor, storageAvailable, isAdmin, users = [] }: ImageFolderProps) {
  const [items, setItems] = useState<SavedImageItem[]>(initialItems);
  const [nextCursor, setNextCursor] = useState<string | null>(initialCursor);
  const [available, setAvailable] = useState(storageAvailable);
  const [selectedUserId, setSelectedUserId] = useState("");
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [deletingKey, setDeletingKey] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [previewItem, setPreviewItem] = useState<SavedImageItem | null>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);

  const userNameMap = new Map(users.map((u) => [u.id, u.name]));
  const createHref = isAdmin ? "/images" : "/console/images";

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
    <>
      <PageHeader
        title="图片文件夹"
        description={isAdmin ? "查看并管理所有用户生成和编辑后自动保存的图片" : "自动保存你生成与编辑成功的图片，随时预览或下载"}
        action={
          <div className="flex flex-wrap items-center gap-2">
            {isAdmin && users.length > 0 && (
              <select
                aria-label="按用户筛选"
                value={selectedUserId}
                disabled={loading}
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
            <button
              type="button"
              disabled={loading}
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

      {!available ? (
        <div className="glass">
          <EmptyState
            icon={<FolderOpen className="size-5" />}
            title="未检测到 R2 图片存储绑定"
            hint="请在 Cloudflare Workers 中绑定 IMAGE_RESULTS（R2 Bucket），生成或编辑成功后的图片会自动保存到该文件夹。"
          />
        </div>
      ) : items.length === 0 ? (
        <div className="glass">
          <EmptyState
            icon={<FolderOpen className="size-5" />}
            title="图片文件夹还是空的"
            hint="在图片创作页或通过 API 生成 / 编辑图片后，成品会自动保存在这里。"
          />
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {items.map((item) => {
              const owner = isAdmin ? (userNameMap.get(item.userId) ?? item.userId.slice(0, 8)) : null;
              const deleting = deletingKey === item.key;
              return (
                <figure key={item.key} className="glass group flex flex-col overflow-hidden">
                  <button
                    type="button"
                    onClick={() => openPreview(item)}
                    className="relative aspect-square w-full cursor-zoom-in overflow-hidden bg-zinc-950/5"
                    aria-label={`预览图片 ${item.model ?? ""}`}
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={imageUrl(item.key)}
                      alt={item.model ?? "生成图片"}
                      loading="lazy"
                      className="size-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                    />
                    <span className="pointer-events-none absolute top-2.5 right-2.5 rounded-full bg-black/55 p-1.5 text-white opacity-0 transition-opacity group-hover:opacity-100">
                      <Maximize2 size={14} />
                    </span>
                  </button>
                  <figcaption className="flex flex-1 flex-col gap-2 p-3 text-xs">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {item.operation && (
                        <Pill className={item.operation === "edits" ? "text-violet-700" : "text-sky-700"}>
                          {item.operation === "edits" ? "编辑" : "生成"}
                        </Pill>
                      )}
                      {item.model && <span className="truncate font-medium text-zinc-800" title={item.model}>{item.model}</span>}
                    </div>
                    <div className="flex items-center justify-between text-[11px] text-zinc-500">
                      <span>{owner ? `${owner} · ` : ""}{formatTime(item.createdAt)}</span>
                      <span className="tabular-nums">{formatBytes(item.size)}</span>
                    </div>
                    <div className="mt-auto flex items-center justify-end gap-1.5 pt-1">
                      <a href={imageUrl(item.key, true)} download className="btn-ghost h-7 px-2.5 text-xs">
                        <Download size={13} />
                        下载
                      </a>
                      <button
                        type="button"
                        disabled={deleting}
                        onClick={() => void handleDelete(item.key)}
                        aria-label="删除图片"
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
            <button
              type="button"
              aria-label="关闭预览"
              onClick={() => {
                dialogRef.current?.close();
                setPreviewItem(null);
              }}
              className="absolute top-3 right-3 rounded-full bg-black/60 p-2 text-white hover:bg-black/80"
            >
              <X size={18} />
            </button>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={imageUrl(previewItem.key)}
              alt={previewItem.model ?? "生成图片"}
              className="max-h-[88dvh] max-w-[92vw] rounded-xl object-contain"
            />
          </div>
        )}
      </dialog>
    </>
  );
}
