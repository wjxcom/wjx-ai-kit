import { stdin, stderr } from "node:process";
import { getWjxBaseUrl, listSurveys } from "wjx-api-sdk";
import { saveConfig, getConfigPath } from "../lib/config.js";
import { maskApiKey } from "../lib/mask.js";
import { installSkill } from "../lib/install-skill.js";
import { installPptSkill } from "../lib/install-ppt-skill.js";
import { resolveInstallRoot } from "../lib/install-root.js";
import { formatOutput } from "../lib/output.js";
import { CliError, isCompanyMismatch, rejectedForCompany } from "../lib/errors.js";
import { getMerged } from "../lib/command-helpers.js";
import { bindTokenCompany, ENTERPRISE_ONLY_HINT, inspectApiKey } from "../lib/auth.js";
import { agentTokenSetup, assertSeparateCredentialFiles, getAgentTokenPath, MAIN_ACCOUNT_SETUP, resolveAgentToken, saveAgentToken, savedTokenProblem } from "../lib/agent/credentials.js";
import { createCredentialPrompt } from "../lib/agent/credential-prompt.js";
import { checkAgentToken, checkConfiguredKey, checkPersonalToken, fetchAgentAccount } from "../lib/agent/credential-diagnostics.js";
const DEFAULT_BASE_URL = "https://www.wjx.cn";
const API_KEY_LOGIN_PATH = "/weixinlogin.aspx?redirecturl=%2Fnewwjx%2Fmanage%2Fuserinfo.aspx%3FshowApiKey%3D1";
function nonBlank(value) {
    return typeof value === "string" && value.trim() ? value.trim() : undefined;
}
export function buildApiKeyLoginUrl(baseUrl) {
    return `${getWjxBaseUrl(baseUrl)}${API_KEY_LOGIN_PATH}`;
}
/** Validate API Key by calling listSurveys. With `account`, it must also belong to the token's company. */
async function validateApiKey(apiKey, baseUrl, account) {
    try {
        const result = await listSurveys({ page_index: 1, page_size: 1 }, bindTokenCompany({ apiKey }, account, {}), fetch, baseUrl ? { baseUrl } : undefined);
        if (result.result === false) {
            throw new CliError("AUTH_ERROR", `API Key 验证失败: ${result.errormsg || "API 请求被拒绝"}`, {
                ...(result.errorcode !== undefined ? { errorcode: result.errorcode } : {}),
                ...(result.traceid !== undefined ? { traceid: result.traceid } : {}),
                ...(rejectedForCompany(result) ? { reason: "COMPANY_MISMATCH" } : {}),
            });
        }
        if (result.result !== true) {
            throw new CliError("API_ERROR", "API Key 验证响应格式无效：缺少布尔 result 字段");
        }
    }
    catch (err) {
        if (err instanceof CliError)
            throw err;
        throw new CliError("API_ERROR", `API Key 验证请求失败: ${err instanceof Error ? err.message : String(err)}`);
    }
}
/** Save config without emitting partial success output. */
function saveConfigValues(apiKey, baseUrl, corpId, token) {
    assertSeparateCredentialFiles();
    const newConfig = { apiKey };
    if (baseUrl !== DEFAULT_BASE_URL)
        newConfig.baseUrl = baseUrl;
    if (corpId)
        newConfig.corpId = corpId;
    saveConfig(newConfig, token ? () => saveAgentToken(token) : undefined);
}
function reportSavedToken(token, identity) {
    stderr.write(`账号：${JSON.stringify(identity.account)}，权限：${identity.scope_names.join("、")}（${identity.scopes.join(", ")}）\n`);
    stderr.write(`已保存个人访问令牌到 ${getAgentTokenPath()}\n`);
    if (process.env.WJX_TOKEN?.trim() && process.env.WJX_TOKEN.trim() !== token) {
        stderr.write("当前终端仍优先使用 WJX_TOKEN。取消此环境变量后才会使用刚保存的令牌。\n");
    }
}
/** A new PAT replaces the saved file, but WJX_TOKEN continues to select the active account. */
async function apiKeyAccount(token, identity) {
    if (identity && identity.account.is_sub_account !== false)
        return { allowed: false };
    const active = resolveAgentToken();
    if (identity && (active.source !== "env" || active.token === token))
        return { allowed: true, account: identity.account };
    const problem = savedTokenProblem(active);
    if (problem)
        throw new CliError("AUTH_ERROR", problem);
    if (!active.token)
        return { allowed: true };
    const account = await fetchAgentAccount(active.token);
    return { allowed: account.is_sub_account === false, account };
}
async function preserveTokenOnKeyFailure(error, token, identity) {
    if (!token || !identity || !(error instanceof CliError))
        throw error;
    if (isCompanyMismatch(error)) {
        throw new CliError(error.code, `个人访问令牌和 ApiKey 都没有保存。${error.message}`, {
            ...error.details, agent_token_saved: false, api_key_saved: false,
        });
    }
    // The key configured before stays in use, so the token has to match that one.
    try {
        await checkConfiguredKey(() => identity.account);
    }
    catch (mismatch) {
        if (!isCompanyMismatch(mismatch))
            throw mismatch;
        throw new CliError(error.code, `${error.message}。${mismatch.message}`, { ...error.details, ...mismatch.details, api_key_saved: false });
    }
    saveAgentToken(token);
    throw new CliError(error.code, `个人访问令牌已保存。${error.message}`, {
        ...error.details, agent_token_saved: true, api_key_saved: false,
    });
}
/**
 * Non-interactive init: wjx init --token <pat> and/or --api-key <key>.
 *
 * 参数模式视为脚本/AI Agent 自动化场景。`opts.installSkill` 默认 true（核心 cli-use），
 * `opts.installPptSkill` 默认 false（PPT 报告 skill，会触发 ~30MB pip 安装，opt-in）。
 * 调用方可通过 `--no-install-skill` 关闭核心安装、`--install-ppt-skill` 显式启用 PPT。
 */
async function initWithArgs(opts) {
    const apiKey = opts.apiKey?.trim();
    const token = opts.token?.trim();
    if (opts.apiKey !== undefined && !apiKey)
        throw new CliError("INPUT_ERROR", "API Key 不能为空");
    if (opts.token !== undefined && !token)
        throw new CliError("INPUT_ERROR", "个人访问令牌不能为空");
    const baseUrl = nonBlank(opts.baseUrl) ?? nonBlank(process.env.WJX_BASE_URL) ?? DEFAULT_BASE_URL;
    const corpId = nonBlank(opts.corpId) ?? nonBlank(process.env.WJX_CORP_ID);
    const identity = token ? await checkPersonalToken(token) : undefined;
    let keyNote;
    if (apiKey) {
        const { allowed, account } = await apiKeyAccount(token, identity);
        if (!allowed && identity?.account.is_sub_account === false) {
            // WJX_TOKEN still selects a different account. Do not probe its key in the recovery path.
            throw new CliError("AUTH_ERROR", "无法确认当前 WJX_TOKEN 属于主账号，请先核对该环境变量。两项凭据均未保存。", {
                agent_token_saved: false, api_key_saved: false,
            });
        }
        try {
            if (!allowed)
                throw new CliError("AUTH_ERROR", "仅已确认的主账号可以配置 ApiKey，当前账号请使用个人访问令牌。");
            if (typeof identity?.account.company_id === "number" && typeof account?.company_id === "number"
                && account.company_id !== identity.account.company_id) {
                throw new CliError("AUTH_ERROR", "优先生效的 WJX_TOKEN 与新令牌不属于同一企业。请先核对或取消该环境变量。", { reason: "COMPANY_MISMATCH" });
            }
            await validateApiKey(apiKey, baseUrl, identity?.account ?? account);
            if (identity)
                keyNote = await checkConfiguredKey(() => identity.account, { replacingKey: apiKey });
        }
        catch (error) {
            await preserveTokenOnKeyFailure(error, token, identity);
        }
    }
    else if (identity) {
        keyNote = await checkConfiguredKey(() => identity.account);
    }
    const messages = [];
    if (opts.installSkill) {
        const { root, source } = resolveInstallRoot({ targetDir: opts.targetDir });
        const result = installSkill(root, { force: true, silent: true, rootSource: source });
        if (result.status === "error") {
            throw new CliError("INPUT_ERROR", `技能安装失败: ${result.message}`, { config_path: getConfigPath() });
        }
        messages.push(result.message);
    }
    if (opts.installPptSkill) {
        const { root, source } = resolveInstallRoot({ targetDir: opts.targetDir });
        const result = installPptSkill(root, { force: true, silent: true, rootSource: source });
        if (result.status === "error" || result.status === "partial") {
            throw new CliError("INPUT_ERROR", `wjx-survey-ppt 技能安装失败: ${result.message}`, { config_path: getConfigPath(), status: result.status });
        }
        messages.push(`wjx-survey-ppt: ${result.message}`);
    }
    if (apiKey) {
        saveConfigValues(apiKey, baseUrl, corpId, token);
        stderr.write(`验证 API Key... OK\n已保存到 ${getConfigPath()}\n`);
    }
    if (token && identity) {
        if (!apiKey)
            saveAgentToken(token);
        reportSavedToken(token, identity);
        if (keyNote)
            stderr.write(`${keyNote}\n`);
        if (!apiKey && identity.account.is_sub_account === false && identity.account.openapi_key_allowed !== false && !process.env.WJX_TOKEN?.trim())
            stderr.write(`${MAIN_ACCOUNT_SETUP}\n`);
    }
    else if (!resolveAgentToken().token)
        stderr.write(`${MAIN_ACCOUNT_SETUP}${agentTokenSetup({ baseUrl }).hint}\n`);
    for (const message of messages)
        stderr.write(`${message}\n`);
}
/**
 * Interactive init wizard.
 *
 * 普通用户（人工敲命令）走这条路径。结束后会问两个 y/n：
 *   1. 是否装 wjx-cli-use + wjx-cli-expert 子 Agent（默认 Y，核心使用面）
 *   2. 是否装 wjx-survey-ppt 技能（默认 N，opt-in，会触发 ~30MB pip 安装）
 * AI Agent 自动化走 `wjx init --api-key <key> [--install-ppt-skill]` 参数模式。
 */
async function initInteractive(opts) {
    const current = inspectApiKey({ profile: opts.profile });
    const currentApiKey = current.credentials?.apiKey;
    const savesDefaultKey = current.profile.name === "default" && !current.profile.credentialRef;
    const defaultUrl = current.profile.baseUrl ?? DEFAULT_BASE_URL;
    let corpId = current.profile.corpId;
    stderr.write("问卷星 CLI 配置向导\n");
    stderr.write(`配置文件: ${getConfigPath()}\n\n`);
    const rl = createCredentialPrompt();
    try {
        let token;
        let identity;
        let mismatch;
        const saved = resolveAgentToken();
        if (!saved.token) {
            const problem = savedTokenProblem(saved);
            if (problem && saved.source === "unreadable-file")
                throw new CliError("AUTH_ERROR", problem);
            if (problem)
                stderr.write(problem + "\n");
            const setup = agentTokenSetup({ baseUrl: defaultUrl });
            stderr.write(`请在 ${setup.url} 创建自己的 AgentToken。子账号只使用自己的令牌。\n`);
            if (!problem)
                stderr.write(`${MAIN_ACCOUNT_SETUP}企业版主账号仅使用 OpenAPI 时可跳过令牌。\n`);
            token = await rl.personalToken(!problem);
            if (token) {
                stderr.write("正在验证个人访问令牌…\n");
                const checked = identity = await checkPersonalToken(token);
                try {
                    const keyNote = await checkConfiguredKey(() => checked.account);
                    saveAgentToken(token);
                    reportSavedToken(token, checked);
                    if (keyNote)
                        stderr.write(`${keyNote}\n`);
                }
                catch (error) {
                    // Moving to another company: a key saved in the config file can be replaced in the next step.
                    if (!isCompanyMismatch(error) || current.source !== getConfigPath()
                        || checked.account.is_sub_account !== false || checked.account.openapi_key_allowed === false)
                        throw error;
                    mismatch = error;
                    stderr.write("令牌与已配置的 ApiKey 不属于同一企业，暂未保存。请接着输入令牌所属企业主账号的 ApiKey，两项一起更换。\n");
                }
            }
        }
        let apiKey;
        let baseUrl = defaultUrl;
        const { allowed, account } = await apiKeyAccount(token, identity);
        if (allowed && account?.openapi_key_allowed === false) {
            // The server rejects this account's keys, so asking for one would abort the wizard.
            stderr.write(`已跳过 ApiKey 配置。${ENTERPRISE_ONLY_HINT}\n`);
        }
        else if (allowed) {
            const reusableKey = mismatch ? undefined : currentApiKey;
            if (saved.token)
                stderr.write(`${MAIN_ACCOUNT_SETUP}\n`);
            if (!reusableKey)
                stderr.write(`企业版主账号可在 ${buildApiKeyLoginUrl(defaultUrl)} 获取 ApiKey。\n`);
            const prompt = reusableKey ? `WJX_API_KEY [${maskApiKey(reusableKey)}] > `
                : !mismatch && (token || saved.token) ? "WJX_API_KEY（回车跳过）> " : "WJX_API_KEY > ";
            apiKey = (await rl.secret(prompt)) || reusableKey;
            if (!apiKey && mismatch)
                throw mismatch;
            if (!apiKey && !token && !saved.token)
                throw new CliError("AUTH_ERROR", "请至少配置一种凭据。");
            if (apiKey) {
                baseUrl = (await rl.question(`  WJX_BASE_URL [${defaultUrl}]: `)).trim() || defaultUrl;
                // A key entered for a named profile is only tested, not saved next to the token.
                await validateApiKey(apiKey, baseUrl, savesDefaultKey ? identity?.account ?? account : undefined);
                if (mismatch && token && identity) {
                    corpId = undefined;
                    saveConfigValues(apiKey, baseUrl, corpId, token);
                    reportSavedToken(token, identity);
                }
            }
        }
        const messages = [];
        // ── 询问 1：cli-use 技能 + wjx-cli-expert 子 Agent（默认 Y，核心使用面） ──
        stderr.write("\n");
        const ans1 = (await rl.question("安装 wjx-cli-use 技能 + wjx-cli-expert 子 Agent？\n" +
            "  装到 ./skills/wjx-cli-use/、./.claude/skills/wjx-cli-use/ + ./.claude/agents/wjx-cli-expert.md\n" +
            "  AI Agent 用它来自动操作问卷星 [Y/n]: ")).trim().toLowerCase();
        if (ans1 !== "n" && ans1 !== "no") {
            const { root, source } = resolveInstallRoot({ targetDir: opts.targetDir });
            const r = installSkill(root, { force: true, silent: true, rootSource: source });
            if (r.status === "error")
                throw new CliError("INPUT_ERROR", `技能安装失败: ${r.message}`, { config_path: getConfigPath() });
            messages.push(r.message);
        }
        else {
            stderr.write("已跳过。后续可运行：wjx skill install\n");
        }
        // ── 询问 2：wjx-survey-ppt 技能（默认 N，opt-in） ──
        stderr.write("\n");
        const ans2 = (await rl.question("安装 wjx-survey-ppt 技能（问卷答卷 → PPT 报告）？\n" +
            "  会同时 pip 安装 ppt-master-survey + jieba（约 30MB）\n" +
            "  适合需要把问卷数据自动出 PPT 报告的场景 [y/N]: ")).trim().toLowerCase();
        if (ans2 === "y" || ans2 === "yes") {
            const { root, source } = resolveInstallRoot({ targetDir: opts.targetDir });
            const r = installPptSkill(root, { force: true, silent: true, rootSource: source });
            if (r.status === "error" || r.status === "partial")
                throw new CliError("INPUT_ERROR", `wjx-survey-ppt 技能安装失败: ${r.message}`, { config_path: getConfigPath(), status: r.status });
            messages.push(`wjx-survey-ppt: ${r.message}`);
        }
        else {
            stderr.write("已跳过。后续可运行：wjx skill install-ppt\n");
        }
        if (apiKey) {
            if (savesDefaultKey) {
                if (!mismatch)
                    saveConfigValues(apiKey, baseUrl, corpId);
                stderr.write(`已保存到 ${getConfigPath()}\n`);
            }
            stderr.write("验证 API Key... OK\n");
        }
        for (const message of messages)
            stderr.write(`${message}\n`);
    }
    finally {
        rl.close();
    }
}
export function registerInitCommands(program) {
    program
        .command("init")
        .description("初始化配置（交互式向导，或用 --token、--api-key 参数跳过交互）")
        .option("--token <pat>", "校验并保存个人访问令牌")
        .option("--base-url <url>", "Base URL")
        .option("--corp-id <id>", "Corp ID")
        .option("--no-install-skill", "跳过 wjx-cli-use 技能安装（仅参数模式生效）")
        .option("--install-ppt-skill", "同时安装 wjx-survey-ppt 技能（仅参数模式生效；触发 ~30MB pip 装包）")
        .option("--target-dir <path>", "技能安装根目录（不传时按 WJX_INSTALL_ROOT → 已知客户端环境变量 → cwd 解析）")
        .action(async (_opts, cmd) => {
        const merged = getMerged(cmd);
        const input = {
            baseUrl: merged.baseUrl,
            corpId: merged.corpId,
            installSkill: merged.installSkill === undefined ? true : merged.installSkill === true,
            installPptSkill: merged.installPptSkill === true,
            targetDir: merged.targetDir,
        };
        // --api-key is a global option on the root program; read from parent
        const apiKeyOption = cmd.parent?.opts().apiKey;
        const tokenOption = merged.token;
        if (program.opts().dryRun) {
            formatOutput({
                kind: "dry-run",
                plans: [],
                input: {
                    ...(apiKeyOption !== undefined ? { apiKey: "****" } : {}),
                    ...(tokenOption !== undefined ? { token: "****" } : {}),
                    baseUrl: input.baseUrl || DEFAULT_BASE_URL,
                    corpId: input.corpId,
                    installSkill: input.installSkill,
                    installPptSkill: input.installPptSkill,
                    targetDir: input.targetDir,
                },
                note: "初始化是本地配置写入操作，dry-run 不验证 API、不写配置、不安装技能",
            }, program.opts());
            return;
        }
        if (apiKeyOption !== undefined || tokenOption !== undefined) {
            // 参数模式：直接配置，不弹交互
            if (tokenOption !== undefined && typeof tokenOption !== "string")
                throw new CliError("INPUT_ERROR", "--token 必须是字符串");
            await initWithArgs({ apiKey: apiKeyOption === undefined ? undefined : String(apiKeyOption), token: tokenOption, ...input });
            return;
        }
        // Scripts must never start the wizard, even when attached to a terminal.
        if (!stdin.isTTY || program.opts().nonInteractive === true) {
            const current = inspectApiKey({ profile: program.opts().profile });
            const existing = resolveAgentToken();
            const problem = savedTokenProblem(existing);
            if (problem)
                throw new CliError("AUTH_ERROR", problem);
            if (current.credentials || existing.token) {
                let keyAllowed;
                if (existing.token) {
                    const identity = existing.source === "env" ? await checkAgentToken(existing.token) : await checkPersonalToken(existing.token);
                    const keyNote = program.opts().profile ? undefined : await checkConfiguredKey(() => identity.account, { saving: false });
                    stderr.write(`已验证个人访问令牌，账号：${JSON.stringify(identity.account)}，权限：${identity.scope_names.join("、")}\n`);
                    if (keyNote)
                        stderr.write(`${keyNote}\n`);
                    if (identity.account.is_sub_account !== false)
                        return;
                    keyAllowed = identity.account.openapi_key_allowed;
                }
                else
                    stderr.write(`wjx agent 命令使用个人访问令牌。${agentTokenSetup({ baseUrl: current.profile.baseUrl }).hint}\n`);
                if ((!current.credentials || !existing.token) && keyAllowed !== false)
                    stderr.write(`${MAIN_ACCOUNT_SETUP}\n`);
                if (current.credentials?.apiKey)
                    stderr.write(`已有 ApiKey（${current.source}）：${maskApiKey(current.credentials.apiKey)}\n`);
                return;
            }
            throw new CliError("AUTH_ERROR", `非交互环境下缺少凭据。${MAIN_ACCOUNT_SETUP}${agentTokenSetup({ baseUrl: current.profile.baseUrl }).hint} 企业版主账号需要 OpenAPI 时可另行使用 wjx init --api-key <key>。`);
        }
        // 交互模式
        await initInteractive({ targetDir: input.targetDir, profile: program.opts().profile });
    });
}
//# sourceMappingURL=init.js.map