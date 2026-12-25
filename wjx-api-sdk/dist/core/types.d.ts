export interface WjxCredentials {
    apiKey: string;
    clientIp?: string;
    /** Optional per-request deployment base URL (for multi-tenant callers). */
    baseUrl?: string;
    /** Optional enterprise id carried by profile-aware callers. */
    corpId?: string;
    /** Company the key is expected to belong to; the server refuses a key of any other company. */
    companyId?: string;
}
export interface WjxApiSuccess<T = unknown> {
    result: true;
    data: T;
    traceid?: string;
}
export interface WjxApiFailure {
    result: false;
    errormsg: string;
    errorcode?: number | string;
    data?: unknown;
    /** Structured rejection details, such as `{ code: "COMPANY_MISMATCH" }`. */
    errors?: unknown;
    traceid?: string;
}
export type WjxApiResponse<T = unknown> = WjxApiSuccess<T> | WjxApiFailure;
export type FetchLike = (input: string | URL | Request, init?: RequestInit) => Promise<Response>;
export interface Logger {
    warn(msg: string): void;
    error(msg: string): void;
}
export interface RequestOptions {
    credentials?: WjxCredentials;
    fetchImpl?: FetchLike;
    /** Per-request deployment base URL; overrides environment routing. */
    baseUrl?: string;
    timeoutMs?: number;
    maxRetries?: number;
    /** Optional caller budget; defaults preserve the existing maxRetries behavior. */
    retryBudget?: number;
    /** Idempotency classification; unsafe/unknown calls fail closed on ambiguous transport errors. */
    idempotency?: "safe" | "unsafe" | "unknown";
    /** Allow bounded 429/5xx retries for this explicitly safe endpoint. */
    httpRetryable?: boolean;
    /** Optional client identity sent as X-WJX-Client headers for server-side compatibility checks. */
    clientName?: string;
    clientVersion?: string;
    traceId?: string;
    logger?: Logger;
}
/** Per-call transport overrides for module convenience functions. */
export type RequestOverrides = Omit<RequestOptions, "credentials" | "fetchImpl">;
