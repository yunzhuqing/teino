import { isIP } from "node:net";

/** 只作日志展示，不用于鉴权或路由。代理链首项为客户端请求的域名。 */
export function originalRequestHost(req: Request): string | null {
  const forwarded = req.headers.get("x-forwarded-host")?.split(",", 1)[0];
  for (const value of [forwarded, req.headers.get("host")]) {
    const host = value?.trim();
    // 不允许把路径、凭证或查询参数作为 Host 写入日志；支持 IPv6 和显式端口。
    if (!host || host.length > 260 || !/^(?:[a-z0-9._-]+|\[[a-f0-9:.]+\])(?::\d{1,5})?$/i.test(host)) continue;
    if (URL.canParse(`https://${host}`)) return host.toLowerCase();
  }
  return new URL(req.url).host || null;
}

/** 仅采用 Cloudflare 报告的地址，避免把客户端自填的转发链误记为真实 IP。 */
function cloudflareClientIp(headers: Headers): string | null {
  const ip = headers.get("cf-connecting-ip")?.trim();
  if (!ip || ip.includes("%")) return null;
  const version = isIP(ip);
  if (!version) return null;
  // Cloudflare Pseudo IPv4 覆盖模式下，240.0.0.0/4 是映射地址，原 IPv6 在独立头中。
  if (version === 4 && Number.parseInt(ip, 10) >= 240) {
    const ipv6 = headers.get("cf-connecting-ipv6")?.trim();
    if (ipv6 && !ipv6.includes("%") && isIP(ipv6) === 6) return ipv6;
  }
  return ip;
}

function sourceHost(headers: Headers): string | null {
  for (const name of ["origin", "referer"]) {
    const value = headers.get(name);
    if (!value || !/^https?:\/\//i.test(value)) continue;
    try {
      const { hostname } = new URL(value);
      if (hostname && hostname.length <= 253) return hostname;
    } catch {
      // 非法 Origin 不影响请求，继续尝试 Referer。
    }
  }
  return null;
}

export function requestLogMetadata(req: Request) {
  return {
    originalHost: originalRequestHost(req),
    clientIp: cloudflareClientIp(req.headers),
    sourceHost: sourceHost(req.headers),
    userAgent: req.headers.get("user-agent")?.trim().slice(0, 512) || null,
  };
}
