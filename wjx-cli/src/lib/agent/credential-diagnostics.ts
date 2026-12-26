import { listSurveys, type WjxCredentials } from "wjx-api-sdk";
import { bindTokenCompany, inspectApiKey } from "../auth.js";
import { getConfigPath } from "../config.js";
import { CliError, detectUpgradeRequirement, ensureApiSuccess, formatUpgradeHint, isCompanyMismatch } from "../errors.js";
import { maskApiKey } from "../mask.js";
import { AGENT_COMMAND_BINDINGS } from "./bindings.js";
import { executeAgentOperation, getAgentBaseUrl, getAgentTimeoutMs } from "./client.js";
import { agentTokenSetup, personalAccessTokenProblem, scopeName } from "./credentials.js";
import { agentExitCode, AGENT_EXIT_CODES } from "./envelope.js";
import { findAgentOperation, loadBundledAgentManifest } from "./manifest.js";

/** Validate the exact PAT supplied by the caller before trusting or saving it. */
export async function checkPersonalToken(token: string) {
  const problem = personalAccessTokenProblem(token);
  if (problem) throw new CliError("INPUT_ERROR", problem);
  return checkAgentToken(token);
}

export interface AgentAccount {
  plan?: string;
  is_sub_account?: boolean;
  /** The company behind the token, 0 for a personal account. Older servers omit it. */
  company_id?: number;
  openapi_key_allowed?: boolean;
}

export async function readCapabilities(token: string, limits: { timeoutMs?: number; maxRetries?: number } = {}) {
  const manifest = loadBundledAgentManifest();
  const capabilities = findAgentOperation(manifest, "capabilities_get");
  if (!capabilities) throw new CliError("API_ERROR", "内置清单缺少 capabilities_get");
  const { envelope } = await executeAgentOperation(capabilities, {}, { token, baseUrl: getAgentBaseUrl(), timeoutMs: getAgentTimeoutMs(), ...limits });
  if (!envelope.ok) {
    const upgrade = envelope.code === "UPGRADE_REQUIRED" ? detectUpgradeRequirement(envelope.code, envelope.data) : undefined;
    if (upgrade) {
      throw new CliError("UPGRADE_REQUIRED", formatUpgradeHint(upgrade) ?? envelope.message ?? "当前客户端版本需要升级", {
        agent_code: envelope.code, request_id: envelope.request_id, next_actions: envelope.next_actions,
        upgrade_required: true, min_client_version: upgrade.minClientVersion, upgrade_command: upgrade.command,
      });
    }
    const auth = agentExitCode(envelope) === AGENT_EXIT_CODES.reauthorize;
    throw new CliError(auth ? "AUTH_ERROR" : "API_ERROR",
      `个人访问令牌检查失败：${envelope.code}${auth ? "。" + agentTokenSetup().hint : ""}`,
      { agent_code: envelope.code, request_id: envelope.request_id });
  }
  return envelope.data as { account?: AgentAccount; token?: { scopes?: unknown; expires_at?: string } } | null;
}

/** Routing uses the server's identity, including for site tokens supplied via WJX_TOKEN. */
export async function fetchAgentAccount(token: string) {
  return (await readCapabilities(token))?.account ?? {};
}

/** One read with the key. Only the server knows which company a key belongs to. */
export async function probeApiKey(credentials: WjxCredentials): Promise<void> {
  ensureApiSuccess(await listSurveys({ page_index: 1, page_size: 1 }, credentials, fetch,
    { timeoutMs: 10_000, idempotency: "safe", maxRetries: 0 }));
}

/**
 * A token and the configured ApiKey must belong to the same company. The saved token serves every
 * profile, so it is compared with the key used by default, never with a profile named in the command.
 * Reject a known mismatch or a token explicitly rejected by the Agent API. An inconclusive check
 * (e.g. an old key the edition no longer accepts) is only a warning.
 * `readAccount` runs only when a key is configured.
 */
export async function checkConfiguredKey(
  readAccount: () => Promise<AgentAccount> | AgentAccount,
  { saving = true, replacingKey }: { saving?: boolean; replacingKey?: string } = {},
): Promise<string | undefined> {
  let key: ReturnType<typeof inspectApiKey> | undefined;
  let account: AgentAccount = {};
  try {
    key = inspectApiKey({});
    if (!key.credentials) return undefined;
    // A new key replaces the file, but not an environment key or a profile credentialRef.
    if (replacingKey && (key.source === getConfigPath() || key.credentials.apiKey === replacingKey)) return undefined;
    account = await readAccount();
    if (account.is_sub_account !== false || typeof account.company_id !== "number") return undefined;
    await probeApiKey(bindTokenCompany(key.credentials, account, {}));
    return undefined;
  } catch (error) {
    if (error instanceof CliError && (error.details?.agent_code === "TOKEN_EXPIRED" || error.details?.agent_code === "AUTH_REQUIRED")) throw error;
    if (!key?.credentials || !isCompanyMismatch(error)) {
      return `未能确认已配置的 ApiKey 与令牌是否属于同一企业：${error instanceof Error ? error.message : String(error)}`;
    }
    const saved = getConfigPath();
    throw new CliError("AUTH_ERROR", [
      `个人访问令牌与已配置的 ApiKey 不属于同一企业${saving ? "，令牌未保存" : ""}。`,
      `ApiKey 来源：${key.source}（${maskApiKey(key.credentials.apiKey)}）。`,
      account.company_id === 0 ? "令牌属于个人账号，不能与企业的 ApiKey 一起使用。" : "",
      key.source === saved
        ? `要换成另一企业，请同时更换两项：wjx init --token <令牌> --api-key <同一企业主账号的 ApiKey>。不再使用 ApiKey 时，先删除 ${saved} 中的 apiKey。`
        : "请先更换或取消这把 ApiKey。",
    ].join(""), { ...error.details, ...(saving ? { agent_token_saved: false } : {}) });
  }
}

export async function checkAgentToken(token: string) {
  const manifest = loadBundledAgentManifest();
  const data = await readCapabilities(token);
  const scopes = data?.token?.scopes;
  if (typeof data?.account?.plan !== "string" || !Array.isArray(scopes) || !scopes.every((s): s is string => typeof s === "string")) {
    throw new CliError("API_ERROR", "capabilities_get 回包缺少账号或令牌权限，无法确认身份");
  }
  const granted = new Set(scopes);
  // The service allows reading with survey:write or survey:settings.
  if (granted.has("survey:write") || granted.has("survey:settings")) granted.add("survey:read");
  const missing = new Map<string, string[]>();
  function requireScope(scope: string, command: string) {
    if (!granted.has(scope)) {
      const commands = missing.get(scope) ?? [];
      if (!commands.includes(command)) commands.push(command);
      missing.set(scope, commands);
    }
  }
  for (const binding of AGENT_COMMAND_BINDINGS) {
    const scope = findAgentOperation(manifest, binding.operation)?.scope;
    if (scope) requireScope(scope, "wjx " + binding.command.replaceAll(".", " "));
  }
  // These permissions apply to a request option instead of the entire operation.
  requireScope("response:export", "wjx agent survey analysis prepare --include files");
  requireScope("response:export", "wjx agent survey analysis get --include files");
  requireScope("survey:delegate", "wjx agent survey create（指定 survey.owner）");
  for (const command of ["content edit", "content restore", "logic set"]) {
    requireScope("survey:publish", `wjx agent survey ${command}（收集中问卷）`);
  }
  return {
    account: data.account,
    scope_names: scopes.map(scopeName),
    scopes,
    expires_at: data.token?.expires_at ?? null,
    missing_scopes: [...missing].map(([scope, commands]) => ({ scope, name: scopeName(scope), commands })),
  };
}
