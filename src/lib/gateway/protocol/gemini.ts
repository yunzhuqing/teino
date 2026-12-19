import {
  asArray,
  genId,
  InvalidRequestError,
  isObj,
  mergeAdjacent,
  num,
  present,
  str,
  textOf,
  UnsupportedFieldError,
  type IrFileSource,
  type IrImageSource,
  type IrMessage,
  type IrPart,
  type IrReasoningEffort,
  type IrResponseFormat,
  type IrStopReason,
  type IrTool,
  type IrToolChoice,
  type IrUsage,
  type Obj,
} from "../ir";
import type { SseEvent } from "../sse";
import { parseJson, parseReasoningEffort, sse, UpstreamStreamError, type Codec } from "./shared";

/** Gemini 原生服务端能力，无法跨协议映射到 OpenAI / Anthropic（同协议透传不受限制） */
const UNSUPPORTED_TOP = ["cachedContent", "cached_content"];

function pick(o: Obj, camel: string, snake: string): unknown {
  return o[camel] !== undefined ? o[camel] : o[snake];
}

function parseInlineData(raw: Obj): IrPart {
  const mime = str(pick(raw, "mimeType", "mime_type")) ?? "image/png";
  const data = str(raw.data) ?? "";
  if (mime.toLowerCase().startsWith("image/")) {
    return { type: "image", source: { type: "base64", mediaType: mime, data } };
  }
  return { type: "file", source: { type: "base64", mediaType: mime, data } };
}

function parseFileData(raw: Obj, where: string): IrPart {
  const mime = str(pick(raw, "mimeType", "mime_type")) ?? "";
  const uri = str(pick(raw, "fileUri", "file_uri")) ?? "";
  if (!/^https?:\/\//i.test(uri)) {
    throw new UnsupportedFieldError(`${where}.fileData`, "跨协议仅支持 http(s) 链接");
  }
  if (!mime || mime.toLowerCase().startsWith("image/")) {
    return { type: "image", source: { type: "url", url: uri } };
  }
  return { type: "file", source: { type: "url", url: uri } };
}

function parseParts(parts: unknown, where: string, pendingCalls?: Map<string, string[]>): IrPart[] {
  const out: IrPart[] = [];
  for (const p of asArray(parts)) {
    if (!isObj(p)) continue;
    if (typeof p.text === "string") {
      if (p.thought === true) out.push({ type: "reasoning", text: p.text });
      else out.push({ type: "text", text: p.text });
      continue;
    }
    const inline = pick(p, "inlineData", "inline_data");
    if (isObj(inline)) {
      out.push(parseInlineData(inline));
      continue;
    }
    const fileData = pick(p, "fileData", "file_data");
    if (isObj(fileData)) {
      out.push(parseFileData(fileData, where));
      continue;
    }
    const fc = pick(p, "functionCall", "function_call");
    if (isObj(fc)) {
      const name = str(fc.name) ?? "";
      const id = str(fc.id) ?? genId("call");
      if (pendingCalls && name) {
        const q = pendingCalls.get(name);
        if (q) q.push(id);
        else pendingCalls.set(name, [id]);
      }
      out.push({ type: "tool_use", id, name, input: isObj(fc.args) ? fc.args : {} });
      continue;
    }
    const fr = pick(p, "functionResponse", "function_response");
    if (isObj(fr)) {
      const name = str(fr.name) ?? "";
      const matched = pendingCalls?.get(name)?.shift();
      const id = str(fr.id) ?? matched ?? name;
      const resp = fr.response;
      const text = typeof resp === "string" ? resp : JSON.stringify(resp ?? {});
      out.push({ type: "tool_result", toolUseId: id, content: [{ type: "text", text }] });
      continue;
    }
    if (present(p, "executableCode") || present(p, "executable_code") || present(p, "codeExecutionResult") || present(p, "code_execution_result")) {
      throw new UnsupportedFieldError(`${where}.codeExecution`);
    }
  }
  return out;
}

function parseTools(rawTools: unknown): { tools: IrTool[]; webSearch: boolean } {
  const out: IrTool[] = [];
  let webSearch = false;
  for (const t of asArray(rawTools)) {
    if (!isObj(t)) throw new InvalidRequestError("tools 项必须是对象");
    if (hasWebSearch(t)) {
      webSearch = true;
    }
    if (present(t, "codeExecution") || present(t, "code_execution")) {
      throw new UnsupportedFieldError("tools.codeExecution", "代码执行仅在 Gemini generateContent 同协议透传时可用");
    }
    if (present(t, "urlContext") || present(t, "url_context")) {
      throw new UnsupportedFieldError("tools.urlContext", "URL 上下文仅在 Gemini generateContent 同协议透传时可用");
    }
    const decls = pick(t, "functionDeclarations", "function_declarations");
    for (const d of asArray(decls)) {
      if (!isObj(d)) continue;
      const schema = pick(d, "parameters", "parametersJsonSchema") ?? d.parameters_json_schema;
      out.push({
        name: str(d.name) ?? "",
        description: str(d.description),
        inputSchema: isObj(schema) ? schema : { type: "object", properties: {} },
      });
    }
  }
  return { tools: out, webSearch };
}

function hasWebSearch(t: Obj): boolean {
  return (
    present(t, "googleSearch") ||
    present(t, "google_search") ||
    present(t, "googleSearchRetrieval") ||
    present(t, "google_search_retrieval")
  );
}

function buildThinkingConfig(effort: IrReasoningEffort, model: string): Obj {
  // Gemini 2.5 使用 thinkingBudget，Gemini 3+ 使用 thinkingLevel
  if (/gemini-2\.5/i.test(model)) {
    const budget = effort === "none" ? 0 : effort === "minimal" || effort === "low" ? 1024 : effort === "medium" ? 8192 : 24576;
    return { thinkingBudget: budget };
  }
  if (effort === "none") return { thinkingBudget: 0 };
  const level = effort === "minimal" || effort === "low" ? "LOW" : effort === "medium" ? "MEDIUM" : "HIGH";
  return { thinkingLevel: level };
}

function parseThinkingEffort(cfg: Obj): IrReasoningEffort | undefined {
  const tc = pick(cfg, "thinkingConfig", "thinking_config");
  if (!isObj(tc)) return undefined;
  const level = parseReasoningEffort(pick(tc, "thinkingLevel", "thinking_level"));
  if (level) return level;
  const budget = num(pick(tc, "thinkingBudget", "thinking_budget"));
  if (budget === undefined) return undefined;
  if (budget === 0) return "none";
  if (budget <= 2048) return "low";
  if (budget <= 10240) return "medium";
  return "high";
}

function buildFilePart(src: IrFileSource): Obj {
  if (src.type === "base64") {
    return { inlineData: { mimeType: src.mediaType, data: src.data } };
  }
  return { fileData: { fileUri: src.url } };
}

function parseToolChoice(toolConfig: unknown): IrToolChoice | undefined {
  if (!isObj(toolConfig)) return undefined;
  const fcc = pick(toolConfig, "functionCallingConfig", "function_calling_config");
  if (!isObj(fcc)) return undefined;
  const mode = str(fcc.mode)?.toUpperCase();
  const allowed = asArray(pick(fcc, "allowedFunctionNames", "allowed_function_names")).filter((s): s is string => typeof s === "string");
  if (mode === "NONE") return { type: "none" };
  if (mode === "AUTO") return { type: "auto" };
  if (mode === "ANY" || mode === "VALIDATED") {
    if (allowed.length === 1) return { type: "tool", name: allowed[0] };
    return { type: "required" };
  }
  return undefined;
}

function buildImagePart(src: IrImageSource): Obj {
  if (src.type === "base64") {
    return { inlineData: { mimeType: src.mediaType, data: src.data } };
  }
  return { fileData: { fileUri: src.url } };
}

function buildParts(parts: readonly IrPart[], toolNames: Map<string, string>): Obj[] {
  const out: Obj[] = [];
  for (const p of parts) {
    switch (p.type) {
      case "text":
        if (p.text) out.push({ text: p.text });
        break;
      case "image":
        out.push(buildImagePart(p.source));
        break;
      case "file":
        out.push(buildFilePart(p.source));
        break;
      case "tool_use":
        toolNames.set(p.id, p.name);
        out.push({ functionCall: { id: p.id, name: p.name, args: isObj(p.input) ? p.input : {} } });
        break;
      case "tool_result": {
        const name = toolNames.get(p.toolUseId) ?? p.toolUseId;
        const text = textOf(p.content);
        let parsed: unknown;
        try {
          parsed = JSON.parse(text);
        } catch {
          parsed = undefined;
        }
        const response = isObj(parsed) ? parsed : { result: text, ...(p.isError ? { error: true } : {}) };
        out.push({ functionResponse: { id: p.toolUseId, name, response } });
        for (const c of p.content) {
          if (c.type === "image") out.push(buildImagePart(c.source));
          else if (c.type === "file") out.push(buildFilePart(c.source));
        }
        break;
      }
      case "reasoning":
        break;
    }
  }
  return out;
}

/** 清理 Gemini parameters 不接受的顶层 JSON Schema 关键字 */
function sanitizeSchema(schema: Obj): Obj {
  const out: Obj = {};
  for (const [k, v] of Object.entries(schema)) {
    if (k === "$schema" || k === "additionalProperties") continue;
    if (isObj(v)) out[k] = sanitizeSchema(v);
    else if (Array.isArray(v)) out[k] = v.map((item) => (isObj(item) ? sanitizeSchema(item) : item));
    else out[k] = v;
  }
  return out;
}

function parseUsage(u: unknown): IrUsage {
  if (!isObj(u)) return {};
  const rawPrompt = num(pick(u, "promptTokenCount", "prompt_token_count"));
  const cached = num(pick(u, "cachedContentTokenCount", "cached_content_token_count"));
  const cand = num(pick(u, "candidatesTokenCount", "candidates_token_count"));
  const thoughts = num(pick(u, "thoughtsTokenCount", "thoughts_token_count"));
  return {
    inputTokens: rawPrompt === undefined ? undefined : Math.max(0, rawPrompt - (cached ?? 0)),
    outputTokens: cand !== undefined || thoughts !== undefined ? (cand ?? 0) + (thoughts ?? 0) : undefined,
    cacheReadTokens: cached,
  };
}

function buildUsage(u: IrUsage): Obj {
  const fresh = u.inputTokens ?? 0;
  const cached = u.cacheReadTokens ?? 0;
  const prompt = fresh + cached + (u.cacheWriteTokens ?? 0);
  const candidates = u.outputTokens ?? 0;
  return {
    promptTokenCount: prompt,
    candidatesTokenCount: candidates,
    totalTokenCount: prompt + candidates,
    ...(cached ? { cachedContentTokenCount: cached } : {}),
  };
}

function mapFinishReason(reason: unknown, hasToolUse: boolean): IrStopReason {
  if (hasToolUse) return "tool_use";
  if (reason === "MAX_TOKENS") return "max_tokens";
  return "end_turn";
}

function finishReasonOf(stop: IrStopReason): string {
  return stop === "max_tokens" ? "MAX_TOKENS" : "STOP";
}

export const geminiCodec: Codec = {
  usesWebSearch(body) {
    return asArray(body.tools).some((t) => isObj(t) && hasWebSearch(t));
  },

  parseRequest(body) {
    for (const f of UNSUPPORTED_TOP) if (present(body, f)) throw new UnsupportedFieldError(f);

    const genCfg = pick(body, "generationConfig", "generation_config");
    const cfg = isObj(genCfg) ? genCfg : {};
    if ((num(pick(cfg, "candidateCount", "candidate_count")) ?? 1) > 1) {
      throw new UnsupportedFieldError("generationConfig.candidateCount", "仅支持 candidateCount=1");
    }
    const modalities = asArray(pick(cfg, "responseModalities", "response_modalities"));
    if (modalities.some((m) => String(m).toUpperCase() !== "TEXT")) {
      throw new UnsupportedFieldError("generationConfig.responseModalities", "图片/音频生成仅在 Gemini generateContent 同协议透传时可用");
    }
    if (present(cfg, "imageConfig") || present(cfg, "image_config")) {
      throw new UnsupportedFieldError("generationConfig.imageConfig", "图片生成参数仅在 Gemini generateContent 同协议透传时可用");
    }
    const mime = str(pick(cfg, "responseMimeType", "response_mime_type"));
    const rawSchema = pick(cfg, "responseJsonSchema", "response_json_schema") ?? pick(cfg, "responseSchema", "response_schema");
    let responseFormat: IrResponseFormat | undefined;
    if (isObj(rawSchema)) {
      responseFormat = { type: "json_schema", name: "response", schema: rawSchema };
    } else if (mime === "application/json") {
      responseFormat = { type: "json_object" };
    } else if (mime && mime !== "text/plain") {
      throw new UnsupportedFieldError("generationConfig.responseMimeType", mime);
    }

    const sysRaw = pick(body, "systemInstruction", "system_instruction");
    const system = isObj(sysRaw) ? parseParts(sysRaw.parts, "systemInstruction") : typeof sysRaw === "string" ? [{ type: "text" as const, text: sysRaw }] : [];

    const pendingCalls = new Map<string, string[]>();
    const messages: IrMessage[] = [];
    asArray(body.contents).forEach((c, i) => {
      if (!isObj(c)) throw new InvalidRequestError(`contents[${i}] 必须是对象`);
      const rawRole = str(c.role) ?? "user";
      const role: "user" | "assistant" = rawRole === "model" || rawRole === "assistant" ? "assistant" : rawRole === "user" ? "user" : (() => {
        throw new InvalidRequestError(`contents[${i}].role 不合法：${rawRole}`);
      })();
      messages.push({ role, content: parseParts(c.parts, `contents[${i}]`, pendingCalls) });
    });

    const { tools, webSearch } = parseTools(body.tools);
    const stop = asArray(pick(cfg, "stopSequences", "stop_sequences")).filter((s): s is string => typeof s === "string");

    return {
      system,
      messages,
      tools,
      toolChoice: parseToolChoice(pick(body, "toolConfig", "tool_config")),
      responseFormat,
      reasoningEffort: parseThinkingEffort(cfg),
      webSearch: webSearch || undefined,
      maxTokens: num(pick(cfg, "maxOutputTokens", "max_output_tokens")),
      temperature: num(cfg.temperature),
      topP: num(pick(cfg, "topP", "top_p")),
      stopSequences: stop,
      stream: false,
    };
  },

  buildRequest(ir, model) {
    const toolNames = new Map<string, string>();
    const contents = mergeAdjacent(ir.messages)
      .map((m) => ({ role: m.role === "assistant" ? "model" : "user", parts: buildParts(m.content, toolNames) }))
      .filter((m) => m.parts.length > 0);

    const out: Obj = { contents };
    const sysParts = buildParts(ir.system, toolNames);
    if (sysParts.length) out.systemInstruction = { parts: sysParts };

    const toolsOut: Obj[] = [];
    if (ir.tools.length) {
      toolsOut.push({
        functionDeclarations: ir.tools.map((t) => ({
          name: t.name,
          ...(t.description ? { description: t.description } : {}),
          parameters: sanitizeSchema(t.inputSchema),
        })),
      });
      const c = ir.toolChoice;
      if (c) {
        const fcc: Obj =
          c.type === "none"
            ? { mode: "NONE" }
            : c.type === "required"
              ? { mode: "ANY" }
              : c.type === "tool"
                ? { mode: "ANY", allowedFunctionNames: [c.name] }
                : { mode: "AUTO" };
        out.toolConfig = { functionCallingConfig: fcc };
      }
    }
    if (ir.webSearch) toolsOut.push({ googleSearch: {} });
    if (toolsOut.length) out.tools = toolsOut;

    const genCfg: Obj = {};
    if (ir.maxTokens !== undefined) genCfg.maxOutputTokens = ir.maxTokens;
    if (ir.temperature !== undefined) genCfg.temperature = ir.temperature;
    if (ir.topP !== undefined) genCfg.topP = ir.topP;
    if (ir.stopSequences.length) genCfg.stopSequences = ir.stopSequences;
    if (ir.responseFormat) {
      genCfg.responseMimeType = "application/json";
      if (ir.responseFormat.type === "json_schema") {
        genCfg.responseJsonSchema = ir.responseFormat.schema;
      }
    }
    if (ir.reasoningEffort) {
      genCfg.thinkingConfig = buildThinkingConfig(ir.reasoningEffort, model);
    }
    if (Object.keys(genCfg).length) out.generationConfig = genCfg;

    return out;
  },

  parseResponse(body) {
    const b = isObj(body) ? body : {};
    const cand = isObj(asArray(b.candidates)[0]) ? (asArray(b.candidates)[0] as Obj) : {};
    const contentObj = isObj(cand.content) ? cand.content : {};
    const parts = parseParts(contentObj.parts, "candidates[0].content");
    const hasToolUse = parts.some((p) => p.type === "tool_use");
    return {
      id: str(b.responseId),
      model: str(b.modelVersion),
      stopReason: mapFinishReason(cand.finishReason ?? cand.finish_reason, hasToolUse),
      content: parts,
      usage: parseUsage(pick(b, "usageMetadata", "usage_metadata")),
    };
  },

  buildResponse(ir, ctx) {
    const toolNames = new Map<string, string>();
    const parts = buildParts(ir.content, toolNames);
    return {
      responseId: ir.id ?? genId("resp"),
      modelVersion: ctx.model,
      candidates: [
        {
          index: 0,
          content: { role: "model", parts },
          finishReason: finishReasonOf(ir.stopReason),
        },
      ],
      usageMetadata: buildUsage(ir.usage),
    };
  },

  async *decodeStream(events) {
    let started = false;
    let index = -1;
    let open: "text" | "reasoning" | null = null;
    let sawTool = false;
    let finishReason: unknown;
    const usage: IrUsage = {};

    function* close() {
      if (open) yield { type: "block_stop" as const, index };
      open = null;
    }
    function* openTextBlock(kind: "text" | "reasoning") {
      yield* close();
      index++;
      open = kind;
      yield { type: "block_start" as const, index, part: kind === "reasoning" ? { type: "reasoning" as const, text: "" } : { type: "text" as const, text: "" } };
    }

    for await (const ev of events) {
      const d = parseJson(ev.data);
      if (!isObj(d)) continue;
      if (isObj(d.error)) throw new UpstreamStreamError(str(d.error.message) ?? "上游流式响应出错");
      if (!started) {
        started = true;
        yield { type: "message_start" as const, id: str(d.responseId) };
      }
      const u = parseUsage(pick(d, "usageMetadata", "usage_metadata"));
      if (u.inputTokens !== undefined) usage.inputTokens = u.inputTokens;
      if (u.outputTokens !== undefined) usage.outputTokens = u.outputTokens;
      if (u.cacheReadTokens !== undefined && usage.cacheReadTokens === undefined) usage.cacheReadTokens = u.cacheReadTokens;

      const cand = asArray(d.candidates)[0];
      if (!isObj(cand)) continue;
      const contentObj = isObj(cand.content) ? cand.content : {};
      for (const p of asArray(contentObj.parts)) {
        if (!isObj(p)) continue;
        if (typeof p.text === "string" && p.text.length > 0) {
          if (p.thought === true) {
            if (open !== "reasoning") yield* openTextBlock("reasoning");
            yield { type: "reasoning_delta" as const, index, text: p.text };
          } else {
            if (open !== "text") yield* openTextBlock("text");
            yield { type: "text_delta" as const, index, text: p.text };
          }
          continue;
        }
        const fc = pick(p, "functionCall", "function_call");
        if (isObj(fc)) {
          sawTool = true;
          yield* close();
          index++;
          const id = str(fc.id) ?? genId("call");
          const name = str(fc.name) ?? "";
          yield { type: "block_start" as const, index, part: { type: "tool_use" as const, id, name, input: {} } };
          yield { type: "json_delta" as const, index, partialJson: JSON.stringify(isObj(fc.args) ? fc.args : {}) };
          yield { type: "block_stop" as const, index };
        }
      }
      const fr = cand.finishReason ?? cand.finish_reason;
      if (fr) finishReason = fr;
    }

    if (!started) throw new UpstreamStreamError("上游流未返回任何数据");
    yield* close();
    yield { type: "message_delta" as const, stopReason: mapFinishReason(finishReason, sawTool), usage };
    yield { type: "message_stop" as const };
  },

  async *encodeStream(events, ctx) {
    const responseId = genId("resp");
    const tools = new Map<number, { id: string; name: string; buf: string }>();
    let stopReason: IrStopReason = "end_turn";
    const usage: IrUsage = {};

    for await (const ev of events) {
      switch (ev.type) {
        case "message_start":
          Object.assign(usage, ev.usage);
          break;
        case "block_start":
          if (ev.part.type === "tool_use") {
            tools.set(ev.index, { id: ev.part.id, name: ev.part.name, buf: "" });
          }
          break;
        case "text_delta":
          yield sse({
            responseId,
            modelVersion: ctx.model,
            candidates: [{ index: 0, content: { role: "model", parts: [{ text: ev.text }] } }],
          });
          break;
        case "json_delta": {
          const t = tools.get(ev.index);
          if (t) t.buf += ev.partialJson;
          break;
        }
        case "block_stop": {
          const t = tools.get(ev.index);
          if (t) {
            let args: Obj = {};
            try {
              const parsed = JSON.parse(t.buf || "{}");
              if (isObj(parsed)) args = parsed;
            } catch {
              // 忽略非法 JSON，回退空对象
            }
            yield sse({
              responseId,
              modelVersion: ctx.model,
              candidates: [{ index: 0, content: { role: "model", parts: [{ functionCall: { id: t.id, name: t.name, args } }] } }],
            });
            tools.delete(ev.index);
          }
          break;
        }
        case "message_delta":
          if (ev.stopReason) stopReason = ev.stopReason;
          if (ev.usage?.inputTokens !== undefined) usage.inputTokens = ev.usage.inputTokens;
          if (ev.usage?.outputTokens !== undefined) usage.outputTokens = ev.usage.outputTokens;
          if (ev.usage?.cacheReadTokens !== undefined) usage.cacheReadTokens = ev.usage.cacheReadTokens;
          if (ev.usage?.cacheWriteTokens !== undefined) usage.cacheWriteTokens = ev.usage.cacheWriteTokens;
          break;
        case "message_stop":
          yield sse({
            responseId,
            modelVersion: ctx.model,
            candidates: [{ index: 0, content: { role: "model", parts: [] }, finishReason: finishReasonOf(stopReason) }],
            usageMetadata: buildUsage(usage),
          });
          break;
      }
    }
  },

  streamError(message): SseEvent[] {
    return [sse({ error: { code: 502, message, status: "INTERNAL" } })];
  },
};
