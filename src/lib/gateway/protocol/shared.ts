import type { IrFileSource, IrImageSource, IrReasoningEffort, IrRequest, IrResponse, IrStreamEvent, Obj } from "../ir";
import { isObj, str } from "../ir";
import type { SseEvent } from "../sse";

/** 仅官方 DeepSeek Chat ⇄ Responses 路由使用，密文绑定调用方与上游。 */
export interface DeepSeekReplay {
  seal(text: string): string;
  open(token: string): string | undefined;
}

export interface EncodeContext {
  deepSeekReplay?: DeepSeekReplay;
  /** 返回给客户端的模型名（对外名） */
  model: string;
  /** 客户端原始请求体（编码器可读取 stream_options 等选项） */
  request: Obj;
}

/** 单个协议的编解码器：协议 ⇄ IR */
export interface Codec {
  /** 原始请求是否显式请求了协议原生联网搜索能力 */
  usesWebSearch(body: Obj): boolean;
  parseRequest(body: Obj): IrRequest;
  buildRequest(ir: IrRequest, model: string, replay?: DeepSeekReplay): Obj;
  parseResponse(body: unknown): IrResponse;
  buildResponse(ir: IrResponse, ctx: EncodeContext): Obj;
  decodeStream(events: AsyncIterable<SseEvent>): AsyncGenerator<IrStreamEvent>;
  encodeStream(events: AsyncIterable<IrStreamEvent>, ctx: EncodeContext): AsyncGenerator<SseEvent>;
  /** 流式过程中出错时发给客户端的协议原生错误帧 */
  streamError(message: string): SseEvent[];
}

/** 上游在 SSE 流中途返回错误事件 */
export class UpstreamStreamError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "UpstreamStreamError";
  }
}

/** 从任意协议的错误体中提取 message */
export function extractErrorMessage(body: unknown): string | undefined {
  if (!isObj(body)) return undefined;
  const err = body.error;
  if (typeof err === "string") return err;
  if (isObj(err)) return str(err.message);
  return str(body.message);
}

const DATA_URL = /^data:([^;,]+);base64,(.*)$/s;

export function imageFromUrl(url: string): IrImageSource {
  const m = DATA_URL.exec(url);
  return m ? { type: "base64", mediaType: m[1], data: m[2] } : { type: "url", url };
}

export function imageToUrl(src: IrImageSource): string {
  return src.type === "base64" ? `data:${src.mediaType};base64,${src.data}` : src.url;
}

const MIME_BY_EXT: Record<string, string> = {
  pdf: "application/pdf",
  txt: "text/plain",
  md: "text/markdown",
  csv: "text/csv",
  json: "application/json",
  html: "text/html",
  xml: "application/xml",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  gif: "image/gif",
};

export function guessMediaType(filename?: string, fallback = "application/pdf"): string {
  if (!filename) return fallback;
  const ext = filename.split(".").pop()?.toLowerCase();
  return (ext && MIME_BY_EXT[ext]) || fallback;
}

/** 解析 data URL 或裸 base64 字符串为 IrFileSource */
export function fileFromData(data: string, filename?: string): IrFileSource {
  const m = DATA_URL.exec(data);
  if (m) return { type: "base64", mediaType: m[1], data: m[2] };
  return { type: "base64", mediaType: guessMediaType(filename), data };
}

export function fileToDataUrl(src: IrFileSource): string {
  return src.type === "base64" ? `data:${src.mediaType};base64,${src.data}` : src.url;
}

const REASONING_EFFORTS = new Set<IrReasoningEffort>(["none", "minimal", "low", "medium", "high", "xhigh", "max"]);

export function parseReasoningEffort(v: unknown): IrReasoningEffort | undefined {
  if (typeof v !== "string") return undefined;
  const norm = v.trim().toLowerCase() as IrReasoningEffort;
  return REASONING_EFFORTS.has(norm) ? norm : undefined;
}

export function parseJson(data: string): unknown {
  try {
    return JSON.parse(data);
  } catch {
    return undefined;
  }
}

export function sse(data: unknown, event?: string): SseEvent {
  return { event, data: JSON.stringify(data) };
}
