import type { RequestPlan } from "../runtime/types.js";
import type { AgentFetch, AgentOperation } from "./manifest.js";
import { type AgentEnvelope } from "./envelope.js";
/** Production host is pending (design §9 item 2); keep it in one place. */
export declare const DEFAULT_AGENT_BASE_URL = "https://agent-api.wjx.cn";
export declare const AGENT_BASE_URL_ENV = "WJX_AGENT_BASE_URL";
export declare const AGENT_TIMEOUT_ENV = "WJX_AGENT_TIMEOUT_MS";
/** Slightly above the server execution limit (60 s) so a slow write is not cut short. */
export declare const DEFAULT_AGENT_TIMEOUT_MS = 65000;
export declare const MAX_AGENT_RETRIES = 2;
/** Longer server back-off hints are returned to the caller instead of blocking the CLI. */
export declare const MAX_RETRY_WAIT_SECONDS = 60;
/** Invalid local input; rendered as a REQUEST_INVALID envelope without sending anything. */
export declare class AgentInputError extends Error {
    constructor(message: string);
}
export declare function getAgentBaseUrl(env?: NodeJS.ProcessEnv): string;
export declare function getAgentTimeoutMs(env?: NodeJS.ProcessEnv): number;
/** Same rule as the server: 8-64 letters, digits or `-`. */
export declare function isValidIdempotencyKey(value: string): boolean;
/** Operations whose manifest idempotency mode accepts an `Idempotency-Key`. */
export declare function acceptsIdempotencyKey(operation: AgentOperation): boolean;
export declare function isValidClientRequestId(value: string): boolean;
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
/**
 * Place arguments by the manifest `params` (path / query / body). Pure: no
 * network, no credential lookup. Arguments that the manifest does not list are
 * passed through (body for write methods, query for GET) so the API, not the
 * adapter, decides whether they are valid.
 */
export declare function buildAgentRequest(operation: AgentOperation, args: Record<string, unknown>, options: AgentRequestOptions): AgentRequest;
/** Dry-run projection: the bearer token is masked before it can reach any output. */
export declare function toDryRunPlan(operation: AgentOperation, request: AgentRequest): RequestPlan;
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
/**
 * Send one Agent API operation and return its envelope.
 *
 * Retries (at most `maxRetries`) happen only for `retryable: true` envelopes,
 * never for WRITE_OUTCOME_UNKNOWN nor for OPERATION_IN_PROGRESS of per-survey
 * claimed writes (see retriesInProgress), and for transport failures only when the
 * replay is safe (reads, or writes carrying an Idempotency-Key). The same
 * request, including the idempotency key, is replayed every time.
 */
export declare function executeAgentOperation(operation: AgentOperation, args: Record<string, unknown>, options: AgentExecuteOptions): Promise<AgentExecuteResult>;
