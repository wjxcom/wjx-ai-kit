import { WjxAmbiguousOutcomeError, type WjxApiResponse } from "wjx-api-sdk";
export type ErrorCode = "API_ERROR" | "INPUT_ERROR" | "AUTH_ERROR" | "CONFIRMATION_REQUIRED" | "POLICY_DENIED" | "UPGRADE_REQUIRED";

const EXIT_CODES: Record<ErrorCode, number> = {
  API_ERROR: 1,
  AUTH_ERROR: 1,
  INPUT_ERROR: 2,
  CONFIRMATION_REQUIRED: 3,
  POLICY_DENIED: 4,
  UPGRADE_REQUIRED: 1,
};

export type ErrorDetails = Record<string, unknown>;

export class CliError extends Error {
  readonly code: ErrorCode;
  readonly exitCode: number;
  readonly details?: ErrorDetails;

  constructor(code: ErrorCode, message: string, details?: ErrorDetails) {
    super(message);
    this.name = "CliError";
    this.code = code;
    this.exitCode = EXIT_CODES[code];
    this.details = details;
  }
}

/** Internal control-flow marker: an error envelope has already been emitted. */
export class CliErrorHandled extends Error {
  constructor() {
    super("CLI error already handled");
    this.name = "CliErrorHandled";
  }
}

export function isCliErrorHandled(err: unknown): err is CliErrorHandled {
  return err instanceof CliErrorHandled;
}

/**
 * Write structured JSON error to stderr and terminate the current command path.
 */
export function stderrJson(code: ErrorCode, message: string, details?: ErrorDetails): never {
  const exitCode = EXIT_CODES[code];
  const type = code === "INPUT_ERROR" ? "validation" : code === "AUTH_ERROR" ? "authentication" : code === "CONFIRMATION_REQUIRED" ? "confirmation" : code === "POLICY_DENIED" ? "policy" : code === "UPGRADE_REQUIRED" ? "upgrade" : "api";
  const error = { type, subtype: code.toLowerCase(), code, message, retryable: false, ...(details ?? {}) };
  process.stderr.write(
    JSON.stringify({ ok: false, error, exitCode }) + "\n",
  );
  // Let in-flight fetch/socket cleanup finish before Node exits. Calling
  // process.exit() here can trigger a libuv assertion on Windows after a real
  // HTTP failure, replacing the intended CLI exit code with a crash code.
  process.exitCode = exitCode;
  throw new CliErrorHandled();
}

/**
 * Classify an unknown error into a CliError.
 * SDK JSONL validation errors are INPUT_ERROR.
 */
function classifyError(err: unknown): CliError {
  if (err instanceof CliError) return err;

  if (err instanceof WjxAmbiguousOutcomeError) {
    return new CliError("API_ERROR", err.message, {
      outcome: err.outcome,
      action: err.action,
      traceid: err.traceId,
      attempts: err.attempts,
      recommendation: "read-after-write verification",
    });
  }

  if (err instanceof SyntaxError) {
    return new CliError("INPUT_ERROR", err.message);
  }

  if (err instanceof Error) {
    const commanderCode = (err as Error & { code?: unknown }).code;
    if (typeof commanderCode === "string" && /^commander\.(?:unknownCommand|unknownOption|missingArgument|optionMissingArgument|missingMandatoryOptionValue|invalidArgument|excessArguments)$/i.test(commanderCode)) {
      return new CliError("INPUT_ERROR", err.message);
    }

    // SDK validation errors contain these patterns
    if (
      err.message.includes("must be valid JSON") ||
      err.message.includes("must be a JSON array") ||
      /^jsonl must (?:not be empty|be a string)/i.test(err.message) ||
      /^jsonl exceeds maximum size/i.test(err.message) ||
      /^title must be a string/i.test(err.message) ||
      err.message.includes("missing required field") ||
      // JSONL preflight / 标题 / 题目校验：本地输入错，不是服务端返回
      err.message.includes("JSONL 第") ||
      err.message.includes("问卷标题") ||
      err.message.includes("未找到有效题目") ||
      err.message.includes("optionalTitles") ||
      err.message.includes("当前接口不支持创建") ||
      err.message.includes("corpid is required") ||
      /^profile (?:name must not be blank|".*" not found)$/i.test(err.message) ||
      /Encrypted data|bad decrypt|wrong final block|unable to authenticate/i.test(err.message) ||
      err.message.startsWith("题目「")
    ) {
      return new CliError("INPUT_ERROR", err.message);
    }
    if (/unknown (?:command|option)/i.test(err.message)) {
      return new CliError("INPUT_ERROR", err.message);
    }
    return new CliError(
      "API_ERROR",
      err.message,
      isRetryableTransportError(err) ? { retryable: true } : undefined,
    );
  }

  return new CliError("API_ERROR", String(err));
}

/** Preserve transport retry guidance for agents after the SDK exhausts retries. */
function isRetryableTransportError(err: unknown): boolean {
  const message = err instanceof Error ? err.message : String(err);
  const code = err instanceof Error ? (err as Error & { code?: unknown }).code : undefined;
  const text = [message, typeof code === "string" ? code : ""].join(" ");
  return /\b(?:429|5\d{2})\b|timed out|fetch failed|network|connect|ECONN|ETIMEDOUT|EAI_AGAIN/i.test(text);
}

/**
 * Central error handler. Classifies the error and writes one stderr envelope.
 * `context` adds what happened before the failing request, such as the reason for changing channels.
 */
export function handleError(err: unknown, context?: ErrorDetails): never {
  const cliErr = classifyError(err);
  stderrJson(cliErr.code, cliErr.message, { ...cliErr.details, ...context });
}

/** The server refused the request because the ApiKey and the token belong to different companies. */
export function rejectedForCompany(response: { errors?: unknown }): boolean {
  return (response.errors as { code?: unknown } | null | undefined)?.code === "COMPANY_MISMATCH";
}

export function isCompanyMismatch(error: unknown): error is CliError & { details: { reason: "COMPANY_MISMATCH" } } {
  return error instanceof CliError && error.details?.reason === "COMPANY_MISMATCH";
}

/** Convert a WJX response failure without dropping upstream diagnostics. */
export function ensureApiSuccess<T>(response: WjxApiResponse<T>): asserts response is Extract<WjxApiResponse<T>, { result: true }> {
  const result = (response as unknown as { result?: unknown } | null | undefined)?.result;
  if (result === true) return;
  if (result !== false) {
    throw new CliError("API_ERROR", "API 响应格式无效：缺少 result 字段或取值不是布尔值");
  }

  const failure = response as Extract<WjxApiResponse<T>, { result: false }>;
  const details: ErrorDetails = {};
  if (failure.errorcode !== undefined) details.errorcode = failure.errorcode;
  if (failure.traceid !== undefined) details.traceid = failure.traceid;
  // Survey JSON failures carry structured validation data inside `data`.
  // Preserve bounded diagnostics without echoing questionnaire content.
  if (failure.data && typeof failure.data === "object" && !Array.isArray(failure.data)) {
    const data = failure.data as Record<string, unknown>;
    for (const key of ["status", "correlationId", "hasChanges", "hasBreakingChanges", "diagnosticCount"]) {
      if (data[key] !== undefined) details[key] = data[key];
    }
    if (Array.isArray(data.diagnostics)) details.diagnostics = data.diagnostics.slice(0, 50);
  }
  if (rejectedForCompany(failure)) {
    throw new CliError("AUTH_ERROR", failure.errormsg || "ApiKey 与个人访问令牌不属于同一企业", { ...details, reason: "COMPANY_MISMATCH" });
  }
  const upgrade = detectUpgradeRequirement(failure.errorcode, failure.data);
  if (upgrade) {
    const upgradeDetails: ErrorDetails = {
      ...details,
      upgrade_required: true,
      ...(upgrade.minClientVersion ? { min_client_version: upgrade.minClientVersion } : {}),
      ...(upgrade.command ? { upgrade_command: upgrade.command } : {}),
    };
    const hint = formatUpgradeHint(upgrade);
    if (hint) upgradeDetails.hint = hint;
    throw new CliError(
      "UPGRADE_REQUIRED",
      failure.errormsg || "当前客户端版本需要升级",
      upgradeDetails,
    );
  }
  throw new CliError("API_ERROR", failure.errormsg || "API 请求失败", details);
}

export interface UpgradeDetails {
  minClientVersion?: string;
  command?: string;
}

/** Human-readable upgrade guidance; only structured server signals are used. */
export function formatUpgradeHint(upgrade: UpgradeDetails): string | undefined {
  if (!upgrade.minClientVersion && !upgrade.command) return undefined;
  return [
    upgrade.minClientVersion ? `请升级 wjx-cli 至 ${upgrade.minClientVersion} 或更高版本` : "请升级 wjx-cli",
    upgrade.command ? `：${upgrade.command}` : "",
  ].join("");
}

/**
 * Recognize a structured client-upgrade signal. `code` is the upstream error
 * code (OpenAPI `errorcode` or Agent API envelope `code`); `data` may carry
 * `min_client_version` / `upgrade_command`.
 */
export function detectUpgradeRequirement(code: unknown, rawData: unknown): UpgradeDetails | undefined {
  const data = rawData && typeof rawData === "object" && !Array.isArray(rawData)
    ? rawData as Record<string, unknown>
    : {};
  const errorCode = typeof code === "string" ? code.toUpperCase() : "";
  const dataCode = typeof data.code === "string" ? data.code.toUpperCase() : "";
  const isUpgradeCode = [errorCode, dataCode].some((value) => ["CLIENT_VERSION_TOO_OLD", "CLI_VERSION_TOO_OLD", "UPGRADE_REQUIRED"].includes(value));
  const isUpgradeData = data.upgrade_required === true;
  const hasUpgradeDetails = (
    typeof data.min_client_version === "string" && data.min_client_version.trim().length > 0
  ) || (
    typeof data.upgrade_command === "string" && data.upgrade_command.trim().length > 0
  );
  if (!isUpgradeCode && !isUpgradeData && !hasUpgradeDetails) return undefined;

  const minClientVersion = typeof data.min_client_version === "string" && data.min_client_version.trim()
    ? data.min_client_version.trim()
    : undefined;
  const command = typeof data.upgrade_command === "string" && data.upgrade_command.trim()
    ? data.upgrade_command.trim()
    : undefined;
  return { minClientVersion, command };
}
