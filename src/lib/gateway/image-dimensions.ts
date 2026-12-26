import {
  computeGptImageSize,
  imagePreset,
  imagePresetForSize,
  nanoPreset,
  nanoPresetForSize,
  type ImageSizeProfile,
} from "../image-sizes";

export type ImageDimensionProtocol = "gemini" | ImageSizeProfile;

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
  return {
    aspectRatio: `${width / a}:${height / a}`,
    resolution: power === 9 ? "512" : `${2 ** (power - 10)}K`,
    normalizedSize: `${width}x${height}`,
  };
}

function tryEstimateDimensions(size: string) {
  try {
    return estimateDimensions(size);
  } catch {
    return undefined;
  }
}

function explicit(value: unknown) {
  if (typeof value !== "string") return undefined;
  const text = value.trim();
  return text && text.toLowerCase() !== "auto" ? text : undefined;
}

/** 显式参数逐项覆盖 size。原生 Images 将 aspect_ratio / resolution 映射为对应模型可接受的 WxH。 */
export function resolveImageDimensions(get: (key: string) => unknown, protocol: ImageDimensionProtocol) {
  const raw = get("size");
  const size = explicit(raw);
  const ratio = explicit(get("aspect_ratio"));
  const tier = explicit(get("resolution"))?.toUpperCase();

  if (protocol === "gemini") {
    const inferred = size ? nanoPresetForSize(size) : undefined;
    if (raw != null && (typeof raw !== "string" || !raw.trim())) {
      throw new Error("size 必须为宽x高或 auto");
    }
    const base = inferred ?? (size ? estimateDimensions(size) : undefined);
    const aspectRatio = ratio ?? base?.aspectRatio;
    const resolution = tier ?? base?.resolution;
    // 表外尺寸若没有显式覆盖，保留原请求的 size 供既有计费规则匹配。
    const mappedSize = size && !inferred && !ratio && !tier
      ? size
      : nanoPreset(aspectRatio, resolution)?.size;
    return { aspectRatio, resolution, size: mappedSize };
  }

  if (protocol === "nano") {
    const inferred = size ? nanoPresetForSize(size) : undefined;
    const aspectRatio = ratio ?? inferred?.aspectRatio ?? (!size && tier ? "1:1" : undefined);
    const resolution = tier ?? inferred?.resolution ?? (!size && ratio ? "1K" : undefined);
    const mappedSize = nanoPreset(aspectRatio, resolution)?.size;
    return { aspectRatio, resolution, size: mappedSize };
  }

  if (protocol === "gpt_image_1") {
    const inferred = size ? imagePresetForSize("gpt_image_1", size) : undefined;
    const aspectRatio = ratio ?? inferred?.aspectRatio ?? (!size && tier ? "1:1" : undefined);
    const resolution = tier ?? inferred?.resolution ?? (!size && ratio ? "1K" : undefined);
    if (ratio || tier) {
      const mappedSize = imagePreset("gpt_image_1", aspectRatio, resolution)?.size;
      if (!mappedSize) {
        throw new Error("gpt-image-1 仅支持 1K 分辨率及 1:1、2:3、3:2 宽高比（1024x1024、1024x1536、1536x1024）");
      }
      return { aspectRatio, resolution, size: mappedSize };
    }
    return { aspectRatio: inferred?.aspectRatio, resolution: inferred?.resolution, size: inferred?.size };
  }

  // gpt_image (GPT Image 2 / 2.5 / 2.6 Sunburst & Flare)
  const inferred = size ? (imagePresetForSize("gpt_image", size) ?? nanoPresetForSize(size)) : undefined;
  const estimated = !inferred && size ? tryEstimateDimensions(size) : undefined;
  const base = inferred ?? estimated;
  const aspectRatio = ratio ?? base?.aspectRatio ?? (!size && tier ? "1:1" : undefined);
  const resolution = tier ?? base?.resolution ?? (!size && ratio ? "1K" : undefined);

  if (ratio || tier) {
    const mappedSize = computeGptImageSize(aspectRatio, resolution);
    if (!mappedSize) {
      throw new Error("gpt-image 仅支持 1K、2K、4K 分辨率及 1:3 至 3:1 的宽高比");
    }
    return { aspectRatio, resolution, size: mappedSize };
  }

  // 未传 aspect_ratio/resolution 时保留显式 WxH，只补充宽高比与分辨率供计费规则匹配。
  return {
    aspectRatio: base?.aspectRatio,
    resolution: base?.resolution,
    size: inferred ? imagePreset("gpt_image", inferred.aspectRatio, inferred.resolution)?.size ?? size : estimated?.normalizedSize,
  };
}
