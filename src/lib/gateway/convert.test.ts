import { test } from "node:test";
import assert from "node:assert/strict";
import { buildUpstreamRequest, convertErrorBody, convertResponse, convertStream, parseClientRequest } from "./convert";
import { UnsupportedFieldError, type Obj } from "./ir";
import { requestUsesWebSearch } from "./protocol";
import { formatSse, parseSseStream, type SseEvent } from "./sse";

const weatherTool = { type: "object", properties: { city: { type: "string" } }, required: ["city"] };

function streamOf(text: string, chunkSize = 7): ReadableStream<Uint8Array> {
  const bytes = new TextEncoder().encode(text);
  let i = 0;
  return new ReadableStream({
    pull(c) {
      if (i >= bytes.length) return c.close();
      c.enqueue(bytes.slice(i, (i += chunkSize)));
    },
  });
}

async function collect(stream: ReadableStream<Uint8Array>): Promise<SseEvent[]> {
  const out: SseEvent[] = [];
  for await (const ev of parseSseStream(stream)) out.push(ev);
  return out;
}

const json = (evs: SseEvent[]) => evs.filter((e) => e.data !== "[DONE]").map((e) => JSON.parse(e.data) as Obj);

test("SSE：跨 chunk 边界、多行 data、注释与 CRLF", async () => {
  const raw = ": ping\r\nevent: a\r\ndata: {\"x\":\r\ndata: 1}\r\n\r\ndata: [DONE]\n\n";
  const evs = await collect(streamOf(raw, 3));
  assert.deepEqual(evs, [{ event: "a", data: '{"x":\n1}' }, { event: undefined, data: "[DONE]" }]);
});

test("请求：Responses → Anthropic，工具调用参数字符串转对象，max_tokens 兜底", () => {
  const ir = parseClientRequest("openai_responses", {
    model: "claude-opus-5-5",
    instructions: "你是助手",
    input: [
      { role: "user", content: "北京天气？" },
      { type: "function_call", call_id: "call_1", name: "weather", arguments: '{"city":"北京"}' },
      { type: "function_call_output", call_id: "call_1", output: "晴 25℃" },
    ],
    tools: [{ type: "function", name: "weather", description: "查天气", parameters: weatherTool }],
    tool_choice: "required",
    store: false,
  });
  const out = buildUpstreamRequest("anthropic_messages", ir, "claude-opus-5-5-20261001", 4096);
  assert.deepEqual(out, {
    model: "claude-opus-5-5-20261001",
    max_tokens: 4096,
    system: [{ type: "text", text: "你是助手" }],
    messages: [
      { role: "user", content: [{ type: "text", text: "北京天气？" }] },
      { role: "assistant", content: [{ type: "tool_use", id: "call_1", name: "weather", input: { city: "北京" } }] },
      { role: "user", content: [{ type: "tool_result", tool_use_id: "call_1", content: [{ type: "text", text: "晴 25℃" }] }] },
    ],
    tools: [{ name: "weather", description: "查天气", input_schema: weatherTool }],
    tool_choice: { type: "any" },
  });
});

test("请求：Chat → Anthropic，system 提取、tool 消息折叠进 user、stop 归一化", () => {
  const ir = parseClientRequest("openai_chat", {
    model: "m",
    messages: [
      { role: "system", content: "S" },
      { role: "user", content: "hi" },
      { role: "assistant", content: null, tool_calls: [{ id: "c1", type: "function", function: { name: "f", arguments: "{}" } }] },
      { role: "tool", tool_call_id: "c1", content: "r1" },
      { role: "user", content: "继续" },
    ],
    stop: "END",
    max_completion_tokens: 100,
  });
  const out = buildUpstreamRequest("anthropic_messages", ir, "m", 4096);
  assert.equal(out.max_tokens, 100);
  assert.deepEqual(out.stop_sequences, ["END"]);
  // tool_result 与后续 user 文本合并为同一条 user 消息（Anthropic 要求角色交替）
  assert.deepEqual(out.messages, [
    { role: "user", content: [{ type: "text", text: "hi" }] },
    { role: "assistant", content: [{ type: "tool_use", id: "c1", name: "f", input: {} }] },
    { role: "user", content: [{ type: "tool_result", tool_use_id: "c1", content: [{ type: "text", text: "r1" }] }, { type: "text", text: "继续" }] },
  ]);
});

test("请求：Anthropic → Chat，tool_result 拆成 tool 消息并排在 user 文本之前", () => {
  const ir = parseClientRequest("anthropic_messages", {
    model: "m",
    max_tokens: 50,
    system: "S",
    messages: [
      { role: "user", content: "q" },
      { role: "assistant", content: [{ type: "thinking", thinking: "…", signature: "sig" }, { type: "tool_use", id: "t1", name: "f", input: { a: 1 } }] },
      { role: "user", content: [{ type: "tool_result", tool_use_id: "t1", content: "ok" }, { type: "text", text: "next" }] },
    ],
    stream: true,
  });
  const out = buildUpstreamRequest("openai_chat", ir, "gpt", 4096);
  assert.deepEqual(out.messages, [
    { role: "system", content: "S" },
    { role: "user", content: "q" },
    { role: "assistant", content: null, tool_calls: [{ id: "t1", type: "function", function: { name: "f", arguments: '{"a":1}' } }] },
    { role: "tool", tool_call_id: "t1", content: "ok" },
    { role: "user", content: "next" },
  ]);
  assert.equal(out.max_tokens, 50);
  assert.deepEqual(out.stream_options, { include_usage: true });
});

test("请求：Anthropic 中间插入的 system / developer 轮次折叠进 system", () => {
  const ir = parseClientRequest("anthropic_messages", {
    model: "m",
    max_tokens: 50,
    system: "S",
    messages: [
      { role: "user", content: "q" },
      { role: "system", content: [{ type: "text", text: "H" }] },
      { role: "assistant", content: "a" },
      { role: "developer", content: "D" },
    ],
  });
  const out = buildUpstreamRequest("openai_chat", ir, "gpt", 4096);
  assert.deepEqual(out.messages, [
    { role: "system", content: "SHD" },
    { role: "user", content: "q" },
    { role: "assistant", content: "a" },
  ]);
});

test("请求：Anthropic 未知 role 报错并带上实际值", () => {
  assert.throws(
    () => parseClientRequest("anthropic_messages", { messages: [{ role: "user", content: "q" }, { role: "tool", content: "x" }] }),
    /messages\[1\]\.role 不合法：tool/,
  );
});

test("请求：不支持的字段明确报错", () => {
  assert.throws(() => parseClientRequest("openai_responses", { input: "x", previous_response_id: "resp_1" }), UnsupportedFieldError);
  assert.throws(() => parseClientRequest("openai_responses", { input: "x", store: true }), /store/);
  assert.throws(() => parseClientRequest("openai_responses", { input: "x", tools: [{ type: "file_search" }] }), /file_search/);
  assert.throws(() => parseClientRequest("openai_chat", { messages: [], logit_bias: { "1": 1 } }), /logit_bias/);
  assert.throws(() => parseClientRequest("anthropic_messages", { messages: [], top_k: 5 }), /top_k/);
  // 惰性元数据与无害 include 不报错
  parseClientRequest("openai_responses", { input: "x", store: false, user: "u", metadata: {}, include: ["reasoning.encrypted_content"] });
});

test("响应：Anthropic → Chat，工具调用与 finish_reason，推理内容被丢弃", () => {
  const out = convertResponse(
    "anthropic_messages",
    "openai_chat",
    {
      id: "msg_1",
      content: [
        { type: "thinking", thinking: "想一想", signature: "s" },
        { type: "text", text: "我来查" },
        { type: "tool_use", id: "t1", name: "weather", input: { city: "北京" } },
      ],
      stop_reason: "tool_use",
      usage: { input_tokens: 10, output_tokens: 5 },
    },
    { model: "claude-opus-5-5", request: {} },
  );
  const choice = (out.choices as Obj[])[0];
  assert.equal(choice.finish_reason, "tool_calls");
  assert.deepEqual(choice.message, {
    role: "assistant",
    content: "我来查",
    tool_calls: [{ id: "t1", type: "function", function: { name: "weather", arguments: '{"city":"北京"}' } }],
  });
  assert.deepEqual(out.usage, { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 });
  assert.equal(out.model, "claude-opus-5-5");
});

test("响应：Anthropic → Responses，max_tokens 映射为 incomplete", () => {
  const out = convertResponse(
    "anthropic_messages",
    "openai_responses",
    { content: [{ type: "text", text: "截断" }], stop_reason: "max_tokens", usage: { input_tokens: 1, output_tokens: 2 } },
    { model: "m", request: {} },
  );
  assert.equal(out.status, "incomplete");
  assert.deepEqual(out.incomplete_details, { reason: "max_output_tokens" });
  const [msg] = out.output as Obj[];
  assert.deepEqual((msg.content as Obj[])[0], { type: "output_text", text: "截断", annotations: [] });
});

test("响应：Responses → Anthropic，function_call 的 arguments 字符串解析为对象", () => {
  const out = convertResponse(
    "openai_responses",
    "anthropic_messages",
    { status: "completed", output: [{ type: "function_call", call_id: "c9", name: "f", arguments: '{"k":"v"}' }], usage: { input_tokens: 3, output_tokens: 4 } },
    { model: "m", request: {} },
  );
  assert.equal(out.stop_reason, "tool_use");
  assert.deepEqual(out.content, [{ type: "tool_use", id: "c9", name: "f", input: { k: "v" } }]);
});

const anthropicStream = [
  { event: "message_start", data: { type: "message_start", message: { id: "msg_x", usage: { input_tokens: 12, output_tokens: 1 } } } },
  { event: "content_block_start", data: { type: "content_block_start", index: 0, content_block: { type: "thinking", thinking: "" } } },
  { event: "content_block_delta", data: { type: "content_block_delta", index: 0, delta: { type: "thinking_delta", thinking: "嗯" } } },
  { event: "content_block_stop", data: { type: "content_block_stop", index: 0 } },
  { event: "content_block_start", data: { type: "content_block_start", index: 1, content_block: { type: "text", text: "" } } },
  { event: "content_block_delta", data: { type: "content_block_delta", index: 1, delta: { type: "text_delta", text: "查" } } },
  { event: "content_block_stop", data: { type: "content_block_stop", index: 1 } },
  { event: "content_block_start", data: { type: "content_block_start", index: 2, content_block: { type: "tool_use", id: "t1", name: "weather", input: {} } } },
  { event: "content_block_delta", data: { type: "content_block_delta", index: 2, delta: { type: "input_json_delta", partial_json: '{"city":' } } },
  { event: "content_block_delta", data: { type: "content_block_delta", index: 2, delta: { type: "input_json_delta", partial_json: '"北京"}' } } },
  { event: "content_block_stop", data: { type: "content_block_stop", index: 2 } },
  { event: "message_delta", data: { type: "message_delta", delta: { stop_reason: "tool_use" }, usage: { output_tokens: 20 } } },
  { event: "message_stop", data: { type: "message_stop" } },
]
  .map((e) => formatSse({ event: e.event, data: JSON.stringify(e.data) }))
  .join("");

test("流式：Anthropic → Chat，工具参数增量、finish_reason、usage 与 [DONE]", async () => {
  const { stream, done } = convertStream("anthropic_messages", "openai_chat", streamOf(anthropicStream, 13), {
    model: "claude-opus-5-5",
    request: { stream_options: { include_usage: true } },
  });
  const evs = await collect(stream);
  assert.equal(evs.at(-1)?.data, "[DONE]");
  const chunks = json(evs);
  const deltas = chunks.flatMap((c) => (c.choices as Obj[]).map((ch) => ch.delta as Obj));
  assert.equal(deltas.map((d) => d.content ?? "").join(""), "查");
  const args = deltas.flatMap((d) => ((d.tool_calls as Obj[]) ?? []).map((t) => (t.function as Obj).arguments)).join("");
  assert.deepEqual(JSON.parse(args), { city: "北京" });
  const finish = chunks.flatMap((c) => (c.choices as Obj[]).map((ch) => ch.finish_reason)).filter(Boolean);
  assert.deepEqual(finish, ["tool_calls"]);
  assert.deepEqual(chunks.at(-1)?.usage, { prompt_tokens: 12, completion_tokens: 20, total_tokens: 32 });
  assert.deepEqual((await done).usage, { inputTokens: 12, outputTokens: 20 });
});

test("流式：Anthropic → Responses，事件序列、sequence_number 递增、最终 output", async () => {
  const { stream } = convertStream("anthropic_messages", "openai_responses", streamOf(anthropicStream), { model: "m", request: {} });
  const evs = await collect(stream);
  const data = json(evs);
  assert.deepEqual(
    evs.map((e) => e.event),
    [
      "response.created",
      "response.in_progress",
      "response.output_item.added",
      "response.content_part.added",
      "response.output_text.delta",
      "response.output_text.done",
      "response.content_part.done",
      "response.output_item.done",
      "response.output_item.added",
      "response.function_call_arguments.delta",
      "response.function_call_arguments.delta",
      "response.function_call_arguments.done",
      "response.output_item.done",
      "response.completed",
    ],
  );
  assert.deepEqual(data.map((d) => d.sequence_number), data.map((_, i) => i));
  const final = data.at(-1)!.response as Obj;
  const [msg, fc] = final.output as Obj[];
  assert.equal(msg.type, "message");
  assert.deepEqual({ type: fc.type, call_id: fc.call_id, arguments: fc.arguments }, { type: "function_call", call_id: "t1", arguments: '{"city":"北京"}' });
});

test("流式：Chat → Anthropic，index 连续、tool_use 起止完整", async () => {
  const chunks = [
    { id: "c", choices: [{ index: 0, delta: { role: "assistant", content: "" } }] },
    { id: "c", choices: [{ index: 0, delta: { content: "好" } }] },
    { id: "c", choices: [{ index: 0, delta: { tool_calls: [{ index: 0, id: "call_a", function: { name: "f", arguments: '{"x"' } }] } }] },
    { id: "c", choices: [{ index: 0, delta: { tool_calls: [{ index: 0, function: { arguments: ":1}" } }] } }] },
    { id: "c", choices: [{ index: 0, delta: {}, finish_reason: "tool_calls" }] },
    { id: "c", choices: [], usage: { prompt_tokens: 7, completion_tokens: 3 } },
  ];
  const raw = chunks.map((c) => formatSse({ data: JSON.stringify(c) })).join("") + "data: [DONE]\n\n";
  const { stream, done } = convertStream("openai_chat", "anthropic_messages", streamOf(raw), { model: "m", request: {} });
  const data = json(await collect(stream));
  assert.deepEqual(
    data.map((d) => `${d.type}${d.index === undefined ? "" : `#${d.index}`}`),
    [
      "message_start",
      "content_block_start#0",
      "content_block_delta#0",
      "content_block_stop#0",
      "content_block_start#1",
      "content_block_delta#1",
      "content_block_delta#1",
      "content_block_stop#1",
      "message_delta",
      "message_stop",
    ],
  );
  assert.deepEqual(data[4].content_block, { type: "tool_use", id: "call_a", name: "f", input: {} });
  assert.deepEqual(data[8].delta, { stop_reason: "tool_use", stop_sequence: null });
  assert.deepEqual((await done).usage, { inputTokens: 7, outputTokens: 3 });
});

test("流式：上游中途报错时输出客户端协议的错误帧", async () => {
  const raw =
    formatSse({ event: "message_start", data: JSON.stringify({ type: "message_start", message: { id: "msg_1", usage: {} } }) }) +
    formatSse({ event: "error", data: JSON.stringify({ type: "error", error: { type: "overloaded_error", message: "Overloaded" } }) });
  const { stream, done } = convertStream("anthropic_messages", "openai_chat", streamOf(raw), { model: "m", request: {} });
  const evs = await collect(stream);
  assert.deepEqual(json(evs).at(-1), { error: { message: "Overloaded", type: "server_error", code: 502 } });
  assert.equal((await done).error, "Overloaded");
});

test("错误：上游错误体改写为客户端协议信封", () => {
  const body = convertErrorBody("openai_chat", 400, JSON.stringify({ type: "error", error: { type: "invalid_request_error", message: "bad" } }));
  assert.deepEqual(JSON.parse(body), { error: { message: "bad", type: "invalid_request_error", code: 400 } });
});

test("请求：Chat → Gemini，system、工具声明与 tool_choice 转换", () => {
  const ir = parseClientRequest("openai_chat", {
    model: "gemini-2.5-flash",
    messages: [
      { role: "system", content: "你是助手" },
      { role: "user", content: "查北京天气" },
      { role: "assistant", content: null, tool_calls: [{ id: "c1", type: "function", function: { name: "weather", arguments: '{"city":"北京"}' } }] },
      { role: "tool", tool_call_id: "c1", content: '{"temp":25}' },
    ],
    tools: [{ type: "function", function: { name: "weather", description: "查天气", parameters: weatherTool } }],
    tool_choice: "required",
    max_tokens: 512,
  });
  const out = buildUpstreamRequest("gemini_generate_content", ir, "gemini-2.5-flash", 4096);
  assert.deepEqual(out.systemInstruction, { parts: [{ text: "你是助手" }] });
  assert.deepEqual(out.tools, [{ functionDeclarations: [{ name: "weather", description: "查天气", parameters: weatherTool }] }]);
  assert.deepEqual(out.toolConfig, { functionCallingConfig: { mode: "ANY" } });
  assert.deepEqual(out.generationConfig, { maxOutputTokens: 512 });
  assert.deepEqual(out.contents, [
    { role: "user", parts: [{ text: "查北京天气" }] },
    { role: "model", parts: [{ functionCall: { id: "c1", name: "weather", args: { city: "北京" } } }] },
    { role: "user", parts: [{ functionResponse: { id: "c1", name: "weather", response: { temp: 25 } } }] },
  ]);
});

test("请求：Gemini 原生专有能力（codeExecution / imageConfig / IMAGE 模态）跨协议时报错以保留同协议透传", () => {
  assert.throws(
    () => parseClientRequest("gemini_generate_content", { contents: [], tools: [{ codeExecution: {} }] }),
    /codeExecution/,
  );
  assert.throws(
    () => parseClientRequest("gemini_generate_content", { contents: [], generationConfig: { responseModalities: ["TEXT", "IMAGE"] } }),
    /responseModalities/,
  );
  assert.throws(
    () => parseClientRequest("gemini_generate_content", { contents: [], generationConfig: { imageConfig: { aspectRatio: "16:9" } } }),
    /imageConfig/,
  );
});

test("响应与流式：Gemini → Chat，思考内容丢弃、工具调用与 usage 还原", async () => {
  const out = convertResponse(
    "gemini_generate_content",
    "openai_chat",
    {
      candidates: [
        {
          content: {
            role: "model",
            parts: [
              { text: "先想想", thought: true },
              { text: "查一下" },
              { functionCall: { id: "fc1", name: "weather", args: { city: "上海" } } },
            ],
          },
          finishReason: "STOP",
        },
      ],
      usageMetadata: { promptTokenCount: 100, cachedContentTokenCount: 40, candidatesTokenCount: 15, thoughtsTokenCount: 5 },
    },
    { model: "gemini-2.5-flash", request: {} },
  );
  const choice = (out.choices as Obj[])[0];
  assert.equal(choice.finish_reason, "tool_calls");
  assert.deepEqual(choice.message, {
    role: "assistant",
    content: "查一下",
    tool_calls: [{ id: "fc1", type: "function", function: { name: "weather", arguments: '{"city":"上海"}' } }],
  });
  assert.deepEqual(out.usage, { prompt_tokens: 100, completion_tokens: 20, total_tokens: 120, prompt_tokens_details: { cached_tokens: 40 } });

  const rawStream =
    formatSse({ data: JSON.stringify({ candidates: [{ content: { role: "model", parts: [{ text: "你" }] } }] }) }) +
    formatSse({
      data: JSON.stringify({
        candidates: [{ content: { role: "model", parts: [{ text: "好" }] }, finishReason: "STOP" }],
        usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 4 },
      }),
    });
  const { stream, done } = convertStream("gemini_generate_content", "openai_chat", streamOf(rawStream), {
    model: "gemini-2.5-flash",
    request: { stream_options: { include_usage: true } },
  });
  const evs = await collect(stream);
  const chunks = json(evs);
  const text = chunks.flatMap((c) => (c.choices as Obj[]).map((ch) => (ch.delta as Obj).content ?? "")).join("");
  assert.equal(text, "你好");
  assert.deepEqual((await done).usage, { inputTokens: 10, outputTokens: 4 });
});

test("跨协议：Responses namespace 工具扁平化发往 Gemini，响应时还原 namespace 与 name", () => {
  const clientReq = {
    model: "gemini-4-neon",
    input: [
      { role: "user", content: "查北京天气" },
      { type: "function_call", call_id: "c1", namespace: "geo", name: "weather", arguments: '{"city":"北京"}' },
      { type: "function_call_output", call_id: "c1", output: "晴" },
    ],
    tools: [
      {
        type: "namespace",
        name: "geo",
        description: "地理工具",
        tools: [{ type: "function", name: "weather", description: "查天气", parameters: weatherTool }],
      },
    ],
    tool_choice: { type: "function", namespace: "geo", name: "weather" },
    store: false,
  };
  const ir = parseClientRequest("openai_responses", clientReq);
  const upstreamReq = buildUpstreamRequest("gemini_generate_content", ir, "gemini-4-neon", 4096);
  assert.deepEqual(upstreamReq.tools, [
    { functionDeclarations: [{ name: "geo__weather", description: "查天气", parameters: weatherTool }] },
  ]);
  assert.deepEqual(upstreamReq.toolConfig, { functionCallingConfig: { mode: "ANY", allowedFunctionNames: ["geo__weather"] } });

  const resp = convertResponse(
    "gemini_generate_content",
    "openai_responses",
    {
      candidates: [
        {
          content: { role: "model", parts: [{ functionCall: { id: "c2", name: "geo__weather", args: { city: "上海" } } }] },
          finishReason: "STOP",
        },
      ],
      usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 5 },
    },
    { model: "gemini-4-neon", request: clientReq },
  );
  const [fc] = resp.output as Obj[];
  assert.equal(fc.type, "function_call");
  assert.equal(fc.namespace, "geo");
  assert.equal(fc.name, "weather");
  assert.equal(fc.arguments, '{"city":"上海"}');
});

test("跨协议：Responses 结构化输出、reasoning.effort、web_search 与 input_file 发往 Gemini / Chat / Anthropic", () => {
  const schema = { type: "object", properties: { answer: { type: "string" } }, required: ["answer"], additionalProperties: false };
  const ir = parseClientRequest("openai_responses", {
    model: "gemini-4-neon",
    input: [
      {
        role: "user",
        content: [
          { type: "input_text", text: "总结这份 PDF" },
          { type: "input_file", filename: "doc.pdf", file_data: "data:application/pdf;base64,JVBERi0=" },
        ],
      },
    ],
    text: { format: { type: "json_schema", name: "summary", schema, strict: true } },
    reasoning: { effort: "high" },
    tools: [{ type: "web_search" }],
    store: false,
  });

  // 1) 发往 Gemini 4（thinkingLevel + responseJsonSchema + googleSearch + inlineData PDF）
  const gem4 = buildUpstreamRequest("gemini_generate_content", ir, "gemini-4-neon", 4096);
  assert.deepEqual(gem4.tools, [{ googleSearch: {} }]);
  assert.deepEqual(gem4.generationConfig, {
    responseMimeType: "application/json",
    responseJsonSchema: schema,
    thinkingConfig: { thinkingLevel: "HIGH" },
  });
  assert.deepEqual(gem4.contents, [
    {
      role: "user",
      parts: [{ text: "总结这份 PDF" }, { inlineData: { mimeType: "application/pdf", data: "JVBERi0=" } }],
    },
  ]);

  // 2) 发往 Gemini 2.5（自动使用 thinkingBudget）
  const gem25 = buildUpstreamRequest("gemini_generate_content", ir, "gemini-2.5-pro", 4096);
  assert.deepEqual((gem25.generationConfig as Obj).thinkingConfig, { thinkingBudget: 24576 });

  // 3) 带 web_search 时按各上游协议转换为原生搜索参数
  const chatSearch = buildUpstreamRequest("openai_chat", ir, "gpt-5-search-api", 4096);
  assert.deepEqual(chatSearch.web_search_options, {});
  const anthSearch = buildUpstreamRequest("anthropic_messages", ir, "claude-opus-5-5", 4096);
  assert.deepEqual(anthSearch.tools, [{ type: "web_search_20250305", name: "web_search" }]);

  // 4) 不带 web_search 时，Chat 与 Anthropic 都能正确映射结构化输出、reasoning 与 PDF
  const noSearch = { ...ir, webSearch: undefined };
  const chat = buildUpstreamRequest("openai_chat", noSearch, "gpt-5", 4096);
  assert.equal(chat.reasoning_effort, "high");
  assert.deepEqual(chat.response_format, { type: "json_schema", json_schema: { name: "summary", schema, strict: true } });

  const anth = buildUpstreamRequest("anthropic_messages", noSearch, "claude-opus-5-5", 4096);
  assert.deepEqual(anth.output_config, { format: { type: "json_schema", schema } });
  assert.deepEqual(anth.thinking, { type: "enabled", budget_tokens: 4095 });
  assert.deepEqual(((anth.messages as Obj[])[0].content as Obj[])[1], {
    type: "document",
    source: { type: "base64", media_type: "application/pdf", data: "JVBERi0=" },
    title: "doc.pdf",
  });
});

test("跨协议：Chat / Anthropic 的联网搜索请求可转换为其他上游协议", () => {
  const chatIr = parseClientRequest("openai_chat", {
    model: "m",
    messages: [{ role: "user", content: "今天新闻" }],
    web_search_options: { search_context_size: "medium" },
  });
  assert.equal(chatIr.webSearch, true);
  assert.deepEqual(buildUpstreamRequest("openai_responses", chatIr, "gpt-5", 4096).tools, [{ type: "web_search_preview" }]);

  const anthropicIr = parseClientRequest("anthropic_messages", {
    model: "m",
    max_tokens: 100,
    messages: [{ role: "user", content: "今天新闻" }],
    tools: [{ type: "web_search_20250305", name: "web_search" }],
  });
  assert.equal(anthropicIr.webSearch, true);
  assert.deepEqual((anthropicIr.tools as unknown[]).length, 0);
  assert.deepEqual(buildUpstreamRequest("gemini_generate_content", anthropicIr, "gemini-2.5-pro", 4096).tools, [
    { googleSearch: {} },
  ]);
});

test("模型能力：识别四种请求协议中的联网搜索", () => {
  assert.equal(requestUsesWebSearch("openai_chat", { web_search_options: {} }), true);
  assert.equal(requestUsesWebSearch("openai_responses", { tools: [{ type: "web_search_preview" }] }), true);
  assert.equal(
    requestUsesWebSearch("anthropic_messages", { tools: [{ type: "web_search_20250305", name: "web_search" }] }),
    true,
  );
  assert.equal(requestUsesWebSearch("gemini_generate_content", { tools: [{ googleSearch: {} }] }), true);
  assert.equal(requestUsesWebSearch("openai_chat", { messages: [] }), false);
});

test("跨协议：Anthropic 联网搜索响应中的服务端搜索块不会阻断转换", async () => {
  const response = convertResponse(
    "anthropic_messages",
    "openai_chat",
    {
      id: "msg_search",
      type: "message",
      role: "assistant",
      model: "claude",
      content: [
        { type: "server_tool_use", id: "srv_1", name: "web_search", input: { query: "新闻" } },
        { type: "web_search_tool_result", tool_use_id: "srv_1", content: [] },
        { type: "text", text: "这是搜索结果" },
      ],
      stop_reason: "end_turn",
      usage: { input_tokens: 10, output_tokens: 5 },
    },
    { model: "claude", request: {} },
  );
  assert.equal(((response.choices as Obj[])[0].message as Obj).content, "这是搜索结果");

  const sseEvent = (event: string, data: Obj) => formatSse({ event, data: JSON.stringify(data) });
  const raw =
    sseEvent("message_start", { type: "message_start", message: { id: "msg_search", usage: {} } }) +
    sseEvent("content_block_start", {
      type: "content_block_start",
      index: 0,
      content_block: { type: "server_tool_use", id: "srv_1", name: "web_search", input: {} },
    }) +
    sseEvent("content_block_stop", { type: "content_block_stop", index: 0 }) +
    sseEvent("content_block_start", {
      type: "content_block_start",
      index: 1,
      content_block: { type: "web_search_tool_result", tool_use_id: "srv_1", content: [] },
    }) +
    sseEvent("content_block_stop", { type: "content_block_stop", index: 1 }) +
    sseEvent("content_block_start", {
      type: "content_block_start",
      index: 2,
      content_block: { type: "text", text: "" },
    }) +
    sseEvent("content_block_delta", {
      type: "content_block_delta",
      index: 2,
      delta: { type: "text_delta", text: "这是搜索结果" },
    }) +
    sseEvent("content_block_stop", { type: "content_block_stop", index: 2 }) +
    sseEvent("message_delta", { type: "message_delta", delta: { stop_reason: "end_turn" }, usage: { output_tokens: 5 } }) +
    sseEvent("message_stop", { type: "message_stop" });
  const { stream, done } = convertStream("anthropic_messages", "openai_chat", streamOf(raw), {
    model: "claude",
    request: {},
  });
  const chunks = json(await collect(stream));
  const text = chunks.flatMap((c) => (c.choices as Obj[]).map((ch) => (ch.delta as Obj).content ?? "")).join("");
  assert.equal(text, "这是搜索结果");
  assert.equal((await done).usage.outputTokens, 5);
});

test("跨协议：Responses allowed_tools 白名单、parallel_tool_calls 与 custom 工具往返", () => {
  const clientReq = {
    model: "gemini-4-neon",
    input: [
      { role: "user", content: "执行脚本" },
      { type: "custom_tool_call", call_id: "ct1", name: "run_sql", input: "SELECT 1" },
      { type: "custom_tool_call_output", call_id: "ct1", output: "1" },
    ],
    tools: [
      { type: "custom", name: "run_sql", description: "执行 SQL" },
      { type: "function", name: "unused", parameters: weatherTool },
    ],
    tool_choice: { type: "allowed_tools", mode: "required", tools: [{ type: "custom", name: "run_sql" }] },
    parallel_tool_calls: false,
    store: false,
  };
  const ir = parseClientRequest("openai_responses", clientReq);
  assert.equal(ir.tools.length, 1);
  assert.equal(ir.tools[0].name, "run_sql");
  assert.deepEqual(ir.toolChoice, { type: "required" });
  assert.equal(ir.parallelToolCalls, false);

  const anth = buildUpstreamRequest("anthropic_messages", ir, "claude-opus-5-5", 4096);
  assert.deepEqual(anth.tool_choice, { type: "any", disable_parallel_tool_use: true });

  const resp = convertResponse(
    "gemini_generate_content",
    "openai_responses",
    {
      candidates: [
        {
          content: { role: "model", parts: [{ functionCall: { id: "ct2", name: "run_sql", args: { input: "SELECT 2" } } }] },
          finishReason: "STOP",
        },
      ],
      usageMetadata: { promptTokenCount: 5, candidatesTokenCount: 3 },
    },
    { model: "gemini-4-neon", request: clientReq },
  );
  const [item] = resp.output as Obj[];
  assert.equal(item.type, "custom_tool_call");
  assert.equal(item.name, "run_sql");
  assert.equal(item.input, "SELECT 2");
});

// 用不透明标记模拟绑定当前路由的密文，不依赖服务端密钥。
const deepSeekReplay = {
  seal(text: string) {
    assert.equal(text, "part 1 / part 2");
    return "opaque-token";
  },
  open: (token: string) => token === "opaque-token" ? "part 1 / part 2" : undefined,
};
const deepSeekCtx = { model: "deepseek-flash", request: { include: ["reasoning.encrypted_content"] }, deepSeekReplay };
const deepSeekCall = { id: "c1", type: "function", function: { name: "weather", arguments: "{}" } };
const deepSeekResult = { type: "function_call_output", call_id: "c1", output: "sunny" };

function replayRequest(items: Obj[], effort = "high") {
  const ir = parseClientRequest("openai_responses", {
    input: [{ role: "user", content: "weather?" }, ...items], reasoning: { effort },
  });
  return buildUpstreamRequest("openai_chat", ir, deepSeekCtx.model, 4096, deepSeekReplay);
}

test("DeepSeek：流式 Responses 加密回传完整推理，下一次工具调用还原 reasoning_content", async () => {
  const deltas = [{ reasoning_content: "part 1" }, { reasoning_content: " / part 2" }, { tool_calls: [{ index: 0, ...deepSeekCall }] }];
  const raw = deltas.map((delta) => `data: ${JSON.stringify({ choices: [{ delta }] })}\n\n`).join("") + "data: [DONE]\n\n";
  const { stream, done } = convertStream("openai_chat", "openai_responses", streamOf(raw), deepSeekCtx);
  const events = json(await collect(stream));
  assert.equal((await done).error, undefined);
  assert.doesNotMatch(JSON.stringify(events), /part 1|part 2/);
  const output = events.filter((e) => e.type === "response.output_item.done").map((e) => e.item as Obj);
  assert.deepEqual(output.map((item) => item.type), ["reasoning", "function_call"]);
  assert.equal(output[0].encrypted_content, "opaque-token");
  assert.deepEqual((events.at(-1)!.response as Obj).output, output);
  const request = replayRequest([...output, deepSeekResult]);
  assert.deepEqual((request.messages as Obj[])[1], {
    role: "assistant", content: null, reasoning_content: "part 1 / part 2", tool_calls: [deepSeekCall],
  });
  assert.equal(request.thinking, undefined);
  assert.equal(request.reasoning_effort, "high");
});

test("DeepSeek：非流式消息和并行工具共享同一推理项，其他路由仍丢弃推理", () => {
  const message = { reasoning_content: "part 1 / part 2", content: "checking", tool_calls: [deepSeekCall, { ...deepSeekCall, id: "c2" }] };
  const body = { choices: [{ message, finish_reason: "tool_calls" }] };
  const output = convertResponse("openai_chat", "openai_responses", body, deepSeekCtx).output as Obj[];
  assert.doesNotMatch(JSON.stringify(output), /part 1|part 2/);
  const request = replayRequest([...output, deepSeekResult, { ...deepSeekResult, call_id: "c2" }]);
  assert.deepEqual((request.messages as Obj[])[1], { role: "assistant", ...message });
  const other = convertResponse("openai_chat", "openai_responses", body, { model: "m", request: {} });
  assert.doesNotMatch(JSON.stringify(other), /reasoning"|encrypted_content|part 1/);
  const ir = parseClientRequest("openai_responses", { input: output });
  assert.doesNotMatch(JSON.stringify(buildUpstreamRequest("openai_chat", ir, "m", 4096)), /opaque-token|reasoning_content/);
});

test("DeepSeek：缺失或不可解密的工具推理仅在当前轮降级，显式 none 关闭思考", () => {
  const call = { type: "function_call", call_id: "c1", name: "weather", arguments: "{}" };
  for (const history of [[call, deepSeekResult], [{ type: "reasoning", encrypted_content: "foreign" }, call, deepSeekResult]]) {
    const request = replayRequest(history);
    assert.deepEqual(request.thinking, { type: "disabled" });
    assert.equal(request.reasoning_effort, undefined);
    assert.doesNotMatch(JSON.stringify(request), /foreign|reasoning_content/);
    assert.equal(replayRequest([...history, { role: "assistant", content: "sunny" }, { role: "user", content: "again" }]).thinking, undefined);
  }
  assert.deepEqual(replayRequest([], "none").thinking, { type: "disabled" });
});
