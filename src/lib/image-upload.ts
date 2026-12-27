export const ALLOWED_IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);
export const MAX_UPLOAD_IMAGES = 16;

export interface UploadSelection {
  accepted: File[];
  error: string;
}

/** 校验待添加的图片文件并应用数量上限，保持原始顺序。 */
export function selectUploadFiles(
  incoming: Iterable<File>,
  existingCount: number,
  max = MAX_UPLOAD_IMAGES,
): UploadSelection {
  const valid: File[] = [];
  let invalidCount = 0;

  for (const file of incoming) {
    if (ALLOWED_IMAGE_TYPES.has(file.type)) valid.push(file);
    else invalidCount++;
  }

  if (valid.length === 0) {
    return { accepted: [], error: invalidCount > 0 ? "请使用 PNG、JPG 或 WebP 图片。" : "" };
  }

  const remaining = Math.max(0, max - existingCount);
  const accepted = valid.slice(0, remaining);
  const overflow = valid.length > remaining;

  let error = "";
  if (overflow && invalidCount > 0) {
    error = `最多同时上传 ${max} 张图片，已忽略多余及不支持格式的文件。`;
  } else if (overflow) {
    error = `最多同时上传 ${max} 张图片。`;
  } else if (invalidCount > 0) {
    error = "已忽略非 PNG、JPG 或 WebP 格式的文件。";
  }

  return { accepted, error };
}

export interface ImageEditFormParams {
  model: string;
  prompt: string;
  count: number;
  size?: string;
  aspectRatio?: string;
  resolution?: string;
  quality?: string;
  format?: string;
  files: readonly File[];
  mask?: File | null;
}

/**
 * 构造 OpenAI Images 编辑请求表单：
 * - 单图用 image 字段，兼容传统单图上游
 * - 多图按顺序使用 image[] 字段，符合 OpenAI / Gemini / OpenRouter 多图编辑约定
 */
export function buildImageEditFormData({
  model,
  prompt,
  count,
  size,
  aspectRatio,
  resolution,
  quality,
  format,
  files,
  mask,
}: ImageEditFormParams): FormData {
  const form = new FormData();
  form.set("model", model);
  form.set("prompt", prompt);
  form.set("n", String(count));
  if (size && size !== "auto") form.set("size", size);
  if (aspectRatio && aspectRatio !== "auto") form.set("aspect_ratio", aspectRatio);
  if (resolution && resolution !== "auto") form.set("resolution", resolution);
  if (quality) form.set("quality", quality);
  if (format) form.set("response_format", format);
  if (files.length === 1) {
    form.set("image", files[0]);
  } else {
    for (const file of files) form.append("image[]", file);
  }
  if (mask) form.set("mask", mask);
  return form;
}

/** 构造从图片文件夹跳转到图片创作页的链接，按选择顺序保留去重后的图片 key。 */
export function buildFolderEditHref(baseHref: string, keys: readonly string[], max = MAX_UPLOAD_IMAGES): string {
  const unique = parseFolderImageRefs(keys, max);
  if (unique.length === 0) return baseHref;
  const params = new URLSearchParams();
  for (const key of unique) params.append("ref", key);
  return `${baseHref}?${params.toString()}`;
}

/** 解析 URL 中的 ref 参数列表，去重并保持原始顺序。 */
export function parseFolderImageRefs(
  raw: string | readonly string[] | undefined,
  max = MAX_UPLOAD_IMAGES,
): string[] {
  if (!raw) return [];
  const list = typeof raw === "string" ? [raw] : raw;
  const seen = new Set<string>();
  const out: string[] = [];
  for (const entry of list) {
    const key = entry.trim();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(key);
    if (out.length >= max) break;
  }
  return out;
}

/** 切换参考图选中状态：保持选择顺序，并在超出上限时返回提示。 */
export function toggleImageSelection<T extends { key: string }>(
  current: readonly T[],
  target: T,
  max = MAX_UPLOAD_IMAGES,
): { items: T[]; limitReached: boolean } {
  const exists = current.some((item) => item.key === target.key);
  if (exists) {
    return { items: current.filter((item) => item.key !== target.key), limitReached: false };
  }
  if (current.length >= max) {
    return { items: [...current], limitReached: true };
  }
  return { items: [...current, target], limitReached: false };
}
