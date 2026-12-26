import {
  getWjxApiUrl,
  getWjxContactsApiUrl,
  getWjxSubuserApiUrl,
  getWjxUserSystemApiUrl,
  type WjxCredentials,
} from "wjx-api-sdk";
import { CliError } from "./errors.js";
import { resolveProfile, type ResolvedProfile } from "./profiles.js";
import { getCredentialProvider, EnvCredentialProvider, MissingDefaultApiKey } from "./credential-provider.js";
import { getConfigPath } from "./config.js";

function profileString(profile: { readonly baseUrl?: unknown }, key: "baseUrl"): string | undefined {
  const value = profile[key];
  if (typeof value !== "string" || !value.trim()) return undefined;
  const trimmed = value.trim().replace(/\/+$/, "");
  // Profiles are documented as deployment hosts. Be forgiving if a caller
  // copied an OpenAPI endpoint into the field, avoiding a duplicated path.
  try {
    const parsed = new URL(trimmed);
    if (/^\/openapi\/[^/]+\.aspx$/i.test(parsed.pathname)) return parsed.origin;
  } catch {
    // The SDK will surface a useful URL/fetch error for malformed values.
  }
  return trimmed;
}

export type ApiService = "default" | "user-system" | "subuser" | "contacts";

export function getProfileApiUrl(
  profile: { readonly baseUrl?: unknown },
  service: ApiService = "default",
): string | undefined {
  const baseUrl = profileString(profile, "baseUrl");
  if (!baseUrl && service === "default") return undefined;
  switch (service) {
    case "contacts": return getWjxContactsApiUrl(baseUrl);
    case "subuser": return getWjxSubuserApiUrl(baseUrl);
    case "user-system": return getWjxUserSystemApiUrl(baseUrl);
    default: return getWjxApiUrl(baseUrl);
  }
}

export function getProfileBaseUrl(profile: { readonly baseUrl?: unknown }): string | undefined {
  return profileString(profile, "baseUrl");
}

/** Add profile-only routing defaults without mutating process-wide state. */
export function applyProfileDefaults<T extends Record<string, unknown>>(
  input: T,
  profile: { readonly corpId?: unknown },
): T {
  const corpId = profile.corpId;
  if (Object.prototype.hasOwnProperty.call(input, "corpid") && input.corpid === undefined && typeof corpId === "string" && corpId.trim()) {
    return { ...input, corpid: corpId.trim() } as T;
  }
  return input;
}

export function applyProfileCredentials(
  credentials: WjxCredentials,
  profile: { readonly baseUrl?: unknown; readonly corpId?: unknown },
): WjxCredentials {
  const baseUrl = profileString(profile, "baseUrl");
  const corpId = typeof profile.corpId === "string" && profile.corpId.trim() ? profile.corpId.trim() : undefined;
  return {
    ...credentials,
    ...(baseUrl ? { baseUrl } : {}),
    ...(corpId ? { corpId } : {}),
  };
}

type CredentialOptions = { apiKey?: string; profile?: string };

/** Shown when an OpenAPI-only request has no usable key. A supplied key is still judged by the server. */
export const ENTERPRISE_ONLY_HINT = "此功能基于开放接口（OpenAPI），只有企业版能使用 ApiKey。免费版、专业版请改用 wjx agent 命令，或升级到企业版后使用。";

/**
 * Let the server refuse a configured key that belongs to another company than the token, so that one
 * session never reads or writes two companies. A key or profile named in the command itself is the
 * caller's choice. Older servers do not report `company_id`; the credentials are then used as before.
 */
export function bindTokenCompany(
  credentials: WjxCredentials, account: { company_id?: number } | undefined, options: CredentialOptions,
): WjxCredentials {
  if (options.apiKey || options.profile || typeof account?.company_id !== "number") return credentials;
  return { ...credentials, companyId: String(account.company_id) };
}

/**
 * Added when the refused command reads response rows: `wjx agent` has no command of the same name, so
 * callers used to go back to the user empty-handed or start the analysis job unasked. It writes files
 * on the server, hence "先告诉用户". It follows the same sentence whether or not a token is configured;
 * `wjx agent` prints how to log in when there is none.
 */
export const RESPONSE_DATA_HINT = "答卷数据可用 wjx agent survey analysis prepare 生成下载链接（至少 5 份有效答卷），请先告诉用户，同意后再执行。";
const RESPONSE_DATA_COMMANDS: readonly string[] = ["response.query", "response.download"];
const responseDataHint = (command: string | undefined) =>
  command && RESPONSE_DATA_COMMANDS.includes(command) ? RESPONSE_DATA_HINT : "";

/** How long the wording lookup may take before the original message is used. */
const NO_API_KEY_LOOKUP_TIMEOUT_MS = 5_000;

/**
 * Wording for an OpenAPI-only request that has no key. A free or professional main account cannot
 * obtain or use a key at all, so it gets that sentence alone (RPD 第 5 节的文案); every other account
 * keeps the existing wording in `existing`. Only the server can tell, so this reads
 * `openapi_key_allowed` together with `is_sub_account` and never infers it from `account.plan`.
 *
 * This runs on a path that is about to fail, so the lookup is one read, capped at
 * `NO_API_KEY_LOOKUP_TIMEOUT_MS` and never retried: without a token, on any failure, or when the
 * account cannot be identified the existing wording is returned unchanged.
 *
 * `command` is the metadata path of the refused command; the two that read response rows also get
 * `RESPONSE_DATA_HINT`.
 */
export async function noApiKeyMessage(token: string | undefined, existing: string, command?: string): Promise<string> {
  const fallback = existing + responseDataHint(command);
  if (!token) return fallback;
  try {
    const { executeAgentOperation, getAgentBaseUrl } = await import("./agent/client.js");
    const { findAgentOperation, loadBundledAgentManifest } = await import("./agent/manifest.js");
    const capabilities = findAgentOperation(loadBundledAgentManifest(), "capabilities_get");
    if (!capabilities) return fallback;
    const { envelope } = await executeAgentOperation(capabilities, {}, {
      token, baseUrl: getAgentBaseUrl(), timeoutMs: NO_API_KEY_LOOKUP_TIMEOUT_MS, maxRetries: 0,
    });
    const account = (envelope.data as { account?: { is_sub_account?: boolean; openapi_key_allowed?: boolean } } | null)?.account;
    if (envelope.ok && account?.is_sub_account === false && account.openapi_key_allowed === false) {
      return ENTERPRISE_ONLY_HINT + responseDataHint(command);
    }
  } catch { /* 查不到账号时保留原提示 */ }
  return fallback;
}

export function inspectApiKey(globalOpts: CredentialOptions): {
  profile: ResolvedProfile; credentials?: WjxCredentials; source?: string;
} {
  try {
    const profile = resolveProfile({ profile: globalOpts.profile });
    const explicitApiKey = typeof globalOpts.apiKey === "string" ? globalOpts.apiKey.trim() : "";
    if (globalOpts.apiKey !== undefined && !explicitApiKey) {
      throw new CliError("AUTH_ERROR", "WJX_API_KEY 不能为空。请通过 --api-key、环境变量或 wjx init 提供有效 Key。");
    }
    const provider = getCredentialProvider();
    try {
      const credentials = explicitApiKey ? { apiKey: explicitApiKey } : provider.get(profile, "user");
      const source = explicitApiKey ? "--api-key" : !(provider instanceof EnvCredentialProvider) ? "provider"
        : profile.credentialRef ? `WJX_CREDENTIAL_${profile.credentialRef}` : process.env.WJX_API_KEY?.trim() ? "WJX_API_KEY" : getConfigPath();
      return { profile, credentials: applyProfileCredentials(credentials, profile), source };
    } catch (error) {
      if (error instanceof MissingDefaultApiKey) return { profile };
      throw error;
    }
  } catch (error) {
    if (error instanceof CliError) throw error;
    throw new CliError(
      "AUTH_ERROR",
      error instanceof Error ? error.message : "WJX_API_KEY 未设置。请通过 --api-key 参数、WJX_API_KEY 环境变量、或运行 wjx init 配置。",
    );
  }
}

/**
 * Guard OpenAPI-only commands as well as raw API calls. A supplied key is not proof of the Agent user's role.
 * `command` is the metadata path, used only to word the missing-key error.
 */
export async function getCredentials(globalOpts: CredentialOptions, supplied?: WjxCredentials, command?: string): Promise<WjxCredentials> {
  const { resolveAgentToken, savedTokenProblem } = await import("./agent/credentials.js");
  const active = resolveAgentToken();
  const problem = savedTokenProblem(active);
  if (problem) throw new CliError("AUTH_ERROR", problem);
  const credentials = supplied ?? inspectApiKey(globalOpts).credentials;
  if (!credentials) {
    const existing = (active.token
      ? "此功能仅支持主账号的 ApiKey。子账号只能使用自己的 AgentToken，请由主账号处理此操作。"
      : "此功能需要主账号的 ApiKey。WJX_API_KEY 未设置，请使用 --api-key、WJX_API_KEY 或 wjx init --api-key 配置。") + ENTERPRISE_ONLY_HINT;
    throw new CliError("AUTH_ERROR", await noApiKeyMessage(active.token, existing, command));
  }
  if (active.token) {
    const { fetchAgentAccount } = await import("./agent/credential-diagnostics.js");
    const account = await fetchAgentAccount(active.token);
    if (account.is_sub_account !== false) {
      throw new CliError("AUTH_ERROR", account.is_sub_account === true
        ? "子账号只能使用自己的 AgentToken。此功能需要 ApiKey，请由主账号处理。"
        : "无法确认当前令牌属于主账号，未切换到 ApiKey。");
    }
    return supplied ? credentials : bindTokenCompany(credentials, account, globalOpts);
  }
  return credentials;
}
