# Rarewing AI Gateway

AI 网关，基于 Next.js 16 (App Router) + TypeScript + Drizzle ORM + Neon Postgres，部署在 Vercel。

- **供应商**：Base URL、加密存储的 API Key、支持的 API 类型（OpenAI Chat Completions / OpenAI Responses / Anthropic Messages）、附加请求头
- **模型**：挂在供应商下，带对外模型名、上游模型名映射、**上游协议**、**优先级**和**流量权重**
- **协议转换**：请求协议与模型的上游协议不同时，经中间格式自动互转（含流式与工具调用）
- **图片生成 / 编辑**：兼容 OpenAI Images 协议（`/v1/images/generations`、`/v1/images/edits`），可转发到原生 Images 或 Gemini `generateContent` 上游；普通用户工作台（`/workspace/images`）内置可视化创作工坊
- **用户 / API Key**：Key 以 SHA-256 哈希鉴权，完整密钥加密保存以支持列表复制；历史 Key 无法还原；支持启用/停用与过期时间
- **标签**：可以打在供应商、模型、用户、API Key 上，用于路由
- **路由**：先按标签过滤，再按优先级分层，层内按权重加权随机，失败时自动故障转移
- **计费**：模型可选真实货币或积分，并可选择按 token 或按张（图片）计价；余额预检、成功请求结算、积分流水与价格快照
- **日志**：记录请求域名（含端口，不含路径和查询参数）、状态码、尝试次数、延迟、token 用量（支持流式）与图片张数。仅管理员可见客户端 IP（Cloudflare `CF-Connecting-IP`）、来源域名（从 `Origin` 或 `Referer` 提取，不保存完整 URL）和 User-Agent（最多 512 个字符）。缺失字段显示为 `—`，不用于鉴权。
- **用户工作台**（`/workspace`）：管理员在管理控制台（`/console/users`）给用户设置邮箱 + 登录密码后，普通用户可自助创建 / 停用 / 删除自己的 Key，查看可用模型与价格、按 Key 与模型统计的费用和 token、按 Key / 模型 / 日期筛选请求明细，并使用 AI 创作工坊（图片、视频、页面、表格、Agent）
- **界面**：暖矿石象牙玻璃磨砂风格与黑曜石冰晶蝶翼登录舞台

## 角色

| 角色 | 登录方式 | 可访问 |
| --- | --- | --- |
| 管理员（Console） | 访问 `ADMIN_LOGIN_PATH` 配置的不公开路径 + `ADMIN_PASSWORD` | 仅 `/console/*`（概览、供应商与模型、用户管理、API Keys、计费、标签、请求日志、接入文档；不含 AI 创作工坊） |
| 普通用户（Workspace） | `/login`，邮箱 / 密码（在「用户管理」页设置） | 仅 `/workspace/*`（工作台与用量、API Keys、模型广场、请求明细、接入文档与 AI 创作工坊），所有数据按会话中的用户 id 过滤 |

- `/login` 只有用户登录，页面上没有任何管理员入口；管理员登录页的真实路由 `/admin-login` 不能直接访问，未登录时访问其他页面也只会被送到 `/login`
- 未配置 `ADMIN_LOGIN_PATH`（或少于 12 位）时管理员登录关闭

- 用户不能给 Key 打标签或充值，这两项会影响路由范围和余额，仍由管理员操作；还有积分余额的 Key 不允许用户删除
- 用户被停用后，其控制台会话在下一次请求时立即失效
- `/v1/models` 只列出该 Key 按标签规则能路由到的模型，与控制台「模型」页一致
- 请求明细里的上游错误会隐藏供应商名和上游响应体，只保留状态码

## 路由规则

1. 候选上游 = 所有供应商下与请求 `model` **同名**、已启用、且供应商支持该模型上游协议（未设置时为请求协议）的模型
2. **调用方标签** = API Key 标签 ∪ 用户标签
   - 不为空时：上游的（供应商标签 ∪ 模型标签）必须至少命中一个
   - 为空时：不受限制
3. 请求头 `X-Gateway-Tags: a,b`：上游必须**同时具备**这些标签
4. 按 `priority` 从高到低分层；同层内按 `weight` 加权随机（权重 0 = 仅兜底）
5. 遇到 429 / 408 / 409 / 5xx / 网络错误 / 超时，按顺序切换到下一个候选，最多 `GATEWAY_MAX_ATTEMPTS` 次
6. 响应头 `x-gateway-provider`、`x-gateway-attempts` 标明命中的供应商

## 协议转换

模型的「上游协议」为空时沿用请求协议，请求原样透传；设置后，其他协议的请求会被转换：

```
客户端协议 ──parseRequest──▶ IR（中间格式，Anthropic block 模型）──buildRequest──▶ 上游协议
客户端协议 ◀─buildResponse / encodeStream── IR ◀─parseResponse / decodeStream── 上游协议
```

- 覆盖文本、图片、system、函数工具 / tool_choice / 工具结果、temperature、top_p、停止词、max_tokens，以及完整的 SSE 流式事件
- 转换为 Anthropic 且未传 `max_tokens` 时，依次使用模型的 `defaultMaxTokens`、`GATEWAY_DEFAULT_MAX_TOKENS`（默认 4096）
- 推理内容（thinking / reasoning）通常跨协议时丢弃，同协议透传不受影响。Responses 转发到 DeepSeek 官方 Chat 时，网关通过 `reasoning.encrypted_content` 加密回传推理内容。客户端应在下一次 `input` 中保留完整 `output`；当前轮工具调用缺少可用密文时，网关仅对本轮关闭思考，避免上游返回 400。
- 模型可配置是否「支持联网搜索」。请求显式启用搜索时只路由到已开启该能力的模型；跨协议会按上游协议转换：Responses `web_search_preview`、Gemini `googleSearch`、Chat Completions `web_search_options`、Anthropic `web_search_20250305`
- 无法跨协议表达的字段直接返回 400，不静默忽略：`previous_response_id`、`conversation`、`store: true`、`background`、`include`（`reasoning.encrypted_content` 除外）、`text.format`、其他内置工具、`response_format`、`logprobs`、`logit_bias`、`n > 1`、`presence/frequency_penalty`、`top_k`、音频与文件输入；Responses 上游不支持停止词
- 上游错误体会改写为客户端协议的错误格式；响应头 `x-gateway-upstream-api` 标明上游协议

## 本地开发

```bash
cp .env.example .env.local   # 填入 DATABASE_URL / ADMIN_PASSWORD / ADMIN_LOGIN_PATH / GATEWAY_SECRET
npm install
npm run db:migrate           # 或 npm run db:push
npm run dev
```

## 部署到 Cloudflare Workers

使用 `@opennextjs/cloudflare` 把 Next.js 直接部署到 Workers（不是 Pages / next-on-pages）。配置见 `wrangler.jsonc` 与 `open-next.config.ts`。

```bash
npx wrangler login

# 生产变量：用 secret 提供，不要放进 .env* 文件
npx wrangler secret put DATABASE_URL
npx wrangler secret put ADMIN_PASSWORD
npx wrangler secret put ADMIN_LOGIN_PATH
npx wrangler secret put GATEWAY_SECRET
# 可选：BILLING_ENABLED / GATEWAY_MAX_ATTEMPTS / GATEWAY_UPSTREAM_TIMEOUT_MS / GATEWAY_DEFAULT_MAX_TOKENS

# 首次部署时建立临时图片结果存储，桶名需与 wrangler.jsonc 一致
npx wrangler r2 bucket create teino-ai-gateway-image-results
npx wrangler r2 bucket lifecycle add teino-ai-gateway-image-results expire-image-results images/ --expire-days 1

# 先执行数据库迁移（需要 DATABASE_URL）
DATABASE_URL="postgresql://..." npm run db:migrate:run

# 本地预览 / 正式部署
npm run preview:cf
npm run deploy:cf
```

- `npm run deploy:cf` 会先检查项目根目录是否还有 `.env*` 文件。OpenNext 会把它们的内容编译进 Worker 包，留下 `DATABASE_URL`、`GATEWAY_SECRET` 等生产密钥会随部署产物泄漏，因此脚本会直接拒绝。部署脚本还带了 `--keep-vars`，避免部署时清空面板/secret 里配置的变量。
- 本应用全部是动态 SSR，没有 ISR/SSG 数据缓存，`open-next.config.ts` 使用默认 dummy cache 即可。以后要启用 ISR 或持久化 `revalidateTag`，再按 [Cloudflare caching](https://opennext.js.org/cloudflare/caching) 配置 R2 + D1/DO。
- `src/proxy.ts` 在 Next 16 是 Node middleware，OpenNext 对它的支持目前是实验性的；构建时会打印 warning，但登录拦截与角色分流可正常工作。
- Workers 免费版 CPU 时间为 10ms；`scrypt` 密码校验与图片大请求建议使用 Workers Paid。当前 Worker gzip 约 1.8 MB，在免费版包体积限制内。
- `wrangler.jsonc` 里的 `global_fetch_strictly_public` 会禁止访问内网/本地上游；如果供应商位于私有网络，请移除该 flag。
- 用 Workers Builds 从 Git 部署时：Build command 填 `npm run build:cf`，Deploy command 填 `npx opennextjs-cloudflare deploy -- --keep-vars`；运行时变量放在 Cloudflare 面板的 Runtime variables/secrets 中。

> ⚠️ `GATEWAY_SECRET` 同时用于会话签名和供应商密钥加密。修改后已保存的供应商密钥无法解密，需要重新填写。

> Vercel 部署脚本 `vercel-build` 仍保留，但当前项目的默认部署目标是 Cloudflare。

## 接入

| 方法 | 路径 | 协议 |
| --- | --- | --- |
| POST | `/v1/chat/completions` | OpenAI Chat Completions |
| POST | `/v1/responses` | OpenAI Responses |
| POST | `/v1/messages` | Anthropic Messages |
| POST | `/v1/images/generations` | OpenAI Images · 图片生成（JSON） |
| POST | `/v1/images/edits` | OpenAI Images · 图片编辑（multipart/form-data） |
| GET | `/v1/models` | 模型列表 |

通过 OpenRouter 官方地址（`https://openrouter.ai/api/v1`）使用原生 Images 模型时，工作台「继续编辑」和 `/v1/images/edits` 的 multipart 图片会转为 `/images/generations` 的 JSON `input_references`，仍按图片编辑计费。该路径不支持蒙版，不会静默忽略 `mask`。

通过图片接口调用 Gemini 生图模型时，在供应商勾选 **Gemini generateContent**，并将模型的上游协议设为 `gemini_generate_content`。Base URL 填到版本前缀（如 `/v1beta`），上游模型名填供应商实际接受的模型 ID，客户端 `model` 填网关的对外模型名。生成使用 `prompt`，编辑可上传 `image` 或 `image[]`，也可在 JSON 中用 `images[].image_url` 传入图片 data URL。

Nano 与 GPT Image 图片生成和编辑均支持两种等价写法：显式传 `size`（`WxH`），或传 `aspect_ratio` / `resolution`（如 `"aspect_ratio": "16:9", "resolution": "2K"`）。单传 `aspect_ratio` 时默认 `1K`，单传 `resolution` 时默认 `1:1`；与 `size` 混用时，非 `auto` 的 `aspect_ratio` 和 `resolution` 分别覆盖 `size` 推算出的对应值。

- **Gemini 上游**：优先使用 [Nano 尺寸表](src/lib/image-sizes.ts)，表外尺寸按宽高约分和像素面积估算档位，并转为 `imageConfig`。
- **原生 Nano 上游**：按对外模型名或上游模型名识别，将匹配的组合转换为 Nano `size`（`WxH`），并剥离 `aspect_ratio` / `resolution`。
- **原生 GPT Image 上游**（OpenAI / OpenRouter 等）：将 `aspect_ratio` + `resolution` 映射为符合 OpenAI 约束的 `size`（`WxH`）并剥离原字段（`auto` 同样剥离）。
  - **GPT Image 2 / 2.5 / 2.6**（Sunburst / Flare；宽高均为 16 的倍数、单边 ≤ 3840、总像素 655,360–8,294,400、比例 1:3–3:1；表外合法比例也会自动计算，超出范围或 `8K` 返回 400）：

| `aspect_ratio` | `1K` | `2K` | `4K` |
| --- | --- | --- | --- |
| `1:1` | `1024x1024` | `2048x2048` | `2880x2880` |
| `2:3` | `1024x1536` | `1664x2496` | `2304x3456` |
| `3:2` | `1536x1024` | `2496x1664` | `3456x2304` |
| `3:4` | `864x1152` | `1776x2368` | `2448x3264` |
| `4:3` | `1152x864` | `2368x1776` | `3264x2448` |
| `4:5` | `896x1120` | `1792x2240` | `2560x3200` |
| `5:4` | `1120x896` | `2240x1792` | `3200x2560` |
| `9:16` | `864x1536` | `1440x2560` | `2160x3840` |
| `16:9` | `1536x864` | `2560x1440` | `3840x2160` |
| `21:9` | `1568x672` | `3136x1344` | `3808x1632` |

  - **GPT Image 1 / 1.5 / 1-mini**：仅支持 `1K` 下的 `1:1`（`1024x1024`）、`2:3`（`1024x1536`）、`3:2`（`1536x1024`），超出范围返回 400。
- 其他模型及未指定 `aspect_ratio` / `resolution` 的自定义 `size` 按原请求透传。

同步请求可设置 `response_format: "url"`。上游已提供 HTTP(S) 链接时直接在 `data[].url` 返回。上游返回 Base64 时，网关将图片写入私有 R2 桶，通过 `data[].url` 返回临时链接。持有临时链接即可访问，上传满 24 小时后网关停止提供图片，R2 的一天生命周期规则负责删除文件。Gemini 请求省略 `response_format` 或指定 `b64_json` 时返回 `data[].b64_json`。

鉴权：`Authorization: Bearer sk-tn-...` 或 `x-api-key: sk-tn-...`。

```ts
const openai = new OpenAI({ baseURL: "https://<worker>.<subdomain>.workers.dev/v1", apiKey: "sk-tn-..." });
const anthropic = new Anthropic({ baseURL: "https://<worker>.<subdomain>.workers.dev", apiKey: "sk-tn-..." });
```

## 目录结构

```
src/
  proxy.ts                    登录拦截与按角色分流（Next 16 Proxy）
  app/(admin)/                管理界面：概览、供应商与模型、用户、Keys、标签、日志、文档
  app/console/                用户控制台：用量、Keys、模型、请求明细、文档
  lib/console.ts              用户控制台的数据读取（全部按当前用户限定）
  app/api/v1/*                网关端点（/v1/* 通过 rewrite 映射）
  lib/db/schema.ts            Drizzle 表结构
  lib/gateway/routing.ts      路由算法（纯函数，含单元测试）
  lib/gateway/handler.ts      请求转发、故障转移、流式透传、日志
  lib/gateway/images.ts       图片生成 / 编辑转发（JSON 与 multipart）、图片计费
  lib/playground.ts           内置图片页的数据读取与调用 Key 解析
  lib/gateway/upstream.ts     协议适配：URL、请求头、usage 解析、错误格式
  lib/gateway/ir.ts           协议转换中间格式（IR）
  lib/gateway/protocol/*      三种协议 ⇄ IR 的编解码器（含 SSE）
  lib/gateway/convert.ts      转换编排：请求、响应、流式、错误
  lib/gateway/sse.ts          SSE 帧解析与序列化
  lib/actions/*               Server Actions（管理端校验管理员会话，my-keys.ts 校验用户会话）
drizzle/                      SQL 迁移
```

## 测试

```bash
npm test          # 路由算法、协议适配与协议转换单元测试
npm run typecheck
```
