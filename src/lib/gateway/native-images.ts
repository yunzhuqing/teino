/** 每次尝试单独复制请求，避免改写原始表单或影响其他协议的故障转移。 */
export function buildNativeImageRequest(
  body: Record<string, unknown> | null,
  form: FormData | null,
  model: string,
  wantsUrl: boolean,
  mappedSize?: string,
  stripDimensionParams = Boolean(mappedSize),
): FormData | string {
  const omit = new Set<string>();
  if (wantsUrl) omit.add("response_format");
  if (mappedSize || stripDimensionParams) {
    omit.add("aspect_ratio");
    omit.add("resolution");
  }
  if (form) {
    const next = new FormData();
    for (const [key, value] of form) if (!omit.has(key)) next.append(key, value);
    next.set("model", model);
    if (mappedSize) next.set("size", mappedSize);
    return next;
  }
  const next: Record<string, unknown> = { ...body, model };
  for (const key of omit) delete next[key];
  if (mappedSize) next.size = mappedSize;
  return JSON.stringify(next);
}
