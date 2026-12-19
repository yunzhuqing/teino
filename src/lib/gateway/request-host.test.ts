import { test } from "node:test";
import assert from "node:assert/strict";
import { originalRequestHost, requestLogMetadata } from "./request-host";

const request = (headers: HeadersInit) => new Request("https://edge.example:8443/v1/responses?key=secret", { headers });

test("请求域名：取代理链首项，保留端口，而非内部 Host 或浏览器 Origin", () => {
  assert.equal(originalRequestHost(request({
    "x-forwarded-host": "Gateway.Example:443, proxy.internal",
    host: "worker.internal",
    origin: "https://client.example",
  })), "gateway.example:443");
});

test("请求域名：无代理时使用 Host，支持 IPv6；无 Host 时只取 URL 的 host", () => {
  assert.equal(originalRequestHost(request({ host: "[::1]:3000" })), "[::1]:3000");
  assert.equal(originalRequestHost(request({})), "edge.example:8443");
});

test("请求域名：拒绝凭证、路径、查询串、非法端口和超长头部", () => {
  for (const value of ["a@b.example", "a.example/path", "a.example?key=secret", "a.example:99999", "x".repeat(261)]) {
    assert.equal(originalRequestHost(request({ "x-forwarded-host": value, host: "gateway.example" })), "gateway.example");
  }
  assert.equal(originalRequestHost(request({ host: "invalid/host" })), "edge.example:8443");
});

test("请求日志：区分网关和调用来源，优先使用 Cloudflare IP 和 Origin", () => {
  const metadata = requestLogMetadata(request({
    host: "gateway.example",
    "cf-connecting-ip": "203.0.113.42",
    "x-forwarded-for": "192.0.2.1, 192.0.2.2",
    "x-real-ip": "192.0.2.3",
    origin: "https://Client.Example:8443",
    referer: "https://other.example/path?key=secret",
    "user-agent": "ExampleSDK/1.0",
  }));
  assert.deepEqual(metadata, {
    originalHost: "gateway.example", clientIp: "203.0.113.42", sourceHost: "client.example", userAgent: "ExampleSDK/1.0",
  });
});

test("请求日志：支持 IPv6 和 Cloudflare Pseudo IPv4 覆盖模式", () => {
  const ipv6 = "2001:db8::42";
  assert.equal(requestLogMetadata(request({ "cf-connecting-ip": ipv6 })).clientIp, ipv6);
  assert.equal(requestLogMetadata(request({ "cf-connecting-ip": "240.1.2.3", "cf-connecting-ipv6": ipv6 })).clientIp, ipv6);
  assert.equal(requestLogMetadata(request({ "cf-connecting-ip": "203.0.113.1", "cf-connecting-ipv6": ipv6 })).clientIp, "203.0.113.1");
});

test("请求日志：无效 Origin 回退 Referer，仅保留域名，限制 User-Agent 长度", () => {
  for (const origin of ["null", "https://[", "file:///tmp/page"]) {
    const metadata = requestLogMetadata(request({
      origin, referer: "https://user:secret@ref.example:8080/private?token=secret#details", "user-agent": "a".repeat(600),
    }));
    assert.equal(metadata.sourceHost, "ref.example");
    assert.equal(metadata.userAgent?.length, 512);
    assert.doesNotMatch(JSON.stringify(metadata), /secret|private|details/);
  }
});

test("请求日志：缺失或伪造的字段为空，不用网关域名或转发链填充", () => {
  for (const ip of ["", "192.0.2.1, 192.0.2.2", "not-an-ip", "fe80::1%eth0"]) {
    const metadata = requestLogMetadata(request({
      "cf-connecting-ip": ip, "x-forwarded-for": "192.0.2.1", referer: "javascript:alert(1)",
    }));
    assert.deepEqual(metadata, { originalHost: "edge.example:8443", clientIp: null, sourceHost: null, userAgent: null });
  }
});
