import { CLI_CLIENT_NAME, CLI_CLIENT_VERSION } from "../client-info.js";
import { maskAuthHeader } from "../mask.js";
import type { RequestPlan } from "../runtime/types.js";
import type { AgentFetch, AgentOperation } from "./manifest.js";
import { isAgentEnvelope, localEnvelope, type AgentEnvelope, type AgentNextAction } from "./envelope.js";
import { checkGalleryImage } from "./gallery-image.js";
import { surveyLogicMatrixHint } from "wjx-api-sdk";

/** Production host is pending (design §9 item 2); keep it in one place. */
export const DEFAULT_AGENT_BASE_URL = "https://agent-api.wjx.cn";
export const AGENT_BASE_URL_ENV = "WJX_AGENT_BASE_URL";
export const AGENT_TIMEOUT_ENV = "WJX_AGENT_TIMEOUT_MS";
/** Slightly above the server execution limit (60 s) so a slow write is not cut short. */
export const DEFAULT_AGENT_TIMEOUT_MS = 65_000;
export const MAX_AGENT_RETRIES = 2;
/** Longer server back-off hints are returned to the caller instead of blocking the CLI. */
export const MAX_RETRY_WAIT_SECONDS = 60;
const DEFAULT_RETRY_WAIT_SECONDS = 1;

/** Invalid local input; rendered as a REQUEST_INVALID envelope without sending anything. */
export class AgentInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AgentInputError";
  }
}

export function getAgentBaseUrl(env: NodeJS.ProcessEnv = process.env): string {
  const configured = env[AGENT_BASE_URL_ENV]?.trim();
  const value = (configured || DEFAULT_AGENT_BASE_URL).replace(/\/+$/, "");
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    throw new AgentInputError(`${AGENT_BASE_URL_ENV} 不是有效的 URL`);
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    throw new AgentInputError(`${AGENT_BASE_URL_ENV} 必须使用 http 或 https`);
  }
  if (parsed.search || parsed.hash) throw new AgentInputError(`${AGENT_BASE_URL_ENV} 不能包含查询串或片段`);
  return value;
}

export function getAgentTimeoutMs(env: NodeJS.ProcessEnv = process.env): number {
  const raw = env[AGENT_TIMEOUT_ENV]?.trim();
  if (!raw) return DEFAULT_AGENT_TIMEOUT_MS;
  const value = Number(raw);
  if (!Number.isSafeInteger(value) || value <= 0 || value > 600_000) {
    throw new AgentInputError(`${AGENT_TIMEOUT_ENV} 必须是 1-600000 之间的整数（毫秒）`);
  }
  return value;
}

/** Same rule as the server: 8-64 letters, digits or `-`. */
export function isValidIdempotencyKey(value: string): boolean {
  return /^[A-Za-z0-9-]{8,64}$/.test(value);
}

/** Operations whose manifest idempotency mode accepts an `Idempotency-Key`. */
export function acceptsIdempotencyKey(operation: AgentOperation): boolean {
  return typeof operation.idempotency === "string" && operation.idempotency.startsWith("key");
}

export function isValidClientRequestId(value: string): boolean {
  return /^[\x21-\x7E]{1,64}$/.test(value);
}

export interface AgentRequest {
  method: string;
  url: string;
  headers: Record<string, string>;
  body?: string;
}

export interface AgentRequestOptions {
  baseUrl: string;
  token?: string;
  idempotencyKey?: string;
  clientRequestId?: string;
}

function scalar(value: unknown, name: string): string {
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  throw new AgentInputError(`参数 ${name} 必须是字符串、数字或布尔值`);
}

/**
 * Place arguments by the manifest `params` (path / query / body). Pure: no
 * network, no credential lookup. Arguments that the manifest does not list are
 * passed through (body for write methods, query for GET) so the API, not the
 * adapter, decides whether they are valid.
 */
export function buildAgentRequest(
  operation: AgentOperation,
  args: Record<string, unknown>,
  options: AgentRequestOptions,
): AgentRequest {
  if (!args || typeof args !== "object" || Array.isArray(args)) throw new AgentInputError("参数必须是 JSON 对象");
  const pathParams = new Set(operation.params.path);
  const queryParams = new Set(operation.params.query);
  const hasBody = operation.method !== "GET" && operation.method !== "DELETE";
  let path = operation.path;
  for (const name of operation.params.path) {
    const value = args[name];
    const text = value === undefined || value === null ? "" : scalar(value, name).trim();
    if (!text) throw new AgentInputError(`缺少必填参数 ${name}`);
    path = path.replace(`{${name}}`, encodeURIComponent(text));
  }
  const query = new URLSearchParams();
  const body: Record<string, unknown> = {};
  for (const [name, value] of Object.entries(args)) {
    if (pathParams.has(name) || value === undefined) continue;
    if (queryParams.has(name) || !hasBody) {
      if (value === null) continue;
      query.append(name, typeof value === "object" ? JSON.stringify(value) : scalar(value, name));
    } else {
      body[name] = value;
    }
  }
  const search = query.toString();
  const headers: Record<string, string> = {
    Accept: "application/json",
    "X-WJX-Client": CLI_CLIENT_NAME,
    "X-WJX-Client-Version": CLI_CLIENT_VERSION,
  };
  if (options.token) headers.Authorization = `Bearer ${options.token}`;
  if (hasBody) headers["Content-Type"] = "application/json; charset=utf-8";
  if (options.idempotencyKey) headers["Idempotency-Key"] = options.idempotencyKey;
  if (options.clientRequestId) headers["X-Client-Request-Id"] = options.clientRequestId;
  return {
    method: operation.method,
    url: `${options.baseUrl}${path}${search ? `?${search}` : ""}`,
    headers,
    ...(hasBody ? { body: JSON.stringify(body) } : {}),
  };
}

/** Dry-run projection: the bearer token is masked before it can reach any output. */
export function toDryRunPlan(operation: AgentOperation, request: AgentRequest): RequestPlan {
  const headers = { ...request.headers };
  headers.Authorization = headers.Authorization ? maskAuthHeader(headers.Authorization) : "Bearer ****";
  return {
    service: "agent",
    action: operation.name,
    method: request.method as RequestPlan["method"],
    url: request.url,
    headers,
    body: request.body ?? "",
  };
}

interface TransportFailure {
  kind: "network" | "response";
  /** The request may have reached the API (timeout, reset, server-side error page). */
  maybeReached: boolean;
  retryable: boolean;
  detail: string;
  httpStatus?: number;
}

const NOT_SENT_CODES = new Set([
  "ECONNREFUSED", "ENOTFOUND", "EAI_AGAIN", "EHOSTUNREACH", "ENETUNREACH", "UND_ERR_CONNECT_TIMEOUT",
]);

function networkFailure(error: unknown): TransportFailure {
  const err = error as { name?: unknown; code?: unknown; cause?: { code?: unknown; message?: unknown } } | undefined;
  const code = typeof err?.cause?.code === "string" ? err.cause.code : typeof err?.code === "string" ? err.code : "";
  const timedOut = err?.name === "TimeoutError" || err?.name === "AbortError";
  return {
    kind: "network",
    maybeReached: !NOT_SENT_CODES.has(code),
    retryable: true,
    detail: timedOut ? "请求超时" : code || (error instanceof Error ? error.message : String(error)),
  };
}

function responseFailure(status: number): TransportFailure {
  const serverSide = status >= 500 || status === 408;
  const successfulWithoutEnvelope = status >= 200 && status < 300;
  return {
    kind: "response",
    maybeReached: serverSide || successfulWithoutEnvelope,
    retryable: serverSide || status === 429,
    detail: `HTTP ${status}`,
    httpStatus: status,
  };
}

export interface AgentExecuteOptions extends AgentRequestOptions {
  fetchImpl?: AgentFetch;
  timeoutMs?: number;
  /** Retries after the first attempt. The CLI uses 2; the local MCP server uses 0. */
  maxRetries?: number;
  sleep?: (ms: number) => Promise<void>;
}

export interface AgentExecuteResult {
  envelope: AgentEnvelope;
  /** True when the envelope was synthesized locally because no valid response was received. */
  local: boolean;
  attempts: number;
}

const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * Writes guarded only by a per-survey claim (publish, pause, delete, settings update) have no
 * content de-duplication: OPERATION_IN_PROGRESS means another write on the same survey is running,
 * and the API asks the caller to re-read the survey before deciding to call again, so it is not replayed.
 */
function retriesInProgress(operation: AgentOperation): boolean {
  return operation.idempotency !== "survey_claim";
}

/** Settings blocks a survey_settings_update request touches (to read them back after an unknown outcome). */
function requestedSettingsSections(operation: AgentOperation, args: Record<string, unknown>): string {
  return operation.params.body
    .filter((name) => name !== "if_match" && name !== "dry_run" && name !== "confirm_token" && args[name] !== undefined)
    .join(",");
}

/** A write request that may change data: dry_run (--validate-only) is checked by the API without writing. */
function writesData(operation: AgentOperation, args: Record<string, unknown>): boolean {
  return operation.method !== "GET" && args.dry_run !== true && !(operation.name === "image_generate" && args.action === "get");
}

/** Only retry a write after a transport failure when an idempotency key makes the replay safe. */
function retriesTransport(operation: AgentOperation, request: AgentRequest, args: Record<string, unknown>): boolean {
  return !writesData(operation, args) || Boolean(request.headers["Idempotency-Key"]);
}

function transportEnvelope(
  operation: AgentOperation,
  request: AgentRequest,
  args: Record<string, unknown>,
  failure: TransportFailure,
  maybeReachedEarlier: boolean,
): AgentEnvelope {
  const isWrite = operation.method !== "GET" && !(operation.name === "image_generate" && args.action === "get");
  const unknown = writesData(operation, args) && (failure.maybeReached || maybeReachedEarlier);
  const code = failure.kind === "network" ? "NETWORK_ERROR" : "INVALID_RESPONSE";
  const reason = failure.kind === "network"
    ? `请求问卷星智能体 API 失败（${failure.detail}）`
    : `问卷星智能体 API 返回了无法识别的响应（${failure.detail}）`;
  const key = request.headers["Idempotency-Key"];
  const surveyId = typeof args.survey_id === "string" || typeof args.survey_id === "number"
    ? String(args.survey_id).trim()
    : "";
  let nextActions: AgentNextAction[];
  let message: string;
  if (unknown) {
    message = `${reason}，请求可能已到达服务端，无法确定是否已写入。`;
    if (key) {
      nextActions = [{
        type: "retry",
        hint: `用同一个幂等键重新执行（--idempotency-key ${key}）可以安全取回首次结果；不要换新的幂等键。`,
      }];
    } else if (operation.name === "image_generate") {
      nextActions = [{ type: "user_action", hint: "不要重新创建；若有 task_id，请用 wjx agent image generate --task-id 查询结果。" }];
    } else if (operation.name === "survey_responses_import") {
      nextActions = surveyId
        ? [{ type: "call", operation: "survey_get", args: { survey_id: surveyId }, hint: "先核对答卷数，不要再次导入同一文件。" }]
        : [{ type: "call", operation: "survey_list", hint: "先查询是否已新建问卷，不要重复导入。" }];
    } else if (operation.name.startsWith("survey_source_") && surveyId) {
      nextActions = [{
        type: "call", operation: "survey_source_list", args: { survey_id: surveyId },
        hint: "先用 survey_source_list 核对来源及权限，不要直接重复提交。列表仅显示是否已设置密码，无法取回已生成的密码。",
      }];
    } else if (operation.name === "survey_settings_update" && surveyId) {
      // survey_get does not show settings blocks: read back the requested ones, like the API's own unknown outcome.
      nextActions = [{
        type: "call",
        operation: "survey_settings_get",
        args: { survey_id: surveyId, sections: requestedSettingsSections(operation, args) },
        hint: "先调用 survey_settings_get 读回这些块，确认哪些字段已经生效；确认前不要重复调用本操作。",
      }];
    } else if ((operation.name === "survey_content_edit" || operation.name === "survey_content_restore") && surveyId) {
      // survey_get carries neither the content version nor the questions: read the content back and compare versions.
      // A translation edit compares the version of the same language (if_match was read with that language).
      const language = typeof args.language === "string" && args.language ? args.language : undefined;
      nextActions = [{
        type: "call",
        operation: "survey_content_get",
        args: { survey_id: surveyId, format: "full", ...(language ? { language } : {}) },
        hint: `先调用 survey_content_get（format=full${language ? "，language 同本次" : ""}）读回题目：data.editing.version 与本次的 if_match 相同说明没有写入，` +
          "不同说明已经写入或别人改过（核对题目内容）；确认前不要重复调用本操作。",
      }];
    } else if ((operation.name === "ai_homepage_update" || operation.name === "ai_homepage_publish") && surveyId) {
      // survey_get does not carry the homepage page or its version: read the homepage back and compare if_match / status.
      nextActions = [{
        type: "call",
        operation: "ai_homepage_get",
        args: { survey_id: surveyId, include_html: false },
        hint: "先调用 ai_homepage_get（include_html=false）读回主页：data.if_match 与本次请求的不同、或状态已变成发布中，说明已经写入；" +
          "确认前不要重复调用本操作。",
      }];
    } else if (operation.name === "company_settings_update") {
      // Company settings carry their own version: read them back and compare it with if_match.
      nextActions = [{
        type: "call",
        operation: "company_settings_get",
        args: {},
        hint: "先调用 company_settings_get 读回企业设置：version 与本次的 if_match 不同、或字段已是本次的值，说明已经写入；确认前不要重复调用本操作。",
      }];
    } else if (operation.name === "survey_analysis_prepare" && surveyId) {
      nextActions = [{
        type: "call",
        operation: "survey_analysis_get",
        args: { survey_id: surveyId },
        hint: "先调用 survey_analysis_get 查看这份问卷当前的分析数据状态（preparing 说明任务已在跑）；不要重复准备。",
      }];
    } else if (!acceptsIdempotencyKey(operation) && surveyId) {
      nextActions = [{
        type: "call",
        operation: "survey_get",
        args: { survey_id: surveyId },
        hint: "先调用 survey_get 读取问卷状态确认结果；确认前不要重复调用本操作。",
      }];
    } else {
      nextActions = [{ type: "ask_user", hint: "请用户到问卷星的问卷列表确认是否已经写入；确认没有写入后再重新提交。" }];
    }
  } else if (failure.retryable) {
    message = `${reason}，${isWrite ? "没有写入任何数据" : "本次请求未执行"}。`;
    nextActions = [{ type: "retry", hint: `检查网络或 ${AGENT_BASE_URL_ENV} 后稍后重试。` }];
  } else {
    message = `${reason}，${isWrite ? "没有写入任何数据" : "本次请求未执行"}。`;
    nextActions = [{ type: "stop", hint: `确认 ${AGENT_BASE_URL_ENV} 指向问卷星智能体 API。` }];
  }
  return localEnvelope({
    code,
    message,
    writeState: isWrite ? (unknown ? "unknown" : "not_written") : undefined,
    retryable: !unknown && failure.retryable,
    data: failure.httpStatus ? { http_status: failure.httpStatus } : undefined,
    nextActions,
  });
}

/**
 * Send one Agent API operation and return its envelope.
 *
 * Retries (at most `maxRetries`) happen only for `retryable: true` envelopes,
 * never for WRITE_OUTCOME_UNKNOWN nor for OPERATION_IN_PROGRESS of per-survey
 * claimed writes (see retriesInProgress), and for transport failures only when the
 * replay is safe (reads, or writes carrying an Idempotency-Key). The same
 * request, including the idempotency key, is replayed every time.
 */
export async function executeAgentOperation(
  operation: AgentOperation,
  args: Record<string, unknown>,
  options: AgentExecuteOptions,
): Promise<AgentExecuteResult> {
  const result = await sendAgentOperation(operation, args, options);
  const reply = result.envelope;
  // Some older deployments support capabilities but reject the optional guide.
  // Retry only that specific read, retaining qtypes and the original diagnostic ID.
  if (operation.name === "capabilities_get" && operation.method === "GET" && args.guide === "research_spec"
    && !reply.ok && reply.code === "REQUEST_INVALID" && Array.isArray(reply.errors) && reply.errors.length > 0
    && reply.errors.every(issue => {
      const detail = issue as { code?: string; path?: string } | null;
      return detail?.code === "UNKNOWN_FIELD" && ["/guide", "/query/guide", "guide"].includes(detail.path ?? "");
    })) {
    const { guide, ...baseArgs } = args;
    const fallback = await sendAgentOperation(operation, baseArgs, { ...options, maxRetries: 0 });
    fallback.attempts += result.attempts;
    fallback.envelope = { ...fallback.envelope, warnings: [...(fallback.envelope.warnings ?? []), {
      code: "GUIDE_UNSUPPORTED", request_id: reply.request_id,
      message: `该站点不支持 --guide，未取得 ${guide} 指南。已改查基础能力，建卷说明请查看 wjx agent survey create --help。`,
    }] };
    return fallback;
  }
  if (operation.name === "survey_logic_set" && !reply.ok && typeof args.logic === "string"
    && (reply.code === "DSL_LOGIC_REFERENCE" || reply.message?.includes("找不到题目")
      || (Array.isArray(reply.errors) && reply.errors.some(issue => (issue as { code?: string } | null)?.code === "DSL_LOGIC_REFERENCE")))) {
    const hint = surveyLogicMatrixHint(args.logic);
    if (hint) result.envelope = { ...reply, message: [reply.message, hint].filter(Boolean).join(" ") };
  }
  // Do not let an image URL check enter the write retry loop.
  if (["asset_upload", "asset_upload_complete", "asset_get", "asset_import_url", "gallery_image_list"].includes(operation.name)) {
    result.envelope = await checkGalleryImage(operation.name, result.envelope, options.fetchImpl ?? fetch, options.timeoutMs ?? DEFAULT_AGENT_TIMEOUT_MS);
  }
  return result;
}

async function sendAgentOperation(
  operation: AgentOperation,
  args: Record<string, unknown>,
  options: AgentExecuteOptions,
): Promise<AgentExecuteResult> {
  const request = buildAgentRequest(operation, args, options);
  const fetchImpl = options.fetchImpl ?? (fetch as AgentFetch);
  const sleep = options.sleep ?? defaultSleep;
  const maxRetries = options.maxRetries ?? 0;
  const timeoutMs = options.timeoutMs ?? DEFAULT_AGENT_TIMEOUT_MS;
  let maybeReachedEarlier = false;
  for (let attempt = 1; ; attempt += 1) {
    let failure: TransportFailure;
    try {
      const response = await fetchImpl(request.url, {
        method: request.method,
        headers: request.headers,
        ...(request.body !== undefined ? { body: request.body } : {}),
        signal: AbortSignal.timeout(timeoutMs),
      });
      const text = await response.text();
      let parsed: unknown;
      try { parsed = text ? JSON.parse(text) : undefined; } catch { parsed = undefined; }
      if (isAgentEnvelope(parsed)) {
        const envelope = parsed;
        const retry = !envelope.ok
          && envelope.retryable === true
          && !(writesData(operation, args) && (operation.name === "survey_responses_import" || operation.name === "image_generate"))
          && envelope.code !== "WRITE_OUTCOME_UNKNOWN"
          && (envelope.code !== "OPERATION_IN_PROGRESS" || retriesInProgress(operation))
          && attempt <= maxRetries;
        const wait = typeof envelope.retry_after_seconds === "number" && Number.isFinite(envelope.retry_after_seconds) && envelope.retry_after_seconds >= 0
          ? envelope.retry_after_seconds
          : DEFAULT_RETRY_WAIT_SECONDS;
        if (!retry || wait > MAX_RETRY_WAIT_SECONDS) return { envelope, local: false, attempts: attempt };
        await sleep(wait * 1000);
        continue;
      }
      failure = responseFailure(response.status);
    } catch (error) {
      failure = networkFailure(error);
    }
    if (!failure.retryable || !retriesTransport(operation, request, args) || attempt > maxRetries) {
      return {
        envelope: transportEnvelope(operation, request, args, failure, maybeReachedEarlier),
        local: true,
        attempts: attempt,
      };
    }
    maybeReachedEarlier ||= failure.maybeReached;
    await sleep(DEFAULT_RETRY_WAIT_SECONDS * 1000);
  }
}
