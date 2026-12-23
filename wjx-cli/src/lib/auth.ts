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
export const FREE_EDITION_HINT = "此功能基于开放接口（OpenAPI），免费版不能使用 ApiKey，请改用 wjx agent 命令，或升级后使用。";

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

/** Guard OpenAPI-only commands as well as raw API calls. A supplied key is not proof of the Agent user's role. */
export async function getCredentials(globalOpts: CredentialOptions, supplied?: WjxCredentials): Promise<WjxCredentials> {
  const { resolveAgentToken, savedTokenProblem } = await import("./agent/credentials.js");
  const active = resolveAgentToken();
  const problem = savedTokenProblem(active);
  if (problem) throw new CliError("AUTH_ERROR", problem);
  const credentials = supplied ?? inspectApiKey(globalOpts).credentials;
  if (!credentials) {
    if (active.token) throw new CliError("AUTH_ERROR", "此功能仅支持主账号的 ApiKey。子账号只能使用自己的 AgentToken，请由主账号处理此操作。" + FREE_EDITION_HINT);
    throw new CliError("AUTH_ERROR", "此功能需要主账号的 ApiKey。WJX_API_KEY 未设置，请使用 --api-key、WJX_API_KEY 或 wjx init --api-key 配置。" + FREE_EDITION_HINT);
  }
  if (active.token) {
    const { fetchAgentAccount } = await import("./agent/credential-diagnostics.js");
    const account = await fetchAgentAccount(active.token);
    if (account.is_sub_account !== false) {
      throw new CliError("AUTH_ERROR", account.is_sub_account === true
        ? "子账号只能使用自己的 AgentToken。此功能需要 ApiKey，请由主账号处理。"
        : "无法确认当前令牌属于主账号，未切换到 ApiKey。");
    }
  }
  return credentials;
}
