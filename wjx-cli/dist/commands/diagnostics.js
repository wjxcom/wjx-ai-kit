import { createRequire } from "node:module";
import { listSurveys } from "wjx-api-sdk";
import { bindTokenCompany, inspectApiKey } from "../lib/auth.js";
import { CliError, ensureApiSuccess } from "../lib/errors.js";
import { agentTokenSetup, MAIN_ACCOUNT_SETUP, PAT_PREFIX, personalAccessTokenProblem, resolveAgentToken, savedTokenProblem } from "../lib/agent/credentials.js";
import { checkAgentToken, checkPersonalToken } from "../lib/agent/credential-diagnostics.js";
import { loadConfig, getConfigPath } from "../lib/config.js";
import { resolveProfile } from "../lib/profiles.js";
import { executeRuntimeLocal } from "../lib/runtime/executor.js";
function nonBlank(value) {
    return typeof value === "string" && value.trim() ? value.trim() : undefined;
}
const require = createRequire(import.meta.url);
const sdkPkg = require("wjx-api-sdk/package.json");
async function checkCredentials(options) {
    const key = inspectApiKey(options); // An unresolved credentialRef must never switch tenants.
    const pat = resolveAgentToken();
    const checks = [];
    let total = null;
    let error;
    const apiCheck = { check: "API 连接", status: "skip", detail: "ApiKey 未设置，跳过" };
    const patCheck = { check: "个人访问令牌", status: key.credentials ? "info" : "fail",
        detail: "未配置。" + MAIN_ACCOUNT_SETUP + agentTokenSetup({ baseUrl: key.profile.baseUrl, profile: options.profile }).hint };
    let identity;
    const format = pat.token ? (pat.source === "env" && !pat.token.startsWith(PAT_PREFIX) ? "agent_token"
        : personalAccessTokenProblem(pat.token) ? "invalid" : "pat") : undefined;
    if (pat.token) {
        try {
            identity = pat.source === "env" ? await checkAgentToken(pat.token) : await checkPersonalToken(pat.token);
            patCheck.status = "ok";
            patCheck.detail = "已验证";
        }
        catch (err) {
            error ??= err;
            patCheck.status = "fail";
            patCheck.detail = err instanceof Error ? err.message : "个人访问令牌检查失败";
        }
    }
    else {
        const problem = savedTokenProblem(pat);
        if (problem) {
            patCheck.status = "fail";
            patCheck.detail = problem;
        }
        if (patCheck.status === "fail" || !key.credentials)
            error ??= new CliError("AUTH_ERROR", patCheck.detail);
    }
    checks.push(patCheck);
    const allowKey = pat.source === "missing" || identity?.account.is_sub_account === false;
    if (allowKey) {
        checks.push({ check: "WJX_API_KEY", status: key.credentials ? "ok" : pat.token ? "info" : "fail",
            detail: key.source ?? (identity?.account.openapi_key_allowed === false
                ? "未配置。当前账号不能获取或使用 ApiKey，只使用个人访问令牌即可。需要 ApiKey 时请升级到企业版。"
                : "未配置。" + (identity ? MAIN_ACCOUNT_SETUP : "") + "企业版主账号可用 wjx init 配置 ApiKey。子账号只使用自己的 AgentToken。") });
        if (key.credentials) {
            try {
                const result = await listSurveys({ page_index: 1, page_size: 1 }, bindTokenCompany(key.credentials, identity?.account, options));
                ensureApiSuccess(result);
                const raw = result;
                const payload = result.data;
                total = raw.total ?? raw.Total ?? payload?.total_count ?? null;
                apiCheck.status = "ok";
                apiCheck.detail = "正常";
            }
            catch (err) {
                if (!identity)
                    error = err;
                apiCheck.status = "fail";
                apiCheck.detail = err instanceof Error ? err.message : "API 请求失败";
            }
        }
        checks.push(apiCheck);
    }
    return {
        checks, error, total,
        api_key: { source: allowKey ? key.source ?? null : null, status: allowKey && !key.credentials && !pat.token ? "fail" : apiCheck.status },
        agent_token: { source: pat.source, format: format ?? (pat.source === "invalid-file" ? "invalid" : null),
            status: patCheck.status, ...identity },
        legacy_command_channel: identity ? "agent_api" : allowKey && key.credentials ? "openapi" : null,
    };
}
export function registerDiagnosticCommands(program) {
    // --- whoami ---
    program
        .command("whoami")
        .description("验证 ApiKey 和个人访问令牌，显示账号、权限与旧命令通道")
        .action(async (_opts, cmd) => {
        await executeRuntimeLocal(program, cmd, async () => {
            const { error, total, ...diagnosis } = await checkCredentials(program.opts());
            if (error) {
                throw new CliError(error instanceof CliError ? error.code : "API_ERROR", error instanceof Error ? error.message : "凭据检查失败", { ...(error instanceof CliError ? error.details : {}), ...diagnosis });
            }
            return { authenticated: true, total_surveys: total, ...diagnosis };
        }, { dryRun: () => ({ command: "whoami", note: "whoami dry-run 不执行 API 连接检查" }) });
    });
    // --- doctor ---
    program
        .command("doctor")
        .description("环境诊断（ApiKey、个人访问令牌、网络、SDK 版本）")
        .action(async (_opts, cmd) => {
        await executeRuntimeLocal(program, cmd, async () => {
            const profile = resolveProfile({ profile: program.opts().profile });
            const checks = [];
            checks.push({ check: "profile", status: "ok", detail: profile.name });
            // 0. Config file
            const config = loadConfig();
            checks.push({
                check: "配置文件",
                status: config ? "ok" : "info",
                detail: config ? getConfigPath() : `未找到 (运行 wjx init 创建)`,
            });
            // 1. Node version
            const nodeVersion = process.version;
            const major = parseInt(nodeVersion.slice(1), 10);
            checks.push({
                check: "Node.js",
                status: major >= 20 ? "ok" : "warn",
                detail: `${nodeVersion}${major < 20 ? " (建议 >= 20)" : ""}`,
            });
            // 2. Credential sources and connectivity.
            let diagnosis;
            try {
                const { checks: credentialChecks, total, error, ...info } = await checkCredentials(program.opts());
                checks.push(...credentialChecks);
                diagnosis = info;
            }
            catch (err) {
                checks.push({ check: "凭据", status: "fail", detail: err instanceof Error ? err.message : "读取凭据失败" });
            }
            // 3. WJX_CORP_ID
            const corpId = nonBlank(profile.corpId);
            checks.push({
                check: "WJX_CORP_ID",
                status: corpId ? "ok" : "info",
                detail: corpId ? `已设置 (${corpId})` : "未设置（通讯录功能需要）",
            });
            // 4. WJX_BASE_URL
            const baseUrl = nonBlank(profile.baseUrl) ?? "https://www.wjx.cn";
            checks.push({
                check: "WJX_BASE_URL",
                status: "ok",
                detail: baseUrl,
            });
            // 6. SDK version
            checks.push({
                check: "wjx-api-sdk",
                status: "ok",
                detail: `v${sdkPkg.version}`,
            });
            const allOk = checks.every((c) => c.status === "ok" || c.status === "skip" || c.status === "info");
            return { ok: allOk, data: { checks, legacy_command_channel: null, ...diagnosis } };
        }, {
            dryRun: () => ({ command: "doctor", note: "doctor dry-run 不执行 API 连接检查" }),
            exitCode: (result) => result && typeof result === "object" && "ok" in result && result.ok === false ? 1 : undefined,
        });
    });
}
//# sourceMappingURL=diagnostics.js.map