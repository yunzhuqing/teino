import {
  asArray,
  genId,
  InvalidRequestError,
  isObj,
  num,
  parseToolArguments,
  present,
  str,
  textOf,
  UnsupportedFieldError,
  type IrMessage,
  type IrPart,
  type IrResponseFormat,
  type IrStopReason,
  type IrTool,
  type IrToolChoice,
  type IrUsage,
  type Obj,
} from "../ir";
import { fileFromData, fileToDataUrl, imageFromUrl, imageToUrl, parseJson, parseReasoningEffort, sse, UpstreamStreamError, type Codec } from "./shared";

/** 依赖 OpenAI 服务端状态或专有能力，跨协议无法实现 */
const UNSUPPORTED = ["previous_response_id", "conversation", "prompt", "top_logprobs", "max_tool_calls"];
/** include 中允许出现的项 */
const SUPPORTED_INCLUDE = new Set(["reasoning.encrypted_content"]);
const WEB_SEARCH_TYPES = new Set(["web_search", "web_search_preview", "web_search_preview_2025_03_11"]);

function rejectUnsupported(body: Obj) {
  for (const f of UNSUPPORTED) if (present(body, f)) throw new UnsupportedFieldError(f);
  if (body.store === true) throw new UnsupportedFieldError("store", "跨协议调用无法在服务端保存响应，请传 store: false");
  if (body.background === true) throw new UnsupportedFieldError("background");
  if (body.truncation === "auto") throw new UnsupportedFieldError("truncation");
  const include = asArray(body.include).find((i) => !SUPPORTED_INCLUDE.has(String(i)));
  if (include !== undefined) throw new UnsupportedFieldError(`include: ${String(include)}`);
  const format = isObj(body.text) && isObj(body.text.format) ? body.text.format.type : undefined;
  if (format !== undefined && format !== "text" && format !== "json_object" && format !== "json_schema") {
    throw new UnsupportedFieldError("text.format", `type=${String(format)}`);
  }
}

function parseResponseFormat(text: unknown): IrResponseFormat | undefined {
  if (!isObj(text) || !isObj(text.format)) return undefined;
  const f = text.format;
  if (f.type === "json_object") return { type: "json_object" };
  if (f.type === "json_schema") {
    if (!isObj(f.schema)) throw new InvalidRequestError("text.format.schema 必须是对象");
    return {
      type: "json_schema",
      name: str(f.name) ?? "response",
      description: str(f.description),
      schema: f.schema,
      strict: typeof f.strict === "boolean" ? f.strict : undefined,
    };
  }
  return undefined;
}

function parseContent(content: unknown, where: string): IrPart[] {
  if (typeof content === "string") return content ? [{ type: "text", text: content }] : [];
  const out: IrPart[] = [];
  for (const p of asArray(content)) {
    if (!isObj(p)) continue;
    switch (p.type) {
      case "input_text":
      case "output_text":
        out.push({ type: "text", text: str(p.text) ?? "" });
        break;
      case "refusal":
        out.push({ type: "text", text: str(p.refusal) ?? "" });
        break;
      case "input_image": {
        const url = str(p.image_url);
        if (!url) throw new UnsupportedFieldError(`${where}.input_image.file_id`, "仅支持 image_url");
        out.push({ type: "image", source: imageFromUrl(url) });
        break;
      }
      case "input_file": {
        const filename = str(p.filename);
        const fileData = str(p.file_data);
        const fileUrl = str(p.file_url);
        if (fileData) out.push({ type: "file", source: fileFromData(fileData, filename), filename });
        else if (fileUrl) out.push({ type: "file", source: { type: "url", url: fileUrl }, filename });
        else throw new UnsupportedFieldError(`${where}.input_file.file_id`, "仅支持 file_data 或 file_url");
        break;
      }
      default:
        throw new UnsupportedFieldError(`${where} 中的 ${String(p.type)} 内容`);
    }
  }
  return out;
}

function parseToolChoice(v: unknown): { choice?: IrToolChoice; allowedNames?: Set<string> } {
  if (v === "auto" || v === "none" || v === "required") return { choice: { type: v } };
  if (!isObj(v)) return {};
  if (v.type === "function" || v.type === "custom") {
    return { choice: { type: "tool", name: qualifyToolName(str(v.namespace), str(v.name) ?? "") } };
  }
  if (v.type === "allowed_tools") {
    const mode = v.mode === "required" ? "required" : "auto";
    const allowedNames = new Set<string>();
    for (const item of asArray(v.tools)) {
      if (!isObj(item)) continue;
      if (item.type === "function" || item.type === "custom") {
        const q = qualifyToolName(str(item.namespace), str(item.name) ?? "");
        if (q) allowedNames.add(q);
      } else {
        throw new UnsupportedFieldError(`tool_choice.allowed_tools 中的 ${String(item.type)}`);
      }
    }
    return { choice: { type: mode }, allowedNames };
  }
  throw new UnsupportedFieldError(`tool_choice.type=${String(v.type)}`);
}

/** 将 Responses 的 namespace 工具名扁平化为跨协议合法的函数名 */
function qualifyToolName(namespace: string | undefined, name: string): string {
  if (!namespace) return name;
  const safeNs = namespace.replace(/[^a-zA-Z0-9_-]/g, "_");
  return `${safeNs}__${name}`;
}

interface ToolOrigin {
  name: string;
  namespace?: string;
  custom?: boolean;
}

/** 从客户端原始请求 tools 构建「扁平函数名 → 原始元数据」反查表，响应时还原 namespace / custom */
function buildToolOriginMap(rawTools: unknown): Map<string, ToolOrigin> {
  const map = new Map<string, ToolOrigin>();
  for (const t of asArray(rawTools)) {
    if (!isObj(t)) continue;
    if (t.type === "custom") {
      const name = str(t.name) ?? "";
      if (name) map.set(name, { name, custom: true });
    } else if (t.type === "namespace") {
      const ns = str(t.name) ?? "";
      if (!ns) continue;
      for (const child of asArray(t.tools)) {
        if (!isObj(child) || (child.type !== "function" && child.type !== "custom")) continue;
        const name = str(child.name) ?? "";
        if (name) map.set(qualifyToolName(ns, name), { name, namespace: ns, custom: child.type === "custom" });
      }
    }
  }
  return map;
}

const CUSTOM_TOOL_SCHEMA: Obj = {
  type: "object",
  properties: { input: { type: "string", description: "Raw input string for the custom tool" } },
  required: ["input"],
};

function customInputToString(input: unknown): string {
  if (typeof input === "string") return input;
  if (isObj(input) && typeof input.input === "string") return input.input;
  return JSON.stringify(input ?? {});
}

/** 与 Chat Completions 同理：Responses 的 input_tokens 包含命中缓存的部分，需减出单独计数 */
function parseUsage(u: unknown): IrUsage {
  if (!isObj(u)) return {};
  const input = num(u.input_tokens);
  const details = u.input_tokens_details;
  const cached = isObj(details) ? num(details.cached_tokens) : undefined;
  return {
    inputTokens: input === undefined ? undefined : Math.max(0, input - (cached ?? 0)),
    outputTokens: num(u.output_tokens),
    cacheReadTokens: cached,
    // 不写 cacheWriteTokens：Responses 没有缓存写入的计费概念
  };
}

function buildUsage(u: IrUsage) {
  const fresh = u.inputTokens ?? 0;
  const cached = u.cacheReadTokens ?? 0;
  const i = fresh + cached + (u.cacheWriteTokens ?? 0);
  const o = u.outputTokens ?? 0;
  return {
    input_tokens: i,
    input_tokens_details: { cached_tokens: cached },
    output_tokens: o,
    output_tokens_details: { reasoning_tokens: 0 },
    total_tokens: i + o,
  };
}

function stopFromResponse(r: Obj, hasToolUse: boolean): IrStopReason {
  if (r.status === "incomplete" && isObj(r.incomplete_details) && r.incomplete_details.reason === "max_output_tokens") return "max_tokens";
  return hasToolUse ? "tool_use" : "end_turn";
}

function reasoningItem(id: string, encrypted?: string) {
  return { id, type: "reasoning", summary: [], ...(encrypted ? { encrypted_content: encrypted } : {}) };
}

function messageItem(id: string, text: string, status = "completed") {
  return { id, type: "message", status, role: "assistant", content: [{ type: "output_text", text, annotations: [] }] };
}

function functionCallItem(id: string, callId: string, name: string, args: string, status = "completed", namespace?: string) {
  return { id, type: "function_call", status, call_id: callId, name, ...(namespace ? { namespace } : {}), arguments: args };
}

function customToolCallItem(id: string, callId: string, name: string, input: string, status = "completed", namespace?: string) {
  return { id, type: "custom_tool_call", status, call_id: callId, name, ...(namespace ? { namespace } : {}), input };
}

function responseObject(o: { id: string; model: string; status: string; output: Obj[]; usage: IrUsage | null; stop?: IrStopReason }) {
  return {
    id: o.id,
    object: "response",
    created_at: Math.floor(Date.now() / 1000),
    status: o.status,
    error: null,
    incomplete_details: o.stop === "max_tokens" ? { reason: "max_output_tokens" } : null,
    model: o.model,
    output: o.output,
    parallel_tool_calls: true,
    tool_choice: "auto",
    tools: [],
    store: false,
    usage: o.usage ? buildUsage(o.usage) : null,
    metadata: {},
  };
}

export const openaiResponsesCodec: Codec = {
  usesWebSearch(body) {
    return asArray(body.tools).some((t) => isObj(t) && typeof t.type === "string" && WEB_SEARCH_TYPES.has(t.type));
  },

  parseRequest(body) {
    rejectUnsupported(body);
    const system = parseContent(body.instructions ?? "", "instructions");
    const messages: IrMessage[] = [];
    const input = typeof body.input === "string" ? [{ type: "message", role: "user", content: body.input }] : asArray(body.input);

    let pendingReasoning: string | undefined;
    input.forEach((item, i) => {
      if (!isObj(item)) throw new InvalidRequestError(`input[${i}] 必须是对象`);
      const where = `input[${i}]`;
      const type = item.type ?? (item.role ? "message" : undefined);
      if (type === "reasoning") {
        pendingReasoning = str(item.encrypted_content);
        return;
      }
      const replay = pendingReasoning ? { encryptedReasoning: pendingReasoning } : {};
      pendingReasoning = undefined;
      switch (type) {
        case "message": {
          const content = parseContent(item.content, where);
          if (item.role === "system" || item.role === "developer") system.push(...content);
          else if (item.role === "user") messages.push({ role: item.role, content });
          else if (item.role === "assistant") messages.push({ role: item.role, content, ...replay });
          else throw new InvalidRequestError(`${where}.role 不合法`);
          break;
        }
        case "function_call":
          messages.push({
            role: "assistant",
            ...replay,
            content: [
              {
                type: "tool_use",
                id: str(item.call_id) ?? genId("call"),
                name: qualifyToolName(str(item.namespace), str(item.name) ?? ""),
                input: parseToolArguments(item.arguments, `${where}.arguments`),
              },
            ],
          });
          break;
        case "custom_tool_call":
          messages.push({
            role: "assistant",
            ...replay,
            content: [
              {
                type: "tool_use",
                id: str(item.call_id) ?? genId("call"),
                name: qualifyToolName(str(item.namespace), str(item.name) ?? ""),
                input: { input: str(item.input) ?? "" },
              },
            ],
          });
          break;
        case "function_call_output":
        case "custom_tool_call_output":
          messages.push({
            role: "user",
            content: [{ type: "tool_result", toolUseId: str(item.call_id) ?? "", content: parseContent(item.output ?? "", where) }],
          });
          break;
        default:
          throw new UnsupportedFieldError(`${where}.type=${String(type)}`);
      }
    });

    const parsedTools: IrTool[] = [];
    let webSearch = false;
    for (const t of asArray(body.tools)) {
      if (!isObj(t)) throw new UnsupportedFieldError("内置工具 非法");
      if (t.type === "function") {
        parsedTools.push({
          name: str(t.name) ?? "",
          description: str(t.description),
          inputSchema: isObj(t.parameters) ? t.parameters : { type: "object", properties: {} },
          strict: typeof t.strict === "boolean" ? t.strict : undefined,
        });
      } else if (t.type === "custom") {
        parsedTools.push({
          name: str(t.name) ?? "",
          description: str(t.description),
          inputSchema: CUSTOM_TOOL_SCHEMA,
        });
      } else if (t.type === "namespace") {
        const ns = str(t.name) ?? "";
        const nsDesc = str(t.description);
        for (const child of asArray(t.tools)) {
          if (!isObj(child) || (child.type !== "function" && child.type !== "custom")) {
            throw new UnsupportedFieldError(`内置工具 namespace.${isObj(child) ? String(child.type) : "非法"}`);
          }
          parsedTools.push({
            name: qualifyToolName(ns || undefined, str(child.name) ?? ""),
            description: str(child.description) ?? nsDesc,
            inputSchema:
              child.type === "custom" ? CUSTOM_TOOL_SCHEMA : isObj(child.parameters) ? child.parameters : { type: "object", properties: {} },
            strict: typeof child.strict === "boolean" ? child.strict : undefined,
          });
        }
      } else if (typeof t.type === "string" && WEB_SEARCH_TYPES.has(t.type)) {
        webSearch = true;
      } else {
        throw new UnsupportedFieldError(`内置工具 ${String(t.type)}`);
      }
    }

    const { choice: toolChoice, allowedNames } = parseToolChoice(body.tool_choice);
    const tools = allowedNames ? parsedTools.filter((t) => allowedNames.has(t.name)) : parsedTools;
    const reasoningEffort = isObj(body.reasoning) ? parseReasoningEffort(body.reasoning.effort) : undefined;

    return {
      system,
      messages,
      tools,
      toolChoice,
      parallelToolCalls: typeof body.parallel_tool_calls === "boolean" ? body.parallel_tool_calls : undefined,
      responseFormat: parseResponseFormat(body.text),
      reasoningEffort,
      webSearch: webSearch || undefined,
      maxTokens: num(body.max_output_tokens),
      temperature: num(body.temperature),
      topP: num(body.top_p),
      stopSequences: [],
      stream: body.stream === true,
    };
  },

  buildRequest(ir, model) {
    if (ir.stopSequences.length) throw new UnsupportedFieldError("stop_sequences", "Responses API 不支持停止词");
    const input: Obj[] = [];
    for (const m of ir.messages) {
      let buf: Obj[] = [];
      const flush = () => {
        if (buf.length) input.push({ type: "message", role: m.role, content: buf });
        buf = [];
      };
      for (const p of m.content) {
        if (p.type === "text") buf.push({ type: m.role === "user" ? "input_text" : "output_text", text: p.text });
        else if (p.type === "image") buf.push({ type: "input_image", image_url: imageToUrl(p.source) });
        else if (p.type === "file") {
          buf.push(
            p.source.type === "base64"
              ? { type: "input_file", file_data: fileToDataUrl(p.source), ...(p.filename ? { filename: p.filename } : {}) }
              : { type: "input_file", file_url: p.source.url, ...(p.filename ? { filename: p.filename } : {}) },
          );
        } else if (p.type === "tool_use") {
          flush();
          input.push({ type: "function_call", call_id: p.id, name: p.name, arguments: JSON.stringify(p.input ?? {}) });
        } else if (p.type === "tool_result") {
          flush();
          const hasMedia = p.content.some((c) => c.type === "image" || c.type === "file");
          const output = hasMedia
            ? p.content.flatMap((c): Obj[] => {
                if (c.type === "text") return [{ type: "input_text", text: c.text }];
                if (c.type === "image") return [{ type: "input_image", image_url: imageToUrl(c.source) }];
                if (c.type === "file") {
                  return [
                    c.source.type === "base64"
                      ? { type: "input_file", file_data: fileToDataUrl(c.source), ...(c.filename ? { filename: c.filename } : {}) }
                      : { type: "input_file", file_url: c.source.url, ...(c.filename ? { filename: c.filename } : {}) },
                  ];
                }
                return [];
              })
            : textOf(p.content);
          input.push({ type: "function_call_output", call_id: p.toolUseId, output });
        }
      }
      flush();
    }

    const out: Obj = { model, input, store: false };
    const instructions = textOf(ir.system);
    if (instructions) out.instructions = instructions;

    const outTools: Obj[] = ir.tools.map((t) => ({
      type: "function",
      name: t.name,
      ...(t.description ? { description: t.description } : {}),
      parameters: t.inputSchema,
      ...(t.strict !== undefined ? { strict: t.strict } : {}),
    }));
    if (ir.webSearch) outTools.push({ type: "web_search_preview" });
    if (outTools.length) {
      out.tools = outTools;
      const c = ir.toolChoice;
      if (c) out.tool_choice = c.type === "tool" ? { type: "function", name: c.name } : c.type;
    }
    if (ir.parallelToolCalls !== undefined) out.parallel_tool_calls = ir.parallelToolCalls;
    if (ir.responseFormat) {
      out.text = {
        format:
          ir.responseFormat.type === "json_object"
            ? { type: "json_object" }
            : {
                type: "json_schema",
                name: ir.responseFormat.name,
                ...(ir.responseFormat.description ? { description: ir.responseFormat.description } : {}),
                schema: ir.responseFormat.schema,
                ...(ir.responseFormat.strict !== undefined ? { strict: ir.responseFormat.strict } : {}),
              },
      };
    }
    if (ir.reasoningEffort) {
      out.reasoning = { effort: ir.reasoningEffort === "max" ? "xhigh" : ir.reasoningEffort };
    }
    if (ir.maxTokens !== undefined) out.max_output_tokens = ir.maxTokens;
    if (ir.temperature !== undefined) out.temperature = ir.temperature;
    if (ir.topP !== undefined) out.top_p = ir.topP;
    if (ir.stream) out.stream = true;
    return out;
  },

  parseResponse(body) {
    const b = isObj(body) ? body : {};
    const content: IrPart[] = [];
    for (const item of asArray(b.output)) {
      if (!isObj(item)) continue;
      if (item.type === "message") content.push(...parseContent(item.content, "output"));
      else if (item.type === "function_call")
        content.push({
          type: "tool_use",
          id: str(item.call_id) ?? genId("call"),
          name: qualifyToolName(str(item.namespace), str(item.name) ?? ""),
          input: parseToolArguments(item.arguments, "output.function_call.arguments"),
        });
      else if (item.type === "custom_tool_call")
        content.push({
          type: "tool_use",
          id: str(item.call_id) ?? genId("call"),
          name: qualifyToolName(str(item.namespace), str(item.name) ?? ""),
          input: { input: str(item.input) ?? "" },
        });
      else if (item.type === "reasoning") {
        const text = asArray(item.summary).map((s) => (isObj(s) ? (str(s.text) ?? "") : "")).join("\n");
        content.push({ type: "reasoning", text });
      }
    }
    return {
      id: str(b.id),
      model: str(b.model),
      stopReason: stopFromResponse(b, content.some((p) => p.type === "tool_use")),
      content,
      usage: parseUsage(b.usage),
    };
  },

  buildResponse(ir, ctx) {
    const origins = buildToolOriginMap(ctx.request.tools);
    const output: Obj[] = [];
    if (ctx.deepSeekReplay) {
      for (const p of ir.content) {
        if (p.type === "reasoning") output.push(reasoningItem(genId("rs"), ctx.deepSeekReplay.seal(p.text)));
      }
    }
    const text = textOf(ir.content);
    if (text) output.push(messageItem(genId("msg"), text));
    for (const p of ir.content) {
      if (p.type === "tool_use") {
        const origin = origins.get(p.name);
        if (origin?.custom) {
          output.push(customToolCallItem(genId("ctc"), p.id, origin.name, customInputToString(p.input), "completed", origin.namespace));
        } else {
          output.push(functionCallItem(genId("fc"), p.id, origin?.name ?? p.name, JSON.stringify(p.input ?? {}), "completed", origin?.namespace));
        }
      }
    }
    return responseObject({
      id: genId("resp"),
      model: ctx.model,
      status: ir.stopReason === "max_tokens" ? "incomplete" : "completed",
      output,
      usage: ir.usage,
      stop: ir.stopReason,
    });
  },

  async *decodeStream(events) {
    let started = false;
    let index = -1;
    /** 当前打开的块：key 区分 output_index / content_index */
    let open = null as { key: string; kind: "text" | "tool"; deltas: number } | null;
    let sawTool = false;

    function* close() {
      if (open) yield { type: "block_stop" as const, index };
      open = null;
    }
    function* openBlock(key: string, kind: "text" | "tool", part: IrPart) {
      yield* close();
      index++;
      open = { key, kind, deltas: 0 };
      yield { type: "block_start" as const, index, part };
    }

    for await (const ev of events) {
      const d = parseJson(ev.data);
      if (!isObj(d)) continue;
      const out = num(d.output_index) ?? 0;
      switch (d.type) {
        case "response.created": {
          started = true;
          const r = isObj(d.response) ? d.response : {};
          yield { type: "message_start" as const, id: str(r.id) };
          break;
        }
        case "response.output_item.added": {
          const item = isObj(d.item) ? d.item : {};
          if (item.type === "function_call") {
            sawTool = true;
            yield* openBlock(`${out}`, "tool", {
              type: "tool_use",
              id: str(item.call_id) ?? genId("call"),
              name: qualifyToolName(str(item.namespace), str(item.name) ?? ""),
              input: {},
            });
          }
          break;
        }
        case "response.output_text.delta": {
          const key = `${out}:${num(d.content_index) ?? 0}`;
          if (open?.key !== key) yield* openBlock(key, "text", { type: "text", text: "" });
          open!.deltas++;
          yield { type: "text_delta" as const, index, text: str(d.delta) ?? "" };
          break;
        }
        case "response.function_call_arguments.delta":
          if (open?.kind === "tool" && open.key === `${out}`) {
            open.deltas++;
            yield { type: "json_delta" as const, index, partialJson: str(d.delta) ?? "" };
          }
          break;
        case "response.output_item.done": {
          const item = isObj(d.item) ? d.item : {};
          // 部分实现不发 arguments.delta，只在 done 里给完整参数
          if (open?.kind === "tool" && open.key === `${out}` && open.deltas === 0 && str(item.arguments))
            yield { type: "json_delta" as const, index, partialJson: str(item.arguments)! };
          if (open && open.key.split(":")[0] === `${out}`) yield* close();
          break;
        }
        case "response.completed":
        case "response.incomplete": {
          const r = isObj(d.response) ? d.response : {};
          yield* close();
          yield { type: "message_delta" as const, stopReason: stopFromResponse(r, sawTool), usage: parseUsage(r.usage) };
          yield { type: "message_stop" as const };
          return;
        }
        case "response.failed": {
          const r = isObj(d.response) ? d.response : {};
          const err = isObj(r.error) ? r.error : {};
          throw new UpstreamStreamError(str(err.message) ?? "上游响应失败");
        }
        case "error":
          throw new UpstreamStreamError(str(d.message) ?? "上游流式响应出错");
      }
    }
    if (!started) throw new UpstreamStreamError("上游流未返回任何数据");
    yield* close();
    yield { type: "message_delta" as const, stopReason: sawTool ? "tool_use" : "end_turn" };
    yield { type: "message_stop" as const };
  },

  async *encodeStream(events, ctx) {
    const respId = genId("resp");
    const origins = buildToolOriginMap(ctx.request.tools);
    let seq = 0;
    const emit = (type: string, payload: Obj) => sse({ type, sequence_number: seq++, ...payload }, type);

    const output: Obj[] = [];
    const blocks = new Map<
      number,
      { outputIndex: number; itemId: string; kind: "text" | "tool" | "reasoning"; buf: string; callId: string; name: string; namespace?: string; custom?: boolean }
    >();
    let stopReason: IrStopReason = "end_turn";
    const usage: IrUsage = {};

    for await (const ev of events) {
      switch (ev.type) {
        case "message_start": {
          Object.assign(usage, ev.usage);
          const r = responseObject({ id: respId, model: ctx.model, status: "in_progress", output: [], usage: null });
          yield emit("response.created", { response: r });
          yield emit("response.in_progress", { response: r });
          break;
        }
        case "block_start": {
          const outputIndex = output.length;
          output.push({}); // 占位，block_stop 时填入完成态
          if (ev.part.type === "reasoning") {
            const itemId = genId("rs");
            blocks.set(ev.index, { outputIndex, itemId, kind: "reasoning", buf: "", callId: "", name: "" });
            yield emit("response.output_item.added", { output_index: outputIndex, item: reasoningItem(itemId) });
          } else if (ev.part.type === "tool_use") {
            const origin = origins.get(ev.part.name);
            const name = origin?.name ?? ev.part.name;
            const namespace = origin?.namespace;
            const custom = origin?.custom;
            const b = { outputIndex, itemId: genId(custom ? "ctc" : "fc"), kind: "tool" as const, buf: "", callId: ev.part.id, name, namespace, custom };
            blocks.set(ev.index, b);
            yield emit("response.output_item.added", {
              output_index: outputIndex,
              item: custom
                ? customToolCallItem(b.itemId, b.callId, b.name, "", "in_progress", b.namespace)
                : functionCallItem(b.itemId, b.callId, b.name, "", "in_progress", b.namespace),
            });
          } else {
            const b = { outputIndex, itemId: genId("msg"), kind: "text" as const, buf: "", callId: "", name: "" };
            blocks.set(ev.index, b);
            yield emit("response.output_item.added", {
              output_index: outputIndex,
              item: { id: b.itemId, type: "message", status: "in_progress", role: "assistant", content: [] },
            });
            yield emit("response.content_part.added", {
              item_id: b.itemId,
              output_index: outputIndex,
              content_index: 0,
              part: { type: "output_text", text: "", annotations: [] },
            });
          }
          break;
        }
        case "reasoning_delta": {
          const b = blocks.get(ev.index);
          if (b?.kind === "reasoning") b.buf += ev.text;
          break;
        }
        case "text_delta": {
          const b = blocks.get(ev.index);
          if (!b) break;
          b.buf += ev.text;
          yield emit("response.output_text.delta", { item_id: b.itemId, output_index: b.outputIndex, content_index: 0, delta: ev.text, logprobs: [] });
          break;
        }
        case "json_delta": {
          const b = blocks.get(ev.index);
          if (!b) break;
          b.buf += ev.partialJson;
          if (!b.custom) {
            yield emit("response.function_call_arguments.delta", { item_id: b.itemId, output_index: b.outputIndex, delta: ev.partialJson });
          }
          break;
        }
        case "block_stop": {
          const b = blocks.get(ev.index);
          if (!b) break;
          if (b.kind === "reasoning") {
            output[b.outputIndex] = reasoningItem(b.itemId, ctx.deepSeekReplay?.seal(b.buf));
          } else if (b.kind === "tool") {
            const args = b.buf || "{}";
            if (b.custom) {
              let inputStr = args;
              try {
                inputStr = customInputToString(JSON.parse(args));
              } catch {
                // 非 JSON 时直接透传
              }
              yield emit("response.custom_tool_call_input.done", { item_id: b.itemId, output_index: b.outputIndex, input: inputStr });
              output[b.outputIndex] = customToolCallItem(b.itemId, b.callId, b.name, inputStr, "completed", b.namespace);
            } else {
              yield emit("response.function_call_arguments.done", { item_id: b.itemId, output_index: b.outputIndex, arguments: args });
              output[b.outputIndex] = functionCallItem(b.itemId, b.callId, b.name, args, "completed", b.namespace);
            }
          } else {
            const part = { type: "output_text", text: b.buf, annotations: [] };
            yield emit("response.output_text.done", { item_id: b.itemId, output_index: b.outputIndex, content_index: 0, text: b.buf, logprobs: [] });
            yield emit("response.content_part.done", { item_id: b.itemId, output_index: b.outputIndex, content_index: 0, part });
            output[b.outputIndex] = messageItem(b.itemId, b.buf);
          }
          yield emit("response.output_item.done", { output_index: b.outputIndex, item: output[b.outputIndex] });
          break;
        }
        case "message_delta":
          if (ev.stopReason) stopReason = ev.stopReason;
          if (ev.usage?.inputTokens !== undefined) usage.inputTokens = ev.usage.inputTokens;
          if (ev.usage?.outputTokens !== undefined) usage.outputTokens = ev.usage.outputTokens;
          break;
        case "message_stop": {
          const incomplete = stopReason === "max_tokens";
          const r = responseObject({
            id: respId,
            model: ctx.model,
            status: incomplete ? "incomplete" : "completed",
            output: output.filter((o) => Object.keys(o).length > 0),
            usage,
            stop: stopReason,
          });
          yield emit(incomplete ? "response.incomplete" : "response.completed", { response: r });
          break;
        }
      }
    }
  },

  streamError(message) {
    return [sse({ type: "error", code: "server_error", message, param: null, sequence_number: 0 }, "error")];
  },
};
