import { nanoPreset, nanoPresetForSize } from "../image-sizes";

/** 表外像素尺寸保留 Gemini 原有的宽高比和面积估算。 */
function estimateDimensions(size: string) {
  const dimensions = /^(\d{1,5})\s*[xX×]\s*(\d{1,5})$/.exec(size);
  if (!dimensions || Number(dimensions[1]) === 0 || Number(dimensions[2]) === 0) {
    throw new Error("size 必须为宽x高或 auto");
  }
  const width = Number(dimensions[1]);
  const height = Number(dimensions[2]);
  let a = width;
  let b = height;
  while (b !== 0) [a, b] = [b, a % b];
  const power = Math.max(9, Math.min(13, Math.round(Math.log2(Math.sqrt(width * height)))));
  return { aspectRatio: `${width / a}:${height / a}`, resolution: power === 9 ? "512" : `${2 ** (power - 10)}K` };
}

function explicit(value: unknown) {
  if (typeof value !== "string") return undefined;
  const text = value.trim();
  return text && text.toLowerCase() !== "auto" ? text : undefined;
}

/** 显式参数逐项覆盖 size。原生 Images 只转换已知组合，不猜测供应商自定义尺寸。 */
export function resolveImageDimensions(get: (key: string) => unknown, protocol: "gemini" | "nano") {
  const raw = get("size");
  const size = explicit(raw);
  const inferred = size ? nanoPresetForSize(size) : undefined;
  if (protocol === "gemini" && raw != null && (typeof raw !== "string" || !raw.trim())) {
    throw new Error("size 必须为宽x高或 auto");
  }
  const base = inferred ?? (size && protocol === "gemini" ? estimateDimensions(size) : undefined);
  const ratio = explicit(get("aspect_ratio"));
  const tier = explicit(get("resolution"));
  const aspectRatio = ratio ?? base?.aspectRatio;
  const resolution = tier?.toUpperCase() ?? base?.resolution;
  // 表外尺寸若没有显式覆盖，保留原请求的 size 供既有计费规则匹配。
  const mappedSize = protocol === "gemini" && size && !inferred && !ratio && !tier
    ? size
    : nanoPreset(aspectRatio, resolution)?.size;
  return { aspectRatio, resolution, size: mappedSize };
}
