import { test } from "node:test";
import assert from "node:assert/strict";
import { parseGeminiModelAction } from "./gemini-action";

test("parseGeminiModelAction 解析标准 generateContent 与 streamGenerateContent 路径", () => {
  assert.deepEqual(parseGeminiModelAction(["gemini-2.5-flash:generateContent"]), {
    model: "gemini-2.5-flash",
    action: "generateContent",
  });
  assert.deepEqual(parseGeminiModelAction(["gemini-2.5-flash-image:streamGenerateContent"]), {
    model: "gemini-2.5-flash-image",
    action: "streamGenerateContent",
  });
  assert.deepEqual(parseGeminiModelAction(["gemini-3-pro%3AgenerateContent"]), {
    model: "gemini-3-pro",
    action: "generateContent",
  });
});

test("parseGeminiModelAction 拒绝非法路径或不支持的方法", () => {
  assert.equal(parseGeminiModelAction([]), null);
  assert.equal(parseGeminiModelAction(["gemini-2.5-flash"]), null);
  assert.equal(parseGeminiModelAction([":generateContent"]), null);
  assert.equal(parseGeminiModelAction(["gemini-2.5-flash:countTokens"]), null);
});
