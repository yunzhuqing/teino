/** Nano 的实际像素值有取整，不能通过约分或等倍缩放推算。 */
export const NANO_RESOLUTIONS = ["1K", "2K", "4K", "8K"] as const;
const sizes: Record<string, [string, string, string, string]> = {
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

export const NANO_ASPECT_RATIOS = Object.keys(sizes);
export const NANO_PRESETS = NANO_RESOLUTIONS.flatMap((resolution, index) =>
  NANO_ASPECT_RATIOS.map((aspectRatio) => ({ aspectRatio, resolution, size: sizes[aspectRatio][index] })),
);

export function isNanoImageModel(...names: string[]) {
  return names.some((name) => /(?:^|\/)nano(?:$|[-_.\s])|nano[-_.\s]?banana|gemini.*image/i.test(name));
}

export function nanoPresetForSize(size: string) {
  const normalized = size.trim().replace(/^(\d{1,5})\s*[xX×]\s*(\d{1,5})$/, "$1x$2");
  return NANO_PRESETS.find((p) => p.size === normalized);
}

export function nanoPreset(aspectRatio?: string, resolution?: string) {
  const tier = resolution?.toUpperCase();
  return NANO_PRESETS.find((p) => p.aspectRatio === aspectRatio && p.resolution === tier);
}
