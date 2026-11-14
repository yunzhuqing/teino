import { defineCloudflareConfig } from "@opennextjs/cloudflare";

/**
 * 本项目全部页面都是按会话 / 数据库动态渲染的 SSR，没有 ISR、SSG 数据缓存或
 * 需要跨请求持久化的 revalidateTag，因此使用适配器默认的 dummy cache 即可。
 *
 * 以后若要启用 ISR / 持久化缓存，按 https://opennext.js.org/cloudflare/caching
 * 配置 R2（增量缓存）+ D1/Durable Objects（tag cache），并在这里接入对应 override。
 */
export default defineCloudflareConfig({});
