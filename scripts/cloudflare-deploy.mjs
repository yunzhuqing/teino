// Cloudflare Workers 部署脚本：构建 + 部署。
// 生产变量通过 wrangler secret / Cloudflare 面板提供，不能用 .env* 文件（会被打进 Worker 包）。
import { spawnSync } from "node:child_process";
import { assertNoEnvFiles } from "./cloudflare-preflight.mjs";

assertNoEnvFiles();

const npx = process.platform === "win32" ? "npx.cmd" : "npx";

function run(args) {
  const result = spawnSync(npx, args, { stdio: "inherit", env: process.env });
  if (result.status !== 0) process.exit(result.status ?? 1);
}

run(["opennextjs-cloudflare", "build"]);
// --keep-vars：避免部署时清空 Cloudflare 面板 / wrangler secret 配置的变量
run(["opennextjs-cloudflare", "deploy", "--", "--keep-vars"]);
