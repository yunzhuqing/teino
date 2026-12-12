import type { ApiType } from "../../db/schema";
import { anthropicCodec } from "./anthropic";
import { geminiCodec } from "./gemini";
import { openaiChatCodec } from "./openai-chat";
import { openaiResponsesCodec } from "./openai-responses";
import type { Codec } from "./shared";

/** 文本/多模态对话协议之间可以互相转换；OpenAI Images 不参与转换 */
export type TextApiType = Exclude<ApiType, "openai_images">;

export const CODECS: Record<TextApiType, Codec> = {
  openai_chat: openaiChatCodec,
  openai_responses: openaiResponsesCodec,
  anthropic_messages: anthropicCodec,
  gemini_generate_content: geminiCodec,
};

export type { Codec, EncodeContext } from "./shared";
export { extractErrorMessage, UpstreamStreamError } from "./shared";
