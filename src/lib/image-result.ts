export interface ResultImage {
  b64_json?: string;
  mimeType?: string;
  url?: string;
  revised_prompt?: string;
}

export function resultSource(image: ResultImage) {
  const data = image.b64_json;
  if (!data) return image.url;
  if (data.startsWith("data:")) return data;
  // OpenAI-compatible responses may omit the MIME type even for JPEG/WebP.
  const type = image.mimeType || (data.startsWith("/9j/") ? "image/jpeg" : data.startsWith("UklGR") ? "image/webp" : "image/png");
  return `data:${type};base64,${data}`;
}

/** Read the selected result in the browser, never proxy third-party URLs through the gateway. */
export async function resultFile(src: string, index: number): Promise<File> {
  const response = await fetch(src, {
    credentials: "omit",
    referrerPolicy: "no-referrer",
    signal: AbortSignal.timeout(30_000),
  });
  if (!response.ok) throw new Error("Image unavailable");
  const blob = await response.blob();
  const type = blob.type.split(";")[0];
  if (!blob.size || !["image/png", "image/jpeg", "image/webp"].includes(type)) {
    throw new Error("Unsupported image");
  }
  return new File([blob], `image-${index + 1}.${type.slice(6)}`, { type });
}
