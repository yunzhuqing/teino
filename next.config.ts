import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // 允许客户端直接使用 https://<host>/v1 或 https://<host>/v1beta（Gemini SDK）作为 Base URL
  async rewrites() {
    return [
      { source: "/v1/:path*", destination: "/api/v1/:path*" },
      { source: "/v1beta/:path*", destination: "/api/v1beta/:path*" },
    ];
  },
  // 生成 / 编辑已合并为 /images 一个页面，旧链接永久重定向过去，避免书签失效
  async redirects() {
    return [
      { source: "/images/generate", destination: "/images", permanent: true },
      { source: "/images/edit", destination: "/images", permanent: true },
      { source: "/console/images/generate", destination: "/console/images", permanent: true },
      { source: "/console/images/edit", destination: "/console/images", permanent: true },
    ];
  },
};

export default nextConfig;
