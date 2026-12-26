export type ImageSizeProfile = "nano" | "gpt_image" | "gpt_image_1";

export interface ImageSizePreset {
  aspectRatio: string;
  resolution: string;
  size: string;
}

/** Nano 的实际像素值有取整，不能通过约分或等倍缩放推算。 */
export const NANO_RESOLUTIONS = ["1K", "2K", "4K", "8K"] as const;
const nanoSizes: Record<string, [string, string, string, string]> = {
  "1:1":   ["1024x1024", "2048x2048", "4096x4096",  "8192x8192"],
  "1:4":   ["512x2048",  "1024x4096", "2048x8192",  "4096x16384"],
  "1:8":   ["352x2816",  "704x5632",  "1408x11264", "2816x22528"],
  "2:3":   ["832x1248",  "1664x2496", "3328x4992",  "6656x9984"],
  "3:2":   ["1248x832",  "2496x1664", "4992x3328",  "9984x6656"],
  "3:4":   ["864x1152",  "1752x2336", "3504x4672",  "7008x9344"],
  "4:1":   ["2048x512",  "4096x1024", "8192x2048",  "16384x4096"],
  "4:3":   ["1152x864",  "2336x1752", "4672x3504",  "9344x7008"],
  "4:5":   ["895x1120",  "1817x2272", "3634x4544",  "7268x9088"],
  "5:4":   ["1120x895",  "2272x1817", "4544x3634",  "9088x7268"],
  "8:1":   ["2816x352",  "5632x704",  "11264x1408", "22528x2816"],
  "9:16":  ["756x1344",  "1530x2720", "3060x5440",  "6120x10880"],
  "16:9":  ["1344x756",  "2720x1530", "5440x3060",  "10880x6120"],
};

export const NANO_ASPECT_RATIOS = Object.keys(nanoSizes);
export const NANO_PRESETS: readonly ImageSizePreset[] = NANO_RESOLUTIONS.flatMap((resolution, index) =>
  NANO_ASPECT_RATIOS.map((aspectRatio) => ({ aspectRatio, resolution, size: nanoSizes[aspectRatio][index] })),
);

/**
 * GPT Image 2 / 2.5 / 2.6（Sunburst / Flare）的像素约束：
 * 宽高均为 16 的倍数、单边 ≤ 3840、总像素 655,360 ~ 8,294,400、宽高比 1:3 ~ 3:1。
 */
export const GPT_IMAGE_RESOLUTIONS = ["1K", "2K", "4K"] as const;
const gptImageSizes: Record<string, [string, string, string]> = {
  "1:1":  ["1024x1024", "2048x2048", "2880x2880"],
  "2:3":  ["1024x1536", "1664x2496", "2304x3456"],
  "3:2":  ["1536x1024", "2496x1664", "3456x2304"],
  "3:4":  ["864x1152",  "1776x2368", "2448x3264"],
  "4:3":  ["1152x864",  "2368x1776", "3264x2448"],
  "4:5":  ["896x1120",  "1792x2240", "2560x3200"],
  "5:4":  ["1120x896",  "2240x1792", "3200x2560"],
  "9:16": ["864x1536",  "1440x2560", "2160x3840"],
  "16:9": ["1536x864",  "2560x1440", "3840x2160"],
  "21:9": ["1568x672",  "3136x1344", "3808x1632"],
};

export const GPT_IMAGE_ASPECT_RATIOS = Object.keys(gptImageSizes);
export const GPT_IMAGE_PRESETS: readonly ImageSizePreset[] = GPT_IMAGE_RESOLUTIONS.flatMap((resolution, index) =>
  GPT_IMAGE_ASPECT_RATIOS.map((aspectRatio) => ({ aspectRatio, resolution, size: gptImageSizes[aspectRatio][index] })),
);

/** GPT Image 1 / 1.5 / 1-mini 仅支持三组固定标准尺寸。 */
export const GPT_IMAGE_1_RESOLUTIONS = ["1K"] as const;
export const GPT_IMAGE_1_ASPECT_RATIOS = ["1:1", "2:3", "3:2"] as const;
export const GPT_IMAGE_1_PRESETS: readonly ImageSizePreset[] = [
  { aspectRatio: "1:1", resolution: "1K", size: "1024x1024" },
  { aspectRatio: "2:3", resolution: "1K", size: "1024x1536" },
  { aspectRatio: "3:2", resolution: "1K", size: "1536x1024" },
];

const GPT_IMAGE_MIN_PIXELS = 655_360;
const GPT_IMAGE_MAX_PIXELS = 8_294_400;
const GPT_IMAGE_MAX_EDGE = 3840;
const GPT_IMAGE_TIER_BUDGET: Record<string, number> = {
  "1K": 1024 * 1024,
  "2K": 2048 * 2048,
  "4K": GPT_IMAGE_MAX_PIXELS,
};

function normalizeSize(size: string) {
  return size.trim().replace(/^(\d{1,5})\s*[xX×]\s*(\d{1,5})$/, "$1x$2");
}

export function isNanoImageModel(...names: string[]) {
  return names.some((name) => /(?:^|\/)nano(?:$|[-_.\s])|nano[-_.\s]?banana|gemini.*image/i.test(name));
}

export function isGptImage1Model(...names: string[]) {
  return names.some((name) => /(?:^|[\/_-])gpt[-_.\s]?image[-_.\s]?1(?:$|[^0-9])/i.test(name));
}

export function isGptImageModel(...names: string[]) {
  return names.some((name) => /(?:^|[\/_-])gpt[-_.\s]?image(?:$|[-_.\s\d.])/i.test(name));
}

/** 按优先级判定模型使用的尺寸预设族（调用方可先传上游模型名、再传对外别名）。 */
export function imageSizeProfile(...names: string[]): ImageSizeProfile | null {
  for (const name of names) {
    if (!name) continue;
    if (isNanoImageModel(name)) return "nano";
    if (isGptImage1Model(name)) return "gpt_image_1";
    if (isGptImageModel(name)) return "gpt_image";
  }
  return null;
}

export function imageSizePresets(profile: ImageSizeProfile): {
  aspectRatios: readonly string[];
  resolutions: readonly string[];
  presets: readonly ImageSizePreset[];
} {
  if (profile === "gpt_image") {
    return {
      aspectRatios: GPT_IMAGE_ASPECT_RATIOS,
      resolutions: GPT_IMAGE_RESOLUTIONS,
      presets: GPT_IMAGE_PRESETS,
    };
  }
  if (profile === "gpt_image_1") {
    return {
      aspectRatios: GPT_IMAGE_1_ASPECT_RATIOS,
      resolutions: GPT_IMAGE_1_RESOLUTIONS,
      presets: GPT_IMAGE_1_PRESETS,
    };
  }
  return {
    aspectRatios: NANO_ASPECT_RATIOS,
    resolutions: NANO_RESOLUTIONS,
    presets: NANO_PRESETS,
  };
}

export function nanoPresetForSize(size: string) {
  const normalized = normalizeSize(size);
  return NANO_PRESETS.find((p) => p.size === normalized);
}

export function nanoPreset(aspectRatio?: string, resolution?: string) {
  const tier = resolution?.toUpperCase();
  return NANO_PRESETS.find((p) => p.aspectRatio === aspectRatio && p.resolution === tier);
}

export function imagePresetForSize(profile: ImageSizeProfile, size: string) {
  const normalized = normalizeSize(size);
  return imageSizePresets(profile).presets.find((p) => p.size === normalized);
}

export function imagePreset(profile: ImageSizeProfile, aspectRatio?: string, resolution?: string) {
  const tier = resolution?.toUpperCase();
  return imageSizePresets(profile).presets.find((p) => p.aspectRatio === aspectRatio && p.resolution === tier);
}

/**
 * 为 GPT Image 2 / 2.5 / 2.6 把任意 1:3 ~ 3:1 的宽高比与 1K / 2K / 4K 分辨率映射为合法的 WxH。
 * 表内组合直接返回精确预设；表外合法比例按像素预算对齐到 16 的倍数。
 */
export function computeGptImageSize(aspectRatio?: string, resolution?: string): string | undefined {
  if (!aspectRatio || !resolution) return undefined;
  const tier = resolution.toUpperCase();
  const preset = imagePreset("gpt_image", aspectRatio, tier);
  if (preset) return preset.size;

  const budget = GPT_IMAGE_TIER_BUDGET[tier];
  if (!budget) return undefined;
  const match = /^(\d+(?:\.\d+)?)\s*:\s*(\d+(?:\.\d+)?)$/.exec(aspectRatio.trim());
  if (!match) return undefined;
  const rw = Number(match[1]);
  const rh = Number(match[2]);
  if (!Number.isFinite(rw) || !Number.isFinite(rh) || rw <= 0 || rh <= 0) return undefined;
  const ratio = rw / rh;
  if (ratio > 3 || ratio < 1 / 3) return undefined;

  // 先按短边/长边规范化计算，再按方向还原，保证横竖图严格对称
  const swapped = rw > rh;
  const a = swapped ? rh : rw;
  const b = swapped ? rw : rh;
  const normRatio = a / b;
  let shortEdge = Math.max(16, Math.round(Math.sqrt(budget * normRatio) / 16) * 16);
  let longEdge = Math.max(16, Math.round(Math.sqrt(budget / normRatio) / 16) * 16);

  while (longEdge > GPT_IMAGE_MAX_EDGE || shortEdge * longEdge > GPT_IMAGE_MAX_PIXELS) {
    if (longEdge / b >= shortEdge / a && longEdge > 16) longEdge -= 16;
    else if (shortEdge > 16) shortEdge -= 16;
    else break;
  }
  while (shortEdge * longEdge < GPT_IMAGE_MIN_PIXELS) {
    if (shortEdge / a <= longEdge / b) shortEdge += 16;
    else longEdge += 16;
  }
  while (longEdge > shortEdge * 3) {
    longEdge -= 16;
  }
  if (
    longEdge > GPT_IMAGE_MAX_EDGE ||
    shortEdge * longEdge < GPT_IMAGE_MIN_PIXELS ||
    shortEdge * longEdge > GPT_IMAGE_MAX_PIXELS ||
    longEdge / shortEdge > 3
  ) {
    return undefined;
  }
  return swapped ? `${longEdge}x${shortEdge}` : `${shortEdge}x${longEdge}`;
}
