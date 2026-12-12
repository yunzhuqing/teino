export type GeminiAction = "generateContent" | "streamGenerateContent";

/**
 * 解析 Gemini 路径段 `{model}:generateContent` 或 `{model}:streamGenerateContent`。
 * 返回 null 表示不是受支持的方法。
 */
export function parseGeminiModelAction(slug: readonly string[]): { model: string; action: GeminiAction } | null {
  if (slug.length === 0) return null;
  const raw = slug.map((s) => decodeURIComponent(s)).join("/");
  const colon = raw.lastIndexOf(":");
  if (colon <= 0) return null;
  const model = raw.slice(0, colon).trim();
  const action = raw.slice(colon + 1).trim();
  if (!model) return null;
  if (action !== "generateContent" && action !== "streamGenerateContent") return null;
  return { model, action };
}
