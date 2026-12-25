import type { ImageOperation } from "./upstream";

/** Only the official OpenRouter Images endpoint needs this upstream translation. */
export function isOpenRouterEdit(baseUrl: string, operation: ImageOperation) {
  return operation === "edits" && /^https:\/\/openrouter\.ai(?::443)?(?:\/|$)/i.test(baseUrl);
}

/** OpenRouter uses the generation endpoint for image-to-image requests, not /images/edits. */
export async function buildOpenRouterEdit(form: FormData) {
  if (form.has("mask")) throw new Error("OpenRouter 不支持蒙版编辑，请移除蒙版或切换模型。");
  const references: { type: "image_url"; image_url: { url: string } }[] = [];
  const fields: Record<string, unknown> = Object.create(null);
  for (const [key, value] of form) {
    if (key === "image" || key === "image[]") {
      if (typeof value === "string" || !value.size || !value.type.startsWith("image/")) {
        throw new Error("OpenRouter 编辑需要上传有效的图片文件。");
      }
      const data = Buffer.from(await value.arrayBuffer()).toString("base64");
      references.push({ type: "image_url", image_url: { url: `data:${value.type};base64,${data}` } });
    } else if (typeof value !== "string") {
      throw new Error(`OpenRouter 不支持文件字段 ${key}`);
    } else if (key === "n" || key === "output_compression" || key === "seed") {
      const number = Number(value);
      if (!value.trim() || !Number.isSafeInteger(number)) throw new Error(`${key} 必须为整数`);
      fields[key] = number;
    } else if (key === "stream") {
      if (value !== "false") throw new Error("OpenRouter 图片编辑暂不支持流式响应。");
    } else {
      fields[key] = value;
    }
  }
  if (!references.length) throw new Error("OpenRouter 编辑需要上传原图。");
  return { operation: "generations" as const, body: { ...fields, input_references: references } };
}
