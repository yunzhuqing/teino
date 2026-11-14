"use client";

import { useState, type FormEvent } from "react";
import { AlertCircle, Download, ExternalLink, ImagePlus, Images, KeyRound, Loader2, Sparkles, WandSparkles } from "lucide-react";
import { EmptyState, PageHeader } from "@/components/ui";
import type { PlaygroundKey } from "@/lib/playground";

type Mode = "generate" | "edit";

interface ResultImage {
  b64_json?: string;
  url?: string;
  revised_prompt?: string;
}

interface ImageErrorResponse {
  error?: { message?: string };
}

const SIZES = ["auto", "1024x1024", "1536x1024", "1024x1536", "1792x1024", "1024x1792"];
const QUALITIES = [
  { value: "", label: "不指定（由上游决定）" },
  { value: "auto", label: "auto" },
  { value: "low", label: "low" },
  { value: "medium", label: "medium" },
  { value: "high", label: "high" },
  { value: "standard", label: "standard（DALL·E）" },
  { value: "hd", label: "hd（DALL·E）" },
];
const FORMATS = [
  { value: "", label: "默认" },
  { value: "b64_json", label: "b64_json（内嵌返回）" },
  { value: "url", label: "url（临时链接）" },
];

function dataUri(image: ResultImage): string | null {
  if (image.b64_json) return `data:image/png;base64,${image.b64_json}`;
  return image.url ?? null;
}

function decodeProvider(value: string | null): string | null {
  if (!value) return null;
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

/**
 * 图片生成 / 编辑工作台。
 *
 * 请求发给 /api/playground/images/*，由服务端按会话选出的 Key 调用网关：
 * 完整 Key 不出现在浏览器里，路由、日志和计费与外部客户端完全一致。
 */
export function ImagePlayground({ mode, models, keys }: { mode: Mode; models: string[]; keys: PlaygroundKey[] }) {
  const isEdit = mode === "edit";
  const [model, setModel] = useState(models[0] ?? "");
  const [keyId, setKeyId] = useState(keys[0]?.id ?? "");
  const [prompt, setPrompt] = useState("");
  const [size, setSize] = useState("auto");
  const [quality, setQuality] = useState("");
  const [format, setFormat] = useState("");
  const [count, setCount] = useState(1);
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [maskFile, setMaskFile] = useState<File | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [results, setResults] = useState<ResultImage[]>([]);
  const [meta, setMeta] = useState<{ provider: string | null; elapsed: number } | null>(null);

  const title = isEdit ? "图片编辑" : "图片生成";
  const description = isEdit ? "上传图片，用文字描述想要的修改" : "输入文字描述，由模型生成图片";

  if (models.length === 0) {
    return (
      <>
        <PageHeader title={title} description={description} />
        <section className="glass">
          <EmptyState
            icon={<ImagePlus className="size-5" />}
            title="还没有可用的图片模型"
            hint="请先在「供应商与模型」中添加模型，把上游协议设为 OpenAI Images（或在供应商勾选 OpenAI Images 后让模型沿用请求协议），并确保它对该调用方可见。"
          />
        </section>
      </>
    );
  }

  if (keys.length === 0) {
    return (
      <>
        <PageHeader title={title} description={description} />
        <section className="glass">
          <EmptyState
            icon={<KeyRound className="size-5" />}
            title="没有可用的 API Key"
            hint="图片页会以选中 Key 的身份调用网关。请先在 API Keys 页面创建一个 Key；管理员可以任选一个用户的 Key。"
          />
        </section>
      </>
    );
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    setError("");
    setMeta(null);
    setResults([]);
    setPending(true);

    const started = performance.now();
    try {
      const endpoint = isEdit ? "/api/playground/images/edits" : "/api/playground/images/generations";
      let init: RequestInit;

      if (isEdit) {
        if (!imageFile) {
          setError("请选择要编辑的图片");
          setPending(false);
          return;
        }
        const form = new FormData();
        form.set("model", model);
        form.set("prompt", prompt);
        form.set("n", String(count));
        if (size !== "auto") form.set("size", size);
        if (quality) form.set("quality", quality);
        if (format) form.set("response_format", format);
        form.set("image", imageFile);
        if (maskFile) form.set("mask", maskFile);
        init = { method: "POST", body: form };
      } else {
        const body: Record<string, unknown> = { model, prompt, n: count };
        if (size !== "auto") body.size = size;
        if (quality) body.quality = quality;
        if (format) body.response_format = format;
        init = { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) };
      }

      const res = await fetch(`${endpoint}?keyId=${encodeURIComponent(keyId)}`, init);
      const text = await res.text();
      let parsed: (ImageErrorResponse & { data?: ResultImage[] }) | null = null;
      try {
        parsed = JSON.parse(text) as ImageErrorResponse & { data?: ResultImage[] };
      } catch {
        // 上游返回了非 JSON 文本
      }

      if (!res.ok || parsed?.error) {
        setError(parsed?.error?.message || text.slice(0, 500) || `请求失败（HTTP ${res.status}）`);
        return;
      }

      const images = Array.isArray(parsed?.data) ? parsed.data.filter((d) => d.b64_json || d.url) : [];
      setResults(images);
      setMeta({ provider: decodeProvider(res.headers.get("x-gateway-provider")), elapsed: Math.round(performance.now() - started) });
      if (images.length === 0) setError("上游没有返回图片数据，请检查模型与请求参数。");
    } catch (err) {
      setError(err instanceof Error ? err.message : "请求失败，请稍后重试");
    } finally {
      setPending(false);
    }
  }

  return (
    <>
      <PageHeader title={title} description={description} />
      <div className="grid gap-5 xl:grid-cols-[minmax(0,360px)_minmax(0,1fr)]">
        <section className="glass h-fit p-5">
          <form onSubmit={submit} className="space-y-4">
            <div>
              <label className="label" htmlFor="ip-model">
                模型
              </label>
              <select id="ip-model" className="input font-mono" value={model} onChange={(e) => setModel(e.target.value)}>
                {models.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="label" htmlFor="ip-key">
                调用 Key
              </label>
              <select id="ip-key" className="input" value={keyId} onChange={(e) => setKeyId(e.target.value)}>
                {keys.map((k) => (
                  <option key={k.id} value={k.id}>
                    {k.label} · 余额 {Number(k.creditBalance).toFixed(2)}
                  </option>
                ))}
              </select>
              <p className="mt-1.5 text-xs text-zinc-500">图片请求会照常记入该 Key 的日志与积分余额。</p>
            </div>

            {isEdit ? (
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="label" htmlFor="ip-image">
                    原图
                  </label>
                  <input
                    id="ip-image"
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    required
                    className="input file:mr-2 file:rounded-md file:border-0 file:bg-violet-500/10 file:px-2 file:py-1 file:text-xs file:text-violet-700"
                    onChange={(e) => setImageFile(e.target.files?.[0] ?? null)}
                  />
                </div>
                <div>
                  <label className="label" htmlFor="ip-mask">
                    蒙版（可选）
                  </label>
                  <input
                    id="ip-mask"
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    className="input file:mr-2 file:rounded-md file:border-0 file:bg-zinc-900/5 file:px-2 file:py-1 file:text-xs file:text-zinc-600"
                    onChange={(e) => setMaskFile(e.target.files?.[0] ?? null)}
                  />
                </div>
              </div>
            ) : null}

            <div>
              <label className="label" htmlFor="ip-prompt">
                提示词
              </label>
              <textarea
                id="ip-prompt"
                className="input min-h-28 resize-y"
                required
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                placeholder={isEdit ? "例如：把背景换成日落时的海边，保留人物姿态" : "例如：一只戴着宇航员头盔的橘猫，水彩风格，柔和光线"}
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="label" htmlFor="ip-size">
                  尺寸
                </label>
                <select id="ip-size" className="input" value={size} onChange={(e) => setSize(e.target.value)}>
                  {SIZES.map((s) => (
                    <option key={s} value={s}>
                      {s === "auto" ? "auto（由上游决定）" : s}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="label" htmlFor="ip-count">
                  张数
                </label>
                <input id="ip-count" type="number" min={1} max={10} className="input tabular-nums" value={count} onChange={(e) => setCount(Math.max(1, Math.min(10, Number(e.target.value) || 1)))} />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="label" htmlFor="ip-quality">
                  质量
                </label>
                <select id="ip-quality" className="input" value={quality} onChange={(e) => setQuality(e.target.value)}>
                  {QUALITIES.map((q) => (
                    <option key={q.value} value={q.value}>
                      {q.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="label" htmlFor="ip-format">
                  返回格式
                </label>
                <select id="ip-format" className="input" value={format} onChange={(e) => setFormat(e.target.value)}>
                  {FORMATS.map((f) => (
                    <option key={f.value} value={f.value}>
                      {f.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {error ? (
              <p className="flex items-start gap-2 rounded-xl border border-rose-500/25 bg-rose-500/8 px-3 py-2 text-xs leading-relaxed text-rose-700" role="alert">
                <AlertCircle className="mt-0.5 size-3.5 shrink-0" />
                <span className="break-all">{error}</span>
              </p>
            ) : null}

            <button type="submit" className="btn-primary w-full" disabled={pending}>
              {pending ? <Loader2 className="size-4 animate-spin" /> : isEdit ? <WandSparkles className="size-4" /> : <Sparkles className="size-4" />}
              {pending ? (isEdit ? "正在编辑…" : "正在生成…") : isEdit ? "开始编辑" : "生成图片"}
            </button>

            <p className="text-[11px] leading-relaxed text-zinc-500">
              请求会经由网关转发到命中的供应商，支持故障转移与按张/token/积分计费。编辑接口使用 multipart/form-data，请勿上传超过平台请求体上限的大图。
            </p>
          </form>
        </section>

        <section className="glass min-h-[420px] p-5">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-zinc-800">结果</h2>
            {meta ? (
              <span className="text-xs text-zinc-500">
                {meta.provider ? <span className="mr-2">供应商 {meta.provider}</span> : null}
                {meta.elapsed} ms
              </span>
            ) : null}
          </div>

          {results.length === 0 ? (
            <EmptyState icon={<Images className="size-5" />} title="还没有结果" hint={pending ? "上游正在生成，通常需要几秒到几十秒。" : "填写左侧表单后开始生成或编辑。"} />
          ) : (
            <div className="grid gap-4 sm:grid-cols-2">
              {results.map((image, i) => {
                const src = dataUri(image);
                if (!src) return null;
                return (
                  <figure key={i} className="overflow-hidden rounded-xl border border-zinc-900/10 bg-white/70">
                    {/* 生成结果是 base64 或上游临时 URL，不经过 next/image 优化 */}
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={src} alt={image.revised_prompt ?? `生成结果 ${i + 1}`} className="max-h-[460px] w-full bg-[repeating-conic-gradient(#f4f4f5_0%_25%,white_0%_50%)] bg-[length:16px_16px] object-contain" />
                    <figcaption className="flex items-start justify-between gap-2 border-t border-zinc-900/8 px-3 py-2">
                      <p className="min-w-0 flex-1 text-[11px] leading-relaxed text-zinc-500">{image.revised_prompt ?? `结果 ${i + 1}`}</p>
                      <span className="flex shrink-0 items-center gap-1">
                        <a href={src} download={`image-${i + 1}.png`} className="btn-icon" aria-label="下载" title="下载">
                          <Download className="size-4" />
                        </a>
                        <a href={src} target="_blank" rel="noreferrer" className="btn-icon" aria-label="新窗口打开" title="新窗口打开">
                          <ExternalLink className="size-4" />
                        </a>
                      </span>
                    </figcaption>
                  </figure>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </>
  );
}
