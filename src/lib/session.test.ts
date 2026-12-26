import assert from "node:assert/strict";
import { test } from "node:test";
import { canAccessPath, createSessionToken, getAdminLoginPath, homeFor, verifySessionToken } from "./session";

process.env.GATEWAY_SECRET ??= "test-secret-test-secret-test-secret";

const USER_ID = "0b7c6a52-3f7e-4d4a-9d1e-2f0f6c1b9a10";

test("管理员与用户会话往返", async () => {
  const admin = await createSessionToken({ role: "admin" });
  assert.deepEqual(await verifySessionToken(admin.token), { role: "admin" });
  const user = await createSessionToken({ role: "user", userId: USER_ID });
  assert.deepEqual(await verifySessionToken(user.token), { role: "user", userId: USER_ID });
});

test("篡改 subject 或过期的会话无效", async () => {
  const { token } = await createSessionToken({ role: "user", userId: USER_ID });
  const [exp, , sig] = token.split(".");
  assert.equal(await verifySessionToken(`${exp}.admin.${sig}`), null);
  const old = await createSessionToken({ role: "admin" }, Date.now() - 8 * 24 * 3600 * 1000);
  assert.equal(await verifySessionToken(old.token), null);
  // 旧版两段式 Cookie 不再被接受
  assert.equal(await verifySessionToken(`${exp}.${sig}`), null);
});

test("角色只能访问各自的页面：管理员用 /console，普通用户用 /workspace", () => {
  const admin = { role: "admin" } as const;
  const user = { role: "user", userId: USER_ID } as const;
  assert.equal(homeFor(admin), "/console");
  assert.equal(homeFor(user), "/workspace");
  assert.equal(canAccessPath(user, "/workspace"), true);
  assert.equal(canAccessPath(user, "/workspace/images"), true);
  assert.equal(canAccessPath(user, "/workspace/keys"), true);
  assert.equal(canAccessPath(user, "/workspace/models"), true);
  assert.equal(canAccessPath(user, "/workspaceX"), false);
  assert.equal(canAccessPath(user, "/console"), false);
  assert.equal(canAccessPath(user, "/console/users"), false);
  assert.equal(canAccessPath(user, "/"), false);
  assert.equal(canAccessPath(admin, "/console"), true);
  assert.equal(canAccessPath(admin, "/console/users"), true);
  assert.equal(canAccessPath(admin, "/console/providers"), true);
  assert.equal(canAccessPath(admin, "/consoleX"), false);
  assert.equal(canAccessPath(admin, "/workspace"), false);
  assert.equal(canAccessPath(admin, "/workspace/images"), false);
  assert.equal(canAccessPath(admin, "/"), false);
});

test("管理员登录入口：未配置或过短时关闭", () => {
  assert.equal(getAdminLoginPath(undefined), null);
  assert.equal(getAdminLoginPath("admin"), null);
  assert.equal(getAdminLoginPath("/a/b-c-d-e-f-g-h"), null);
  assert.equal(getAdminLoginPath("ops-7f3k9q2xw8"), "/ops-7f3k9q2xw8");
  assert.equal(getAdminLoginPath("/ops-7f3k9q2xw8"), "/ops-7f3k9q2xw8");
});
