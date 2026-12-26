import { headers } from "next/headers";
import { PageHeader } from "@/components/ui";
import {
  GPT_IMAGE_1_PRESETS,
  GPT_IMAGE_ASPECT_RATIOS,
  GPT_IMAGE_RESOLUTIONS,
  imagePreset,
} from "@/lib/image-sizes";

function Code({ children }: { children: string }) {
  return <pre className="overflow-x-auto rounded-xl border border-zinc-900/10 bg-white/70 p-4 font-mono text-xs leading-relaxed text-zinc-700">{children}</pre>;
}

export default async function DocsPage() {
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000";
  const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
  const origin = `${proto}://${host}`;
  const base = `${origin}/v1`;
  const geminiBase = `${origin}/v1beta`;

  const endpoints = [
    ["POST", "/v1/chat/completions", "OpenAI Chat Completions"],
    ["POST", "/v1/responses", "OpenAI Responses API"],
    ["POST", "/v1/messages", "Anthropic Messages API"],
    ["POST", "/v1beta/models/{model}:generateContent", "Gemini generateContent（亦兼容 /v1/models/...）"],
    ["POST", "/v1beta/models/{model}:streamGenerateContent", "Gemini 流式 generateContent（支持 ?alt=sse）"],
    ["POST", "/v1/images/generations", "OpenAI Images · 图片生成（JSON）"],
    ["POST", "/v1/images/edits", "OpenAI Images · 图片编辑（multipart）"],
    ["GET", "/v1/models", "可用模型列表"],
  ];

  return (
    <>
      <PageHeader title="接入文档" description="网关完全兼容官方协议，只需替换 Base URL 与 API Key" />
      <div className="space-y-5">
        <section className="glass p-5">
          <h2 className="mb-3 text-sm font-semibold">端点</h2>
          <div className="space-y-2">
            {endpoints.map(([m, p, d]) => (
              <div key={p} className="flex items-center gap-3 text-sm">
                <span className="w-12 rounded-md bg-violet-500/12 py-0.5 text-center font-mono text-[11px] font-semibold text-violet-700">{m}</span>
                <code className="font-mono text-zinc-800">{p}</code>
                <span className="text-xs text-zinc-500">{d}</span>
              </div>
            ))}
          </div>
          <p className="mt-4 text-xs text-zinc-500">
            Base URL：<code className="font-mono text-zinc-700">{base}</code>
          </p>
        </section>

        <section className="glass space-y-3 p-5">
          <h2 className="text-sm font-semibold">OpenAI SDK</h2>
          <Code>{`import OpenAI from "openai";

const client = new OpenAI({ baseURL: "${base}", apiKey: "sk-tn-..." });
const res = await client.chat.completions.create({
  model: "gpt-4o",
  messages: [{ role: "user", content: "Hello" }],
});`}</Code>
        </section>

        <section className="glass space-y-3 p-5">
          <h2 className="text-sm font-semibold">Anthropic SDK</h2>
          <Code>{`import Anthropic from "@anthropic-ai/sdk";

const client = new Anthropic({ baseURL: "${base.replace(/\/v1$/, "")}", apiKey: "sk-tn-..." });
const msg = await client.messages.create({
  model: "claude-sonnet-4-5",
  max_tokens: 1024,
  messages: [{ role: "user", content: "Hello" }],
});`}</Code>
        </section>

        <section className="glass space-y-3 p-5">
          <h2 className="text-sm font-semibold">Gemini generateContent · 图片生成、工具与 Web Search</h2>
          <p className="text-sm text-zinc-700">
            完全兼容 Google Gemini 原生 <code className="font-mono text-violet-700">generateContent</code> 与 <code className="font-mono text-violet-700">streamGenerateContent</code> 接口，支持 <code className="font-mono text-violet-700">x-goog-api-key</code>、<code className="font-mono text-violet-700">Authorization: Bearer</code> 或 <code className="font-mono text-violet-700">?key=</code> 鉴权。同协议上游下请求体与响应体原样透传，完整支持图片生成参数（<code className="font-mono text-violet-700">responseModalities</code>、<code className="font-mono text-violet-700">imageConfig</code>）、函数工具（<code className="font-mono text-violet-700">functionDeclarations</code>）以及联网搜索（<code className="font-mono text-violet-700">googleSearch</code>）。
          </p>
          <Code>{`# 1. Google GenAI SDK（@google/genai）
import { GoogleGenAI } from "@google/genai";

const ai = new GoogleGenAI({
  apiKey: "sk-tn-...",
  httpOptions: { baseUrl: "${origin}" },
});
const res = await ai.models.generateContent({
  model: "gemini-2.5-flash",
  contents: "今天有哪些重要的 AI 新闻？",
  config: {
    tools: [{ googleSearch: {} }],
  },
});

# 2. cURL · 图片生成参数指定（宽高比、分辨率 + 联网搜索）
curl "${geminiBase}/models/gemini-2.5-flash-image:generateContent" \
  -H "x-goog-api-key: sk-tn-..." \
  -H "Content-Type: application/json" \
  -d '{
    "contents": [{"role": "user", "parts": [{"text": "画一只在月球上喝咖啡的橘猫，赛博朋克风格"}]}],
    "tools": [{"googleSearch": {}}],
    "generationConfig": {
      "responseModalities": ["TEXT", "IMAGE"],
      "imageConfig": { "aspectRatio": "16:9", "imageSize": "2K" }
    }
  }'

# 3. cURL · 工具调用（Function Calling）
curl "${geminiBase}/models/gemini-2.5-flash:generateContent" \
  -H "x-goog-api-key: sk-tn-..." \
  -H "Content-Type: application/json" \
  -d '{
    "contents": [{"role": "user", "parts": [{"text": "查一下北京天气"}]}],
    "tools": [{
      "functionDeclarations": [{
        "name": "get_weather",
        "description": "获取城市天气",
        "parameters": {"type": "object", "properties": {"city": {"type": "string"}}, "required": ["city"]}
      }]
    }],
    "toolConfig": {"functionCallingConfig": {"mode": "AUTO"}}
  }'`}</Code>
        </section>

        <section className="glass space-y-3 p-5">
          <h2 className="text-sm font-semibold">cURL · 指定路由标签</h2>
          <Code>{`curl ${base}/chat/completions \\
  -H "Authorization: Bearer sk-tn-..." \\
  -H "X-Gateway-Tags: cn,fast" \\
  -H "Content-Type: application/json" \\
  -d '{"model":"gpt-4o","stream":true,"messages":[{"role":"user","content":"Hi"}]}'`}</Code>
        </section>

        <section className="glass space-y-3 p-5">
          <h2 className="text-sm font-semibold">图片生成与编辑</h2>
          <p className="text-sm text-zinc-700">
            图片接口接受 OpenAI Images 请求。原生 Images 上游可设置 <code className="font-mono text-violet-700">openai_images</code> 或沿用请求协议。Gemini 生图模型需将上游协议设为 <code className="font-mono text-violet-700">gemini_generate_content</code>，且供应商需启用该协议。
          </p>
          <Code>{`# 生成（JSON，可传 size 或 aspect_ratio + resolution）
curl ${base}/images/generations \\
  -H "Authorization: Bearer sk-tn-..." \\
  -H "Content-Type: application/json" \\
  -d '{"model":"gpt-image-2.6-sunburst","prompt":"一只宇航员橘猫，水彩风格","n":1,"aspect_ratio":"16:9","resolution":"2K"}'

# 编辑（multipart/form-data，多图可重复传 image[]）
curl ${base}/images/edits \\
  -H "Authorization: Bearer sk-tn-..." \\
  -F "model=gpt-image-2.6-sunburst" \\
  -F "prompt=把背景换成日落海边" \\
  -F "aspect_ratio=16:9" \\
  -F "resolution=2K" \\
  -F "image[]=@./input1.png" \\
  -F "image[]=@./input2.png"`}</Code>
          <ul className="list-disc space-y-1.5 pl-5 text-sm text-zinc-700">
            <li>同步请求可设置 <code className="font-mono">response_format: "url"</code>。网关保留上游已有的 HTTP(S) 链接，并为 Base64 图片生成 <code className="font-mono">data[].url</code> 临时链接。持有临时链接即可访问，链接有效期为 24 小时。</li>
            <li>Gemini 上游的生成和编辑均调用 <code className="font-mono">generateContent</code>。省略返回格式或指定 <code className="font-mono">b64_json</code> 时，结果见 <code className="font-mono">data[].b64_json</code>。可上传 <code className="font-mono">image</code> 或 <code className="font-mono">image[]</code>，也可用 JSON 的 <code className="font-mono">images[].image_url</code> 传入图片 data URL。</li>
            <li>Nano 与 GPT Image 生成和编辑均支持传 <code className="font-mono">aspect_ratio</code> 与 <code className="font-mono">resolution</code>（如 <code className="font-mono">aspect_ratio: "16:9", resolution: "2K"</code>），也支持等价的 <code className="font-mono">size</code>（<code className="font-mono">WxH</code>）。单传 <code className="font-mono">aspect_ratio</code> 时默认 <code className="font-mono">1K</code>，单传 <code className="font-mono">resolution</code> 时默认 <code className="font-mono">1:1</code>；与 <code className="font-mono">size</code> 同时传入时，非 <code className="font-mono">auto</code> 的宽高比、分辨率分别优先于尺寸推算值。</li>
            <li>网关会按上游模型自动映射像素尺寸：Gemini 转为 <code className="font-mono">imageConfig</code>，原生 Nano 与 GPT Image 映射为对应模型可接受的 <code className="font-mono">size</code>（<code className="font-mono">WxH</code>）并移除 <code className="font-mono">aspect_ratio</code> / <code className="font-mono">resolution</code>（含 <code className="font-mono">auto</code>）。图片工作台可查看各分辨率对应的实际像素尺寸。</li>
            <li>这里按 OpenAI 官方接口保持两个端点。内置图片页用的是合并后的单一入口，按请求形态自动选择生成或编辑，仅供页面使用，不对外开放。</li>
            <li>路由、标签、优先级、权重、故障转移与文本接口一致；响应头同样带 <code className="font-mono text-violet-700">x-gateway-provider</code> 与 <code className="font-mono text-violet-700">x-gateway-attempts</code>。</li>
            <li>编辑接口受平台请求体大小限制，建议直接上传图片；超大文件请先压缩或改用供应商的直传方案。</li>
          </ul>
          <div className="space-y-2.5 pt-1">
            <h3 className="text-xs font-semibold text-zinc-800">GPT Image 尺寸映射（aspect_ratio + resolution → size）</h3>
            <p className="text-xs leading-relaxed text-zinc-600">
              GPT Image 2 / 2.5 / 2.6（Sunburst / Flare）要求宽高均为 16 的倍数、单边不超过 3840、总像素在 655,360–8,294,400 之间且宽高比在 1:3–3:1 之间。下表为预设映射；表外合法比例（如 <code className="font-mono">2:1</code>）也会按相同约束动态计算；超出范围（如 <code className="font-mono">8K</code>、<code className="font-mono">1:4</code>、<code className="font-mono">1:8</code>）返回 400。
            </p>
            <div className="overflow-x-auto rounded-xl border border-zinc-900/10 bg-white/70">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-zinc-900/10 bg-zinc-900/[0.03] text-zinc-600">
                    <th className="px-3 py-2 font-medium">aspect_ratio</th>
                    {GPT_IMAGE_RESOLUTIONS.map((tier) => (
                      <th key={tier} className="px-3 py-2 font-medium">{tier}</th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-900/[0.06] font-mono text-zinc-700">
                  {GPT_IMAGE_ASPECT_RATIOS.map((ratio) => (
                    <tr key={ratio}>
                      <td className="px-3 py-1.5 font-semibold text-violet-700">{ratio}</td>
                      {GPT_IMAGE_RESOLUTIONS.map((tier) => (
                        <td key={tier} className="px-3 py-1.5">{imagePreset("gpt_image", ratio, tier)?.size ?? "—"}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="text-xs leading-relaxed text-zinc-600">
              GPT Image 1 / 1.5 / 1-mini 仅支持 <code className="font-mono">1K</code> 下的三组固定尺寸：
              {GPT_IMAGE_1_PRESETS.map((p, i) => (
                <span key={p.aspectRatio}>
                  {i > 0 && "、"}
                  <code className="font-mono text-violet-700">{p.aspectRatio}</code> → <code className="font-mono">{p.size}</code>
                </span>
              ))}
              ，传入其他比例或分辨率返回 400。
            </p>
          </div>
        </section>

        <section className="glass p-5">
          <h2 className="mb-3 text-sm font-semibold">路由规则</h2>
          <ol className="list-decimal space-y-2 pl-5 text-sm text-zinc-700">
            <li>
              按请求中的 <code className="font-mono text-violet-700">model</code> 匹配所有供应商下同名且启用的模型。模型设置了<b>上游协议</b>时，供应商需支持该协议；未设置时沿用请求协议。
            </li>
            <li>
              <b>标签过滤</b>：调用方标签 = API Key 标签 ∪ 用户标签。若调用方有标签，上游（供应商标签 ∪ 模型标签）需至少命中其中一个；调用方无标签则可访问全部上游。
            </li>
            <li>
              请求头 <code className="font-mono text-violet-700">X-Gateway-Tags</code>（逗号分隔）进一步要求上游<b>同时具备</b>这些标签。
            </li>
            <li>按 <b>优先级</b> 从高到低分层；同层内按 <b>权重</b> 加权随机选择，实现流量配比。</li>
            <li>上游返回 429 / 5xx / 网络错误时自动故障转移到下一个候选（同层其余 → 低优先级层），最多尝试 GATEWAY_MAX_ATTEMPTS 次。</li>
            <li>响应头 <code className="font-mono text-violet-700">x-gateway-provider</code>、<code className="font-mono text-violet-700">x-gateway-attempts</code> 标明实际命中的供应商与尝试次数。</li>
          </ol>
        </section>

        <section className="glass space-y-3 p-5">
          <h2 className="text-sm font-semibold">协议转换</h2>
          <p className="text-sm text-zinc-700">
            模型设置了<b>上游协议</b>且与请求协议不同时，网关会将请求转换为中间格式，再转换为上游协议；响应（含 SSE 流式与工具调用）按相反方向转换回来。例如用 Responses API 调用上游协议为 Anthropic Messages 的
            <code className="mx-1 font-mono text-violet-700">claude-opus-5-5</code>。同协议请求仍为原样透传。
          </p>
          <Code>{`const client = new OpenAI({ baseURL: "${base}", apiKey: "sk-tn-..." });
const res = await client.responses.create({
  model: "claude-opus-5-5",          // 上游协议 = Anthropic Messages
  input: "北京天气怎么样？",
  tools: [{ type: "function", name: "weather", parameters: { type: "object", properties: { city: { type: "string" } } } }],
  store: false,
});`}</Code>
          <ul className="list-disc space-y-1.5 pl-5 text-sm text-zinc-700">
            <li>支持：文本、图片、system / instructions、函数工具及 tool_choice、工具结果、temperature / top_p、停止词、max_tokens、流式。</li>
            <li>
              转换为 Anthropic 时若未传 max_tokens，使用模型的「默认 max_tokens」，否则用 <code className="font-mono text-violet-700">GATEWAY_DEFAULT_MAX_TOKENS</code>（默认 4096）。
            </li>
            <li>推理内容（thinking / reasoning）跨协议时丢弃；同协议透传不受影响。</li>
            <li>
              模型可开启「支持联网搜索」。请求显式启用搜索时只路由到已开启该能力的模型；跨协议会转换为对应上游的联网搜索参数，未开启时返回 400。
            </li>
            <li>
              以下字段跨协议时<b>直接返回 400</b>：previous_response_id、conversation、store: true、background、include（除 reasoning.encrypted_content）、text.format 结构化输出、其他内置工具（file_search、MCP 等）、response_format、logprobs、logit_bias、n &gt; 1、presence / frequency_penalty、top_k、音频与文件输入。Responses 上游不支持停止词。
            </li>
            <li>
              响应头 <code className="font-mono text-violet-700">x-gateway-upstream-api</code> 标明转换后的上游协议，请求日志「接口」列显示转换方向。
            </li>
            <li>图片生成和编辑通过上文的图片接口路由，可直接转发给 Images 上游或转换为 Gemini <code className="font-mono">generateContent</code>。</li>
          </ul>
        </section>

        <section className="glass p-5">
          <h2 className="mb-3 text-sm font-semibold">计费与配额</h2>
          <ul className="list-disc space-y-1.5 pl-5 text-sm text-zinc-700">
            <li>
              计费由 <code className="font-mono text-violet-700">BILLING_ENABLED</code> 控制，默认关闭；关闭时只记录 token 用量。
            </li>
            <li>
              每个模型在「供应商与模型」里配置<b>计费方式</b>（真实货币，需选币种 / 积分）和<b>计价单位</b>（按 token / 按张），再配置价格档：
              按 token 时是上下文区间 × 时段的四个维度单价（每 100 万 token）；按张时是每个时段的「输出」单价（每张图片），图片张数取上游返回的 data 数量。
            </li>
            <li>
              实际费用 = 各维度 token 数 × 对应单价之和 × 请求优先级倍率。倍率取自请求体的 <code className="font-mono text-violet-700">service_tier</code> /{' '}
              <code className="font-mono text-violet-700">priority</code> 字段或 <code className="font-mono text-violet-700">x-gateway-priority</code> 头，未声明的档位按 1 倍。
            </li>
            <li>
              钱包挂在 API Key 上。转发前按估算用量预检，余额不足直接返回 <b>402</b>（不转发到上游）；响应返回后按上游实际回报的用量扣减，并写入积分流水。
            </li>
            <li>
              按 token 计费的模型会先按「计费」页的汇率折成主货币，再按主货币的积分汇率扣除。费用以原币记录在请求日志中，统计展示时统一折算成主货币。
            </li>
          </ul>
        </section>
      </div>
    </>
  );
}
