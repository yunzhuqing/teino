"use client";

import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import {
  AlertCircle, ChevronDown, Coins, Download, ExternalLink, Frame, ImagePlus, Layers,
  Loader2, Maximize2, Scan, SlidersHorizontal, Sparkles, WandSparkles, X,
} from "lucide-react";
import { ImageInspiration, StudioIntro } from "./image-inspiration";
import styles from "./image-playground.module.css";
import { imagePreset, imagePresetForSize, imageSizePresets } from "@/lib/image-sizes";
import { resultFile, resultSource, type ResultImage } from "@/lib/image-result";
import { ALLOWED_IMAGE_TYPES, buildImageEditFormData, MAX_UPLOAD_IMAGES, selectUploadFiles } from "@/lib/image-upload";
import type { ImagePlaygroundData } from "@/lib/playground";

interface GroundingSource {
  title: string;
  uri: string;
}

interface ImageErrorResponse {
  error?: { message?: string };
}

interface UploadedImage {
  id: string;
  file: File;
  url: string;
  resultIndex: number | null;
}

const SIZES = ["auto", "1024x1024", "1536x1024", "1024x1536", "1792x1024", "1024x1792"];
const QUALITIES = [
  { value: "", label: "模型默认" },
  { value: "auto", label: "自动" },
  { value: "low", label: "低" },
  { value: "medium", label: "中" },
  { value: "high", label: "高" },
  { value: "standard", label: "标准（DALL·E）" },
  { value: "hd", label: "高清（DALL·E）" },
];
const FORMATS = [
  { value: "", label: "默认" },
  { value: "b64_json", label: "内嵌图片（Base64）" },
  { value: "url", label: "临时链接（URL）" },
];

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === "string" ? reader.result : "";
      const idx = result.indexOf(",");
      resolve(idx >= 0 ? result.slice(idx + 1) : result);
    };
    reader.onerror = () => reject(reader.error ?? new Error("读取图片失败"));
    reader.readAsDataURL(file);
  });
}

function decodeProvider(value: string | null): string | null {
  if (!value) return null;
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

export function ImagePlayground({
  models,
  keys,
  initialImageKeys = [],
  initialPrompt = "",
  initialModel,
  initialAspectRatio = "",
  initialResolution = "",
}: ImagePlaygroundData & {
  initialImageKeys?: string[];
  initialPrompt?: string;
  initialModel?: string;
  initialAspectRatio?: string;
  initialResolution?: string;
}) {
  const resolvedInitialModel =
    initialModel && models.some((m) => m.name === initialModel) ? initialModel : (models[0]?.name ?? "");
  const initialModelMeta = models.find((m) => m.name === resolvedInitialModel);
  const initialProfile =
    initialModelMeta?.protocol === "gemini_generate_content" ? "nano" : (initialModelMeta?.sizeProfile ?? null);
  const initialPresets = initialProfile ? imageSizePresets(initialProfile) : null;
  const safeInitialRatio =
    initialPresets &&
    (initialPresets.aspectRatios.includes(initialAspectRatio) ||
      (initialModelMeta?.protocol === "gemini_generate_content" && initialAspectRatio === "21:9"))
      ? initialAspectRatio
      : "";
  const safeInitialRes = initialPresets && initialPresets.resolutions.includes(initialResolution) ? initialResolution : "";

  const [model, setModel] = useState(resolvedInitialModel);
  const [keyId, setKeyId] = useState(keys[0]?.id ?? "");
  const [prompt, setPrompt] = useState(initialPrompt);
  const [size, setSize] = useState("auto");
  const [quality, setQuality] = useState("");
  const [format, setFormat] = useState("");
  const [aspectRatio, setAspectRatio] = useState(safeInitialRatio);
  const [imageSize, setImageSize] = useState(safeInitialRes);
  const [useWebSearch, setUseWebSearch] = useState(false);
  const [count, setCount] = useState(1);
  const [originals, setOriginals] = useState<UploadedImage[]>([]);
  const [maskFile, setMaskFile] = useState<File | null>(null);
  const [pending, setPending] = useState(false);
  const [loadingInitial, setLoadingInitial] = useState(initialImageKeys.length > 0);
  const [error, setError] = useState("");
  const [results, setResults] = useState<ResultImage[]>([]);
  const resultUrls = useMemo(() => results.map(resultSource), [results]);
  const [loadingResult, setLoadingResult] = useState<number | null>(null);
  const [assistantText, setAssistantText] = useState("");
  const [sources, setSources] = useState<GroundingSource[]>([]);
  const [meta, setMeta] = useState<{ provider: string | null; elapsed: number; operation: "generations" | "edits" } | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [dragging, setDragging] = useState(false);
  const promptInput = useRef<HTMLTextAreaElement>(null);
  const imageInput = useRef<HTMLInputElement>(null);
  const maskInput = useRef<HTMLInputElement>(null);
  const nextUploadId = useRef(0);
  const originalsRef = useRef<UploadedImage[]>([]);

  const activeModel = models.find((m) => m.name === model) ?? models[0];
  const isGemini = activeModel?.protocol === "gemini_generate_content";
  const sizeProfile = isGemini ? "nano" : (activeModel?.sizeProfile ?? null);
  const showPresets = sizeProfile !== null;
  const activePresets = sizeProfile ? imageSizePresets(sizeProfile) : null;
  const aspectRatioOptions = activePresets
    ? (isGemini && !activePresets.aspectRatios.includes("21:9") ? [...activePresets.aspectRatios, "21:9"] : activePresets.aspectRatios)
    : [];
  const resolutionOptions = activePresets?.resolutions ?? [];
  const effectiveRatio = aspectRatio || (!isGemini && imageSize ? "1:1" : "");
  const effectiveResolution = imageSize || (!isGemini && aspectRatio ? "1K" : "");
  const presetSize = sizeProfile ? imagePreset(sizeProfile, effectiveRatio, effectiveResolution)?.size : undefined;
  const editing = originals.length > 0;
  const canAddMore = originals.length < MAX_UPLOAD_IMAGES;
  const selectedResultIndexes = useMemo(
    () => new Set(originals.map((item) => item.resultIndex).filter((i): i is number => i !== null)),
    [originals],
  );
  useEffect(() => {
    originalsRef.current = originals;
  }, [originals]);
  useEffect(() => () => {
    for (const item of originalsRef.current) URL.revokeObjectURL(item.url);
  }, []);
  const initialKeysSignature = initialImageKeys.join("\n");
  useEffect(() => {
    if (!initialKeysSignature) return;
    const keysToLoad = initialKeysSignature.split("\n");
    let cancelled = false;
    setLoadingInitial(true);
    setError("");
    Promise.all(
      keysToLoad.map(async (key, i) => {
        try {
          const res = await fetch(`/api/images/folder?key=${encodeURIComponent(key)}`, {
            credentials: "same-origin",
            signal: AbortSignal.timeout(30_000),
          });
          if (!res.ok) return null;
          const blob = await res.blob();
          const type = blob.type.split(";")[0];
          if (!blob.size || !ALLOWED_IMAGE_TYPES.has(type)) return null;
          const ext = type === "image/jpeg" ? "jpg" : type.slice(6);
          return new File([blob], `folder-${i + 1}.${ext}`, { type });
        } catch {
          return null;
        }
      }),
    )
      .then((loaded) => {
        if (cancelled) return;
        const files = loaded.filter((file): file is File => file !== null);
        const failedCount = loaded.length - files.length;
        if (files.length > 0) {
          for (const prev of originalsRef.current) URL.revokeObjectURL(prev.url);
          setMaskFile(null);
          setOriginals(
            files.map((file) => ({
              id: `upload-${++nextUploadId.current}`,
              file,
              url: URL.createObjectURL(file),
              resultIndex: null,
            })),
          );
          if (window.location.search.includes("ref=")) {
            window.history.replaceState(null, "", window.location.pathname);
          }
          requestAnimationFrame(() => promptInput.current?.focus());
        }
        if (failedCount > 0) {
          setError(
            files.length > 0
              ? `有 ${failedCount} 张文件夹图片无法载入，已按顺序载入其余 ${files.length} 张。`
              : "无法载入所选图片，可能已被删除或格式不支持（仅支持 PNG、JPG、WebP）。",
          );
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingInitial(false);
      });
    return () => {
      cancelled = true;
    };
  }, [initialKeysSignature]);

  const currentKey = keys.find((k) => k.id === keyId);
  const busy = pending || loadingResult !== null || loadingInitial;
  const hasOutput = pending || Boolean(results.length || assistantText || sources.length);

  function makeUpload(file: File, resultIndex: number | null): UploadedImage {
    return { id: `upload-${++nextUploadId.current}`, file, url: URL.createObjectURL(file), resultIndex };
  }

  function addImages(fileList?: FileList | File[] | null) {
    if (!fileList || busy) return;
    const incoming = Array.from(fileList);
    if (!incoming.length) return;
    const { accepted, error: nextError } = selectUploadFiles(incoming, originals.length);
    setError(nextError);
    if (!accepted.length) return;
    setOriginals((prev) => [...prev, ...accepted.map((file) => makeUpload(file, null))]);
    promptInput.current?.focus();
  }

  function removeImage(id: string) {
    if (busy) return;
    const index = originals.findIndex((item) => item.id === id);
    if (index < 0) return;
    URL.revokeObjectURL(originals[index].url);
    if (index === 0 || originals.length === 1) setMaskFile(null);
    setOriginals((prev) => prev.filter((item) => item.id !== id));
    setError("");
  }

  async function continueEditing(src: string, index: number) {
    if (busy || selectedResultIndexes.has(index)) return;
    setLoadingResult(index);
    setError("");
    try {
      const file = await resultFile(src, index);
      const item = makeUpload(file, index);
      const keepingCurrentResults = originals.some((o) => o.resultIndex !== null);
      if (keepingCurrentResults) {
        if (originals.length >= MAX_UPLOAD_IMAGES) {
          URL.revokeObjectURL(item.url);
          setError(`最多同时上传 ${MAX_UPLOAD_IMAGES} 张图片。`);
          return;
        }
        setOriginals((prev) => [...prev, item]);
      } else {
        for (const prev of originals) URL.revokeObjectURL(prev.url);
        setMaskFile(null);
        setOriginals([item]);
        setPrompt("");
        setCount(1);
        setSettingsOpen(false);
      }
    } catch {
      setError("无法读取这张图片，链接可能已过期或限制访问。请下载后重新上传 PNG、JPG 或 WebP 图片。");
    } finally {
      setLoadingResult(null);
      requestAnimationFrame(() => {
        const input = promptInput.current;
        input?.focus({ preventScroll: true });
        input?.form?.scrollIntoView({
          block: "center",
          behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth",
        });
      });
    }
  }

  function clearImages() {
    for (const item of originals) URL.revokeObjectURL(item.url);
    setOriginals([]);
    setMaskFile(null);
    setError("");
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !currentKey || !activeModel) return;
    if (!prompt.trim()) {
      setError(editing ? "请描述想要的修改。" : "请先描述画面，或从灵感画廊选择一个例子。");
      promptInput.current?.focus();
      return;
    }
    setError("");
    setPending(true);

    const started = performance.now();
    try {
      let endpoint = `/api/playground/images?keyId=${encodeURIComponent(keyId)}`;
      let init: RequestInit;

      if (isGemini) {
        endpoint += `&protocol=gemini&model=${encodeURIComponent(model)}`;
        const parts: Record<string, unknown>[] = [{ text: prompt }];
        for (const item of originals) {
          const data = await fileToBase64(item.file);
          parts.push({ inlineData: { mimeType: item.file.type || "image/png", data } });
        }
        const imageConfig: Record<string, unknown> = {};
        if (aspectRatio) imageConfig.aspectRatio = aspectRatio;
        if (imageSize) imageConfig.imageSize = imageSize;
        const generationConfig: Record<string, unknown> = {
          responseModalities: ["TEXT", "IMAGE"],
        };
        if (Object.keys(imageConfig).length > 0) generationConfig.imageConfig = imageConfig;
        const body: Record<string, unknown> = {
          contents: [{ role: "user", parts }],
          generationConfig,
        };
        if (useWebSearch) body.tools = [{ googleSearch: {} }];
        init = { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) };
      } else if (editing) {
        // 附了原图就是编辑：multipart 由浏览器补齐 boundary
        const form = buildImageEditFormData({
          model,
          prompt,
          count,
          size: showPresets ? undefined : size,
          aspectRatio: showPresets ? aspectRatio || undefined : undefined,
          resolution: showPresets ? imageSize || undefined : undefined,
          quality,
          format,
          files: originals.map((item) => item.file),
          mask: maskFile,
        });
        init = { method: "POST", body: form };
      } else {
        const body: Record<string, unknown> = { model, prompt, n: count };
        if (showPresets) {
          if (aspectRatio) body.aspect_ratio = aspectRatio;
          if (imageSize) body.resolution = imageSize;
        } else if (size && size !== "auto") {
          body.size = size;
        }
        if (quality) body.quality = quality;
        if (format) body.response_format = format;
        init = { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) };
      }

      const res = await fetch(endpoint, init);
      const text = await res.text();
      let parsed: (ImageErrorResponse & { data?: ResultImage[]; candidates?: Array<{ content?: { parts?: Array<Record<string, unknown>> }; groundingMetadata?: { groundingChunks?: Array<{ web?: { title?: string; uri?: string } }> } }> }) | null = null;
      try {
        parsed = JSON.parse(text);
      } catch {
        // 上游返回了非 JSON 文本
      }

      if (!res.ok || parsed?.error) {
        setError(parsed?.error?.message || text.slice(0, 500) || `请求失败（HTTP ${res.status}）`);
        return;
      }

      let images: ResultImage[] = [];
      const texts: string[] = [];
      const foundSources: GroundingSource[] = [];
      if (isGemini) {
        for (const cand of parsed?.candidates ?? []) {
          for (const p of cand.content?.parts ?? []) {
            if (p.thought === true) continue;
            if (typeof p.text === "string" && p.text.trim()) texts.push(p.text.trim());
            const inline = (p.inlineData ?? p.inline_data) as { mimeType?: string; mime_type?: string; data?: string } | undefined;
            if (inline?.data) {
              images.push({ b64_json: inline.data, mimeType: inline.mimeType ?? inline.mime_type });
            }
          }
          for (const ch of cand.groundingMetadata?.groundingChunks ?? []) {
            if (ch.web?.uri) foundSources.push({ title: ch.web.title || ch.web.uri, uri: ch.web.uri });
          }
        }
      } else {
        images = Array.isArray(parsed?.data) ? parsed.data.filter((d) => d.b64_json || d.url) : [];
      }

      // Keep the previous images available for retry or download if an edit fails.
      if (!images.length && !texts.length) {
        setError("这次没有生成图片，试试调整描述或更换模型。");
        return;
      }
      setAssistantText(texts.join("\n\n"));
      setSources(foundSources);
      if (!images.length && results.length) return;
      setResults(images);
      setOriginals((prev) => prev.map((item) => (item.resultIndex === null ? item : { ...item, resultIndex: null })));
      setMeta({
        provider: decodeProvider(res.headers.get("x-gateway-provider")),
        elapsed: Math.round(performance.now() - started),
        operation: editing ? "edits" : "generations",
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "请求失败，请稍后重试");
    } finally {
      setPending(false);
    }
  }

  const firstSelectedResult = selectedResultIndexes.size === 1 ? [...selectedResultIndexes][0] : null;
  const promptPlaceholder =
    firstSelectedResult !== null && originals.length === 1
      ? `想对作品 ${firstSelectedResult + 1} 做哪些修改？`
      : selectedResultIndexes.size > 1
        ? `想怎么结合或修改已选的 ${originals.length} 张图片？可用“图1”“图2”指代…`
        : originals.length > 1
          ? `描述想如何结合或修改这 ${originals.length} 张图，可用“图1”“图2”指代…`
          : editing
            ? "描述想修改的地方，比如把背景换成日落时的海边…"
            : "描述你想象中的画面，或添加一张或多张图片进行编辑…";

  return (
    <div className={styles.studio}>
      <header className="flex items-center justify-between gap-3">
        <h1 className="shrink-0 text-lg font-semibold">图片创作</h1>
        {currentKey && (
          <label className={styles.balance} title={`使用 ${currentKey.label} 的积分，调用记录将保存到该 Key`}>
            <Coins size={16} className="text-teal-600" />
            <span className="truncate">{currentKey.label}</span>
            <span className="shrink-0 border-l border-zinc-200 pl-2 tabular-nums">{Number(currentKey.creditBalance).toFixed(2)} 积分</span>
            <ChevronDown size={14} />
            <select id="ip-key" aria-label="选择计费 Key" value={keyId} disabled={busy} onChange={(e) => setKeyId(e.target.value)}>
              {keys.map((k) => <option key={k.id} value={k.id}>{k.label} · 余额 {Number(k.creditBalance).toFixed(2)}</option>)}
            </select>
          </label>
        )}
      </header>

      <div className={styles.workspace}>
        {!hasOutput && (editing ? (
          <div className={`${styles.intro} ${styles.editIntro}`}>
            {originals.length === 1 ? (
              <ZoomImage src={originals[0].url} alt={originals[0].file.name} label="放大原图" />
            ) : (
              <div className={styles.editPreviewGrid}>
                {originals.map((item, i) => (
                  <div key={item.id} className={styles.editPreviewItem}>
                    <ZoomImage src={item.url} alt={item.file.name} label={`放大第 ${i + 1} 张原图`} />
                    <span className={styles.indexBadge} aria-hidden="true">{i + 1}</span>
                  </div>
                ))}
              </div>
            )}
            <h2 className={styles.enter}>
              {originals.length > 1 ? <>想怎么<span>结合或修改这 {originals.length} 张图？</span></> : <>想怎么<span>修改这张图？</span></>}
            </h2>
          </div>
        ) : <StudioIntro />)}
        <form
          className={styles.composer}
          data-dragging={dragging}
          onSubmit={submit}
          onDragOver={(e) => {
            if (!e.dataTransfer.types.includes("Files")) return;
            e.preventDefault();
            if (!busy) setDragging(true);
          }}
          onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false); }}
          onDrop={(e) => {
            if (!e.dataTransfer.files.length) return;
            e.preventDefault();
            setDragging(false);
            addImages(e.dataTransfer.files);
          }}
          onPaste={(e) => {
            const files = Array.from(e.clipboardData.files);
            if (!files.length) return;
            e.preventDefault();
            addImages(files);
          }}
        >
          <fieldset disabled={busy}>
            <input
              ref={imageInput} id="ip-image" type="file" multiple accept="image/png,image/jpeg,image/webp" hidden
              onChange={(e) => { addImages(e.target.files); e.target.value = ""; }}
            />
            {editing && (
              <div className={styles.attachments} role="list" aria-label="已上传的参考图片">
                {originals.map((item, i) => (
                  <div key={item.id} role="listitem" className={styles.thumb}>
                    <ThumbPreview src={item.url} alt={item.file.name} index={i} showIndex={originals.length > 1} />
                    <button
                      type="button"
                      className={styles.remove}
                      onClick={() => removeImage(item.id)}
                      aria-label={`移除第 ${i + 1} 张图片`}
                    >
                      <X size={12} />
                    </button>
                  </div>
                ))}
                {canAddMore && (
                  <button
                    type="button"
                    className={styles.uploadCompact}
                    onClick={() => imageInput.current?.click()}
                    aria-label="继续添加图片"
                    title="点击选择、拖入或粘贴多张图片（JPG、PNG、WebP）"
                  >
                    <ImagePlus size={19} />
                    <span>添加图片</span>
                  </button>
                )}
                <div className={styles.attachMeta}>
                  <span>已选 {originals.length}/{MAX_UPLOAD_IMAGES} 张</span>
                  {originals.length > 1 && (
                    <button type="button" className={styles.clearAll} onClick={clearImages}>清空</button>
                  )}
                </div>
              </div>
            )}
            <div className={styles.prompt}>
              {!editing && (
                <div className="relative shrink-0">
                  <button
                    type="button" className={styles.upload} onClick={() => imageInput.current?.click()}
                    aria-label="添加图片" title="点击上传、拖入或粘贴图片，支持多选（JPG、PNG、WebP）"
                  >
                    <ImagePlus size={21} />添加图片
                  </button>
                </div>
              )}
              <textarea
                id="ip-prompt" ref={promptInput} aria-label={editing ? "修改要求" : "画面描述"}
                rows={3} value={prompt} onChange={(e) => setPrompt(e.target.value)}
                onKeyDown={(e) => {
                  if ((e.metaKey || e.ctrlKey) && e.key === "Enter" && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    e.currentTarget.form?.requestSubmit();
                  }
                }}
                placeholder={promptPlaceholder}
              />
            </div>
            {editing && !isGemini && (
              <div className={`mb-4 flex flex-wrap items-center gap-2 text-xs text-zinc-500 ${styles.enter}`}>
                <input
                  ref={maskInput} id="ip-mask" type="file" accept="image/png" hidden
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    e.target.value = "";
                    if (file && file.type !== "image/png") return setError("蒙版需要使用 PNG 图片。");
                    if (file) { setMaskFile(file); setError(""); }
                  }}
                />
                <button type="button" className="flex max-w-full items-center gap-1 text-teal-700" onClick={() => maskInput.current?.click()}>
                  <Scan size={15} className="shrink-0" /><span className="truncate">{maskFile?.name ?? "添加蒙版"}</span>
                </button>
                {maskFile && <button type="button" aria-label="移除蒙版" onClick={() => setMaskFile(null)}><X size={14} /></button>}
                <span>{originals.length > 1 ? "仅重绘第 1 张图中 PNG 蒙版的透明区域" : "仅重绘 PNG 蒙版的透明区域"}</span>
              </div>
            )}

            <div className={styles.toolbar} data-presets={showPresets}>
              {activeModel && (
                <>
                  <label className={`${styles.chip} ${styles.model}`} title={model}>
                    <Layers size={16} className="text-teal-600" /><span className="truncate">{model}</span><ChevronDown size={13} />
                    <select id="ip-model" aria-label="图片模型" value={model} onChange={(e) => {
                      const nextName = e.target.value;
                      setModel(nextName);
                      const nextModel = models.find((m) => m.name === nextName);
                      const nextIsGemini = nextModel?.protocol === "gemini_generate_content";
                      const nextProfile = nextIsGemini ? "nano" : (nextModel?.sizeProfile ?? null);
                      if (nextProfile) {
                        const nextSet = imageSizePresets(nextProfile);
                        const nextRatios = nextIsGemini && !nextSet.aspectRatios.includes("21:9")
                          ? [...nextSet.aspectRatios, "21:9"]
                          : nextSet.aspectRatios;
                        if (aspectRatio && !nextRatios.includes(aspectRatio)) setAspectRatio("");
                        if (imageSize && !nextSet.resolutions.includes(imageSize)) setImageSize("");
                      }
                    }}>
                      {models.map((m) => <option key={m.name} value={m.name}>{m.name}{m.protocol === "gemini_generate_content" ? "（Gemini）" : ""}</option>)}
                    </select>
                  </label>
                  <label className={styles.chip}>
                    <Frame size={15} />{showPresets ? aspectRatio || "自动比例" : size === "auto" ? "自动尺寸" : size.replace("x", "×")}<ChevronDown size={13} />
                    {showPresets ? (
                      <select id="ip-aspect" aria-label="宽高比" value={aspectRatio} onChange={(e) => setAspectRatio(e.target.value)}>
                        <option value="">自动比例</option>
                        {aspectRatioOptions.map((r) => <option key={r}>{r}</option>)}
                      </select>
                    ) : (
                      <select id="ip-size" aria-label="尺寸" value={size} onChange={(e) => setSize(e.target.value)}>
                        {SIZES.map((s) => <option key={s} value={s}>{s === "auto" ? "自动尺寸" : s.replace("x", " × ")}</option>)}
                      </select>
                    )}
                  </label>
                  {showPresets && (
                    <label className={styles.chip}>
                      {imageSize || "分辨率"}<ChevronDown size={13} />
                      <select id="ip-img-size" aria-label="分辨率" value={imageSize} onChange={(e) => setImageSize(e.target.value)}>
                        <option value="">自动分辨率</option>
                        {resolutionOptions.map((r) => <option key={r}>{r}</option>)}
                      </select>
                    </label>
                  )}
                  <button type="button" className={styles.chip} title="更多设置" aria-label="更多设置" aria-expanded={settingsOpen} aria-controls="ip-settings" onClick={() => setSettingsOpen(!settingsOpen)}>
                    <SlidersHorizontal size={16} />{!isGemini && count > 1 ? `${count} 张` : <span className={styles.settingsLabel}>设置</span>}
                  </button>
                </>
              )}
              <button type="submit" className={styles.generate} disabled={!currentKey || !activeModel || pending} title="⌘ / Ctrl + Enter">
                {pending ? <Loader2 size={18} className="animate-spin" /> : editing ? <WandSparkles size={18} /> : <Sparkles size={18} />}
                {pending ? (editing ? "编辑中" : "生成中") : editing ? "编辑图片" : "生成图片"}
              </button>
            </div>
            <div id="ip-settings" hidden={!settingsOpen} className={styles.settings}>
              {showPresets && activePresets && sizeProfile && (
                <label>像素尺寸
                  <select id="ip-pixels" value={presetSize ?? ""} onChange={(e) => {
                    const selected = imagePresetForSize(sizeProfile, e.target.value);
                    setAspectRatio(selected?.aspectRatio ?? "");
                    setImageSize(selected?.resolution ?? "");
                  }}>
                    <option value="">{aspectRatio || imageSize ? "按比例与分辨率决定" : "自动"}</option>
                    {activePresets.resolutions.map((tier) => (
                      <optgroup key={tier} label={tier}>
                        {activePresets.presets.filter((p) => p.resolution === tier).map((p) => (
                          <option key={p.size} value={p.size}>{p.size}（{p.aspectRatio}）</option>
                        ))}
                      </optgroup>
                    ))}
                  </select>
                </label>
              )}
              {isGemini ? (
                <label className="flex items-center gap-2 self-center">
                  <input type="checkbox" checked={useWebSearch} onChange={(e) => setUseWebSearch(e.target.checked)} className="size-4 accent-teal-600" />
                  使用 Google 搜索参考资料
                </label>
              ) : (
                <>
                  <label>生成张数
                    <select id="ip-count" value={count} onChange={(e) => setCount(Number(e.target.value))}>
                      {Array.from({ length: 10 }, (_, i) => <option key={i} value={i + 1}>{i + 1} 张</option>)}
                    </select>
                  </label>
                  <label>画质
                    <select id="ip-quality" value={quality} onChange={(e) => setQuality(e.target.value)}>
                      {QUALITIES.map((q) => <option key={q.value} value={q.value}>{q.label}</option>)}
                    </select>
                  </label>
                  <label>返回格式
                    <select id="ip-format" value={format} onChange={(e) => setFormat(e.target.value)}>
                      {FORMATS.map((f) => <option key={f.value} value={f.value}>{f.label}</option>)}
                    </select>
                  </label>
                </>
              )}
            </div>
          </fieldset>
          {dragging && <div className={styles.drop}>{editing ? "松开即可追加图片（支持多张）" : "松开即可添加图片（支持多张）"}</div>}
        </form>

        {(!currentKey || !activeModel) && (
          <p className="mt-4 text-center text-sm text-zinc-600">
            {!currentKey ? <>创作前，请先<Link className="text-teal-700 underline" href="/workspace/keys">创建或启用 API Key</Link>。</> :
              "暂无可用的图片模型，请联系管理员开通。"}
          </p>
        )}
        {loadingInitial && (
          <p role="status" className="mt-4 flex items-center justify-center gap-2 rounded-xl bg-teal-50 px-4 py-3 text-sm text-teal-700">
            <Loader2 className="size-4 animate-spin" />正在从图片文件夹载入 {initialImageKeys.length} 张图片…
          </p>
        )}
        {error && (
          <p role="alert" className="mt-4 flex items-start gap-2 rounded-xl bg-rose-50 px-4 py-3 text-sm text-rose-700">
            <AlertCircle className="mt-0.5 size-4 shrink-0" /><span className="break-all">{error}</span>
          </p>
        )}
        {!hasOutput ? (
          <ImageInspiration editing={editing} onChoose={(text) => {
            setPrompt(text);
            setError("");
            promptInput.current?.focus();
          }} />
        ) : pending ? (
          <div role="status" className={styles.pending}>
            <Sparkles size={30} />{editing ? "正在修改图片…" : "正在绘制你的画面…"}
          </div>
        ) : (
          <section className={`mt-7 ${styles.enter}`} aria-label="创作结果">
            <div className="mb-4 flex flex-wrap items-center gap-3">
              <h2 className="font-semibold">{meta?.operation === "edits" ? "编辑结果" : "创作结果"}</h2>
              {meta && <span className="text-xs text-zinc-500">{meta.provider && `${meta.provider} · `}{(meta.elapsed / 1000).toFixed(1)} 秒</span>}
              <button type="button" disabled={busy} className="ml-auto text-sm text-teal-700" onClick={() => {
                setResults([]); setAssistantText(""); setSources([]); setMeta(null); setPrompt(""); clearImages();
              }}>重新创作</button>
            </div>
            {assistantText && <p className="mb-4 text-sm leading-relaxed whitespace-pre-wrap text-zinc-700">{assistantText}</p>}
            {sources.length > 0 && (
              <div className="mb-4 flex flex-wrap gap-2 text-xs text-zinc-500">
                搜索来源：{sources.map((s, i) => (
                  <a key={i} href={s.uri} target="_blank" rel="noreferrer" className="text-teal-700 hover:underline">{s.title}</a>
                ))}
              </div>
            )}
            <div className={`grid gap-4 ${results.length > 1 ? "sm:grid-cols-2" : ""}`}>
              {results.map((image, i) => {
                const src = resultUrls[i];
                if (!src) return null;
                return (
                  <Result
                    key={i}
                    image={image}
                    src={src}
                    index={i}
                    selected={selectedResultIndexes.has(i)}
                    loading={loadingResult === i}
                    disabled={busy}
                    onEdit={() => continueEditing(src, i)}
                  />
                );
              })}
            </div>
          </section>
        )}
      </div>
    </div>
  );
}

function ThumbPreview({ src, alt, index, showIndex }: { src: string; alt: string; index: number; showIndex: boolean }) {
  const preview = useRef<HTMLDialogElement>(null);
  return (
    <>
      <button type="button" className={styles.thumbButton} onClick={() => preview.current?.showModal()} aria-label={`放大预览第 ${index + 1} 张图片`}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={src} alt={alt} />
        {showIndex && <span className={styles.indexBadge} aria-hidden="true">{index + 1}</span>}
      </button>
      <dialog ref={preview} aria-label="大图预览" onClick={() => preview.current?.close()}>
        <button type="button" aria-label="关闭预览" className="absolute top-3 right-3 rounded-full bg-black/60 p-2 text-white"><X size={20} /></button>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={src} alt={alt} className="max-h-[92dvh] max-w-[94vw] cursor-zoom-out object-contain" />
      </dialog>
    </>
  );
}

function Result({ image, src, index, selected, loading, disabled, onEdit }: {
  image: ResultImage;
  src: string;
  index: number;
  selected: boolean;
  loading: boolean;
  disabled: boolean;
  onEdit: () => void;
}) {
  const alt = image.revised_prompt || `作品 ${index + 1}`;
  const extension = src.match(/^data:image\/(png|jpeg|webp);/)?.[1] || "png";
  return (
    <figure className={styles.result} data-selected={selected}>
      <ZoomImage src={src} alt={alt} label={`放大作品 ${index + 1}`} />
      <figcaption className="flex flex-wrap items-center gap-2 px-3 py-3 text-xs text-zinc-500">
        <p className="min-w-0 flex-auto basis-12 break-words">{alt}</p>
        <div className="ml-auto flex items-center gap-2">
          {image.url && <a href={image.url} target="_blank" rel="noreferrer" className="btn-icon" aria-label="新窗口打开"><ExternalLink size={16} /></a>}
          <a href={src} download={`image-${index + 1}.${extension}`} className="btn-ghost px-3 text-xs"><Download size={15} />下载</a>
          <button type="button" disabled={disabled || selected} onClick={onEdit} className={styles.continueEdit}>
            {loading ? <Loader2 size={15} className="animate-spin" /> : <WandSparkles size={15} />}
            {loading ? "载入中…" : selected ? "正在编辑" : "继续编辑"}
          </button>
        </div>
      </figcaption>
    </figure>
  );
}

function ZoomImage({ src, alt, label }: { src: string; alt: string; label: string }) {
  const preview = useRef<HTMLDialogElement>(null);
  return (
    <>
      <button type="button" className={styles.zoom} onClick={() => preview.current?.showModal()} aria-label={label}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={src} alt={alt} />
        <Maximize2 size={19} />
      </button>
      <dialog ref={preview} aria-label="大图预览" onClick={() => preview.current?.close()}>
        <button type="button" aria-label="关闭预览" className="absolute top-3 right-3 rounded-full bg-black/60 p-2 text-white"><X size={20} /></button>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={src} alt={alt} className="max-h-[92dvh] max-w-[94vw] cursor-zoom-out object-contain" />
      </dialog>
    </>
  );
}
