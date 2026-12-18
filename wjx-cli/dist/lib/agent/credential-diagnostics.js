import { CliError, detectUpgradeRequirement, formatUpgradeHint } from "../errors.js";
import { AGENT_COMMAND_BINDINGS } from "./bindings.js";
import { executeAgentOperation, getAgentBaseUrl, getAgentTimeoutMs } from "./client.js";
import { agentTokenSetup, personalAccessTokenProblem, scopeName } from "./credentials.js";
import { agentExitCode, AGENT_EXIT_CODES } from "./envelope.js";
import { findAgentOperation, loadBundledAgentManifest } from "./manifest.js";
/** Validate the exact PAT supplied by the caller before trusting or saving it. */
export async function checkPersonalToken(token) {
    const problem = personalAccessTokenProblem(token);
    if (problem)
        throw new CliError("INPUT_ERROR", problem);
    return checkAgentToken(token);
}
export async function readCapabilities(token) {
    const manifest = loadBundledAgentManifest();
    const capabilities = findAgentOperation(manifest, "capabilities_get");
    if (!capabilities)
        throw new CliError("API_ERROR", "内置清单缺少 capabilities_get");
    const { envelope } = await executeAgentOperation(capabilities, {}, { token, baseUrl: getAgentBaseUrl(), timeoutMs: getAgentTimeoutMs() });
    if (!envelope.ok) {
        const upgrade = envelope.code === "UPGRADE_REQUIRED" ? detectUpgradeRequirement(envelope.code, envelope.data) : undefined;
        if (upgrade) {
            throw new CliError("UPGRADE_REQUIRED", formatUpgradeHint(upgrade) ?? envelope.message ?? "当前客户端版本需要升级", {
                agent_code: envelope.code, request_id: envelope.request_id, next_actions: envelope.next_actions,
                upgrade_required: true, min_client_version: upgrade.minClientVersion, upgrade_command: upgrade.command,
            });
        }
        const auth = agentExitCode(envelope) === AGENT_EXIT_CODES.reauthorize;
        throw new CliError(auth ? "AUTH_ERROR" : "API_ERROR", `个人访问令牌检查失败：${envelope.code}${auth ? "。" + agentTokenSetup().hint : ""}`, { agent_code: envelope.code, request_id: envelope.request_id });
    }
    return envelope.data;
}
/** Routing uses the server's identity, including for site tokens supplied via WJX_TOKEN. */
export async function fetchAgentAccount(token) {
    return (await readCapabilities(token))?.account ?? {};
}
export async function checkAgentToken(token) {
    const manifest = loadBundledAgentManifest();
    const data = await readCapabilities(token);
    const scopes = data?.token?.scopes;
    if (typeof data?.account?.plan !== "string" || !Array.isArray(scopes) || !scopes.every((s) => typeof s === "string")) {
        throw new CliError("API_ERROR", "capabilities_get 回包缺少账号或令牌权限，无法确认身份");
    }
    const granted = new Set(scopes);
    // The service allows reading with survey:write or survey:settings.
    if (granted.has("survey:write") || granted.has("survey:settings"))
        granted.add("survey:read");
    const missing = new Map();
    function requireScope(scope, command) {
        if (!granted.has(scope)) {
            const commands = missing.get(scope) ?? [];
            if (!commands.includes(command))
                commands.push(command);
            missing.set(scope, commands);
        }
    }
    for (const binding of AGENT_COMMAND_BINDINGS) {
        const scope = findAgentOperation(manifest, binding.operation)?.scope;
        if (scope)
            requireScope(scope, "wjx " + binding.command.replaceAll(".", " "));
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
//# sourceMappingURL=credential-diagnostics.js.map