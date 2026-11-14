// OpenNext 在构建时会把项目根目录的 .env* 文件内容编译进 Worker 包
// （见 @opennextjs/cloudflare 的 compile-env-files）。本地带 .env.local 构建会把
// DATABASE_URL / GATEWAY_SECRET 等生产密钥写进部署产物，因此构建前先拦下来。
import { readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

const SKIP = new Set([".env.example"]);

export function assertNoEnvFiles() {
  const envFiles = readdirSync(process.cwd()).filter((name) => /^\.env(\.|$)/.test(name) && !SKIP.has(name));
  if (envFiles.length === 0) return;

  console.error("[cloudflare] 检测到以下环境文件：", envFiles.join(", "));
  console.error("[cloudflare] OpenNext 会把它们的内容打进 Worker 包。为避免生产密钥进入部署产物，");
  console.error("[cloudflare] 请先把它们移出项目目录，再用以下命令配置生产环境：");
  console.error("[cloudflare]   npx wrangler secret put DATABASE_URL");
  console.error("[cloudflare]   npx wrangler secret put ADMIN_PASSWORD");
  console.error("[cloudflare]   npx wrangler secret put ADMIN_LOGIN_PATH");
  console.error("[cloudflare]   npx wrangler secret put GATEWAY_SECRET");
  process.exit(1);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) assertNoEnvFiles();
