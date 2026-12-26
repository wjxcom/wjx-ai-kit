import { readFileSync } from "node:fs";
import { COMMAND_METADATA } from "../command-metadata.js";
import { randomUUID } from "node:crypto";
import { assetUploadArgs, assetUploadPreview, finishAssetUpload, inspectAssetFile, uploadAssetFile } from "./asset-upload.js";
import { AgentInputError } from "./client.js";
import { scopeName } from "./credentials.js";
import { transactionDisplay, usageDisplay } from "./points-display.js";
import { analysisFilesDisplay } from "./analysis-files.js";
import { appearanceDisplay, homepageDisplay, homepageVersionsDisplay, surveyListDisplay, themesDisplay } from "./survey-display.js";
import { findAgentOperation } from "./manifest.js";
// Scoped to one invocation. Local bytes must never become API or preview arguments.
const preparedAsset = Symbol("preparedAsset");
function optionalString(value, flag) {
    if (value === undefined || value === null)
        return undefined;
    if (typeof value !== "string")
        throw new AgentInputError(`${flag} 必须是字符串`);
    return value;
}
/** FileNameFromUrl on the import endpoint validates the decoded last path segment;
 * keep the original URL, including its signature, for the actual request. */
function validateImportUrl(url) {
    let parsed;
    try {
        parsed = new URL(url);
    }
    catch {
        throw new AgentInputError("--url 必须是完整的公网 HTTPS 文件地址");
    }
    if (url.length > 4096 || !/^https:\/\//i.test(url) || parsed.port || parsed.username ||
        parsed.password || url.includes("#")) {
        throw new AgentInputError("--url 必须是使用默认端口的公网 HTTPS 文件地址，不带用户信息或片段，且不超过 4096 字符");
    }
    let name;
    try {
        name = decodeURIComponent(parsed.pathname.split("/").at(-1) ?? "");
    }
    catch {
        throw new AgentInputError("--url 的文件名编码无效");
    }
    if (!name || name.length > 255 || /[\u0000-\u001f<>:"/\\|?*]/.test(name) || !/\.(?:xlsx?|csv)$/i.test(name)) {
        throw new AgentInputError("--url 必须直接指向 xlsx、xls 或 csv 文件；文件名应有效且不超过 255 字符");
    }
}
function requiredId(value) {
    const text = typeof value === "string" || typeof value === "number" ? String(value).trim() : "";
    if (!text)
        throw new AgentInputError("缺少问卷编号 <survey_id>");
    return text;
}
function compact(values) {
    return Object.fromEntries(Object.entries(values).filter(([, value]) => value !== undefined));
}
function validateResponseNotesSelection(indexes, ids) {
    const limit = 100;
    const maxIndex = 9223372036854775807n;
    const overLimit = () => new AgentInputError(`--indexes 和 --ids 合计最多 ${limit} 份答卷，请分批读取`);
    const seen = new Set();
    for (const raw of indexes?.split(/[,，]/) ?? []) {
        const part = raw.trim();
        if (!part)
            continue;
        const match = /^(\d+)(?:\s*-\s*(\d+))?$/.exec(part);
        const first = match ? BigInt(match[1]) : 0n;
        const last = match?.[2] ? BigInt(match[2]) : first;
        if (first < 1n || last < first || last > maxIndex) {
            throw new AgentInputError(`--indexes 中的“${part}”不是有效答卷序号：请写正整数或从小到大的区间，如 1,3,10-20`);
        }
        if (last - first >= BigInt(limit))
            throw overLimit();
        for (let i = first; i <= last; i++) {
            seen.add(i);
            if (seen.size > limit)
                throw overLimit();
        }
    }
    // The API deduplicates indexes, but counts each nonempty encrypted ID before resolving it.
    let count = seen.size;
    for (const id of ids?.split(/[,，]/) ?? []) {
        if (id.trim() && ++count > limit)
            throw overLimit();
    }
    if (!count)
        throw new AgentInputError("--indexes 和 --ids 至少提供一个答卷序号或编号");
}
/** Read a --file JSON object; `shape` is the expected shape shown in error messages. */
function readJsonObjectFile(value, what, shape) {
    const file = optionalString(value, "--file");
    if (!file || !file.trim())
        throw new AgentInputError(`必须用 --file 指定${what} JSON 文件（${shape}）`);
    let text;
    try {
        text = readFileSync(file, "utf8");
    }
    catch {
        throw new AgentInputError(`无法读取 --file 指定的文件：${file}`);
    }
    let parsed;
    try {
        parsed = JSON.parse(text.replace(/^\uFEFF/, ""));
    }
    catch (error) {
        // SyntaxError may quote the source text, including passwords.
        if (what === "自定义来源")
            throw new AgentInputError("--file 不是合法的 JSON，请检查来源设置文件");
        throw new AgentInputError(`--file 不是合法的 JSON：${error instanceof Error ? error.message : String(error)}`);
    }
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        throw new AgentInputError(`--file 必须是 JSON 对象，形如 ${shape}`);
    }
    return parsed;
}
/** Read the survey request file; its JSON object is sent as the request body unchanged. */
export function readSurveyRequestFile(value) {
    return readJsonObjectFile(value, "问卷", "{\"survey\": {...}, \"questions\": [...]}");
}
/**
 * Setting blocks accepted by survey_settings_update, in manifest order. The
 * contract test keeps this list equal to the manifest body parameters.
 */
export const SETTINGS_BLOCKS = Object.freeze([
    "time", "password", "anti_cheat", "org_members", "after_submit",
    "answer_limits", "partner_limits", "submit_control", "share_query", "data_push", "exam_push", "wechat",
    "exam_mode", "score_report", "ranking", "certificate", "url_params", "rewards", "checkin", "vote_wall", "answer_mode",
    "appearance", "share_images", "result_images", "informed_consent", "ai_theme", "custom_result",
]);
/**
 * Blocks accepted by survey_settings_get: the updatable blocks plus the two
 * read-only status blocks. The command help lists all of them, so a caller
 * does not have to guess a name the server rejects.
 */
export const SETTINGS_READ_BLOCKS = Object.freeze(["publish_status", "review_status", ...SETTINGS_BLOCKS]);
/**
 * Read the settings request file: blocks to change plus an optional `if_match`
 * object, sent as the request body unchanged. The survey comes from the
 * command line; a different `survey_id` in the file is rejected.
 */
export function readSettingsRequestFile(value, surveyId) {
    const { survey_id: fileSurveyId, ...body } = readJsonObjectFile(value, "设置", "{\"time\": {...}, \"if_match\": {...}}");
    if ("publish_status" in body || "review_status" in body)
        throw new AgentInputError("设置更新不接受 publish_status 或 review_status；发布、暂停请用 survey publish 或 survey pause");
    if (fileSurveyId !== undefined && String(fileSurveyId).trim() !== surveyId) {
        throw new AgentInputError(`--file 里的 survey_id（${String(fileSurveyId)}）与命令行的问卷编号 ${surveyId} 不一致`);
    }
    return body;
}
/**
 * Read the content edit file: either the operations array itself or
 * {"operations": [...]}. The version comes from --if-match, not the file.
 */
export function readContentOperationsFile(value) {
    const file = optionalString(value, "--file");
    if (!file || !file.trim())
        throw new AgentInputError("必须用 --file 指定修改操作 JSON 文件（[{\"op\": \"update\", ...}] 或 {\"operations\": [...]}）");
    let text;
    try {
        text = readFileSync(file, "utf8");
    }
    catch {
        throw new AgentInputError(`无法读取 --file 指定的文件：${file}`);
    }
    let parsed;
    try {
        parsed = JSON.parse(text.replace(/^\uFEFF/, ""));
    }
    catch (error) {
        throw new AgentInputError(`--file 不是合法的 JSON：${error instanceof Error ? error.message : String(error)}`);
    }
    if (Array.isArray(parsed))
        return parsed;
    if (parsed && typeof parsed === "object") {
        const { operations, ...rest } = parsed;
        const extra = Object.keys(rest);
        if (extra.length > 0) {
            throw new AgentInputError(`--file 里只写 operations（if_match 用 --if-match 传），不认识的字段：${extra.join("、")}`);
        }
        if (Array.isArray(operations))
            return operations;
    }
    throw new AgentInputError("--file 必须是操作数组，或形如 {\"operations\": [...]} 的 JSON 对象");
}
function requiredString(value, flag, hint) {
    const text = optionalString(value, flag);
    if (!text || !text.trim())
        throw new AgentInputError(`缺少 ${flag}：${hint}`);
    return text.trim();
}
function requiredPositiveInt(value, flag, hint) {
    const text = typeof value === "string" || typeof value === "number" ? String(value).trim() : "";
    if (!/^[1-9][0-9]{0,8}$/.test(text))
        throw new AgentInputError(`${flag} 必须是正整数：${hint}`);
    return Number(text);
}
/** Read a local HTML page (--file) for an AI homepage; the whole file is sent as html_content. */
export function readHtmlFile(value) {
    const file = optionalString(value, "--file");
    if (!file || !file.trim())
        throw new AgentInputError("必须用 --file 指定页面 HTML 文件（完整页面，含 <html>、<head>、<body>）");
    let text;
    try {
        text = readFileSync(file, "utf8");
    }
    catch {
        throw new AgentInputError(`无法读取 --file 指定的文件：${file}`);
    }
    const html = text.replace(/^\uFEFF/, "");
    if (!html.trim())
        throw new AgentInputError(`--file 指定的文件是空的：${file}`);
    return html;
}
/** A query flag that only switches a boolean on (--starred, --refresh): absent stays absent. */
function flag(value) {
    return value === true ? true : undefined;
}
/** --dry-run of the AI homepage commands: the page source is shown as its length, not printed. */
function htmlPreview(args) {
    const html = args.html_content;
    return typeof html === "string" ? { ...args, html_content: `<${html.length} 个字符>` } : args;
}
/** --confirm-token of publish: data.confirm_token of the CONFIRMATION_REQUIRED reply, after the user confirmed on the page. */
function optionalConfirmToken(value) {
    const token = optionalString(value, "--confirm-token");
    if (token === undefined)
        return undefined;
    if (!token.trim())
        throw new AgentInputError("--confirm-token 不能为空：写上次回包（CONFIRMATION_REQUIRED）的 data.confirm_token，或去掉它");
    return token.trim();
}
/** --purpose, --survey-id and --experiment-type of asset upload. */
function assetUploadRequest(values) {
    return {
        purpose: optionalString(values.purpose, "--purpose"),
        surveyId: optionalString(values.surveyId, "--survey-id"),
        experimentType: optionalString(values.experimentType, "--experiment-type"),
    };
}
/**
 * Blocks accepted by company_settings_update, in manifest order. The contract
 * test keeps this list equal to the manifest body parameters.
 */
export const COMPANY_SETTINGS_BLOCKS = Object.freeze(["redirect", "data_push", "hide_source", "exam_push_global"]);
/** Read the company settings file: the blocks to change, sent unchanged. The version comes from --if-match. */
export function readCompanySettingsFile(value) {
    const body = readJsonObjectFile(value, "企业设置", "{\"hide_source\": true, \"redirect\": {...}}");
    if (Object.prototype.hasOwnProperty.call(body, "if_match")) {
        throw new AgentInputError("--file 里只写要改的设置块，if_match 用 --if-match 传");
    }
    return body;
}
/** Source updates are partial. Omitted flags must not be sent as false. */
function sourceWrite(action, fields) {
    return {
        command: "agent.survey.source." + action,
        operation: "survey_source_" + action.replaceAll("-", "_"),
        params: { path: ["survey_id"], query: [], body: [...fields, "dry_run"] },
        sources: { survey_id: "<survey_id>", dry_run: "--validate-only", ...Object.fromEntries(fields.map(k => [k, "--file"])) },
        idempotencyKey: false,
        buildArgs: values => {
            const body = readJsonObjectFile(values.file, "自定义来源", fields.join("、"));
            if (!Object.keys(body).length || Object.keys(body).some(key => !fields.includes(key))) {
                throw new AgentInputError("文件须包含要提交的来源设置，仅允许：" + fields.join("、"));
            }
            for (const [key, value] of Object.entries(body)) {
                if (key === "names") {
                    if (!Array.isArray(value) || !value.length || value.some(name => typeof name !== "string" || !name.trim() || name.length > 30 || /[()]/.test(name)))
                        throw new AgentInputError("names 必须为非空来源名称数组，每项 1–30 个字符，不能含英文小括号");
                }
                else if (key === "source_ids") {
                    if (!Array.isArray(value) || !value.length || value.length > 200 || value.some(id => !Number.isSafeInteger(id) || id <= 0))
                        throw new AgentInputError("source_ids 必须是 1–200 个正整数的数组");
                }
                else if (key === "passwords") {
                    if (!Array.isArray(value) || value.some(p => !Number.isSafeInteger(p?.source_id) || p.source_id <= 0 ||
                        typeof p.password !== "string" || p.password.trim().length > 20 || Object.keys(p).length !== 2))
                        throw new AgentInputError("passwords 每项只含正整数 source_id 和最多 20 字符的 password；空字符串清除密码");
                }
                else if (typeof value !== "boolean") {
                    throw new AgentInputError(key + " 必须为 true 或 false");
                }
            }
            return compact({ survey_id: requiredId(values.survey_id), ...body, dry_run: flag(values.validateOnly) });
        },
        previewArgs: args => Array.isArray(args.passwords)
            ? { ...args, passwords: args.passwords.map(entry => ({ source_id: entry.source_id, password: "****" })) }
            : args,
    };
}
export const AGENT_COMMAND_BINDINGS = Object.freeze([
    {
        command: "agent.capabilities",
        operation: "capabilities_get",
        afterResult: async (envelope) => {
            const data = envelope.data;
            const token = data?.token;
            if (!Array.isArray(token?.scopes) || !token.scopes.every(scope => typeof scope === "string"))
                return envelope;
            return { ...envelope, data: { ...data, token: { ...token, scope_names: token.scopes.map(scopeName) } } };
        },
        params: { path: [], query: ["qtypes", "guide"], body: [] },
        sources: { qtypes: "--qtypes", guide: "--guide" },
        idempotencyKey: false,
        buildArgs: (values) => compact({
            qtypes: optionalString(values.qtypes, "--qtypes"),
            guide: optionalString(values.guide, "--guide"),
        }),
    },
    {
        command: "agent.survey.create",
        operation: "survey_create",
        params: { path: [], query: [], body: ["survey", "questions", "dry_run"] },
        sources: { survey: "--file", questions: "--file", dry_run: "--validate-only" },
        idempotencyKey: true,
        buildArgs: (values) => ({
            ...readSurveyRequestFile(values.file),
            ...(values.validateOnly === true ? { dry_run: true } : {}),
        }),
    },
    {
        command: "agent.survey.copy",
        operation: "survey_copy",
        params: { path: ["survey_id"], query: [], body: ["title", "target_account", "copy_settings", "copy_workflow", "dry_run"] },
        sources: {
            survey_id: "<survey_id>", title: "--title", target_account: "--target-account", copy_settings: "--copy-settings",
            copy_workflow: "--copy-workflow", dry_run: "--validate-only",
        },
        idempotencyKey: true,
        buildArgs: (values) => compact({
            survey_id: requiredId(values.survey_id),
            title: optionalString(values.title, "--title"),
            target_account: optionalString(values.targetAccount, "--target-account"),
            copy_settings: flag(values.copySettings),
            // --copy-workflow / --no-copy-workflow; neither leaves the API default.
            copy_workflow: typeof values.copyWorkflow === "boolean" ? values.copyWorkflow : undefined,
            dry_run: values.validateOnly === true ? true : undefined,
        }),
    },
    {
        command: "agent.survey.publish",
        operation: "survey_publish",
        params: { path: ["survey_id"], query: [], body: ["confirm_token"] },
        sources: { survey_id: "<survey_id>", confirm_token: "--confirm-token" },
        idempotencyKey: false,
        buildArgs: (values) => compact({
            survey_id: requiredId(values.survey_id),
            confirm_token: optionalConfirmToken(values.confirmToken),
        }),
    },
    {
        command: "agent.survey.list",
        operation: "survey_list",
        afterResult: surveyListDisplay,
        params: {
            path: [],
            query: ["keyword", "survey_id", "type", "status", "review_status", "owner", "folder", "starred", "time_field", "from", "to", "sort", "page", "page_size"],
            body: [],
        },
        sources: {
            keyword: "--keyword", survey_id: "--survey-id", type: "--type", status: "--status", review_status: "--review-status",
            owner: "--owner", folder: "--folder", starred: "--starred", time_field: "--time-field", from: "--from", to: "--to",
            sort: "--sort", page: "--page", page_size: "--page-size",
        },
        idempotencyKey: false,
        buildArgs: (values) => compact({
            keyword: optionalString(values.keyword, "--keyword"),
            survey_id: optionalString(values.surveyId, "--survey-id"),
            type: optionalString(values.type, "--type"),
            status: optionalString(values.status, "--status"),
            review_status: optionalString(values.reviewStatus, "--review-status"),
            owner: optionalString(values.owner, "--owner"),
            folder: optionalString(values.folder, "--folder"),
            starred: flag(values.starred),
            time_field: optionalString(values.timeField, "--time-field"),
            from: optionalString(values.from, "--from"),
            to: optionalString(values.to, "--to"),
            sort: optionalString(values.sort, "--sort"),
            page: optionalString(values.page, "--page"),
            page_size: optionalString(values.pageSize, "--page-size"),
        }),
    },
    {
        command: "agent.survey.get",
        operation: "survey_get",
        params: { path: ["survey_id"], query: ["response_format"], body: [] },
        sources: { survey_id: "<survey_id>", response_format: "--detailed" },
        idempotencyKey: false,
        buildArgs: (values) => compact({
            survey_id: requiredId(values.survey_id),
            response_format: values.detailed === true ? "detailed" : undefined,
        }),
    },
    {
        command: "agent.survey.content.get",
        operation: "survey_content_get",
        params: { path: ["survey_id"], query: ["format", "questions", "language", "include_page_html", "include_js_code"], body: [] },
        sources: { survey_id: "<survey_id>", format: "--content-format", questions: "--questions", language: "--language", include_page_html: "--include-page-html", include_js_code: "--include-js-code" },
        idempotencyKey: false,
        buildArgs: (values) => {
            const format = optionalString(values.contentFormat, "--content-format");
            if (format?.trim().toLowerCase() === "create" && values.questions !== undefined) {
                throw new AgentInputError("--content-format create 只支持整卷，不能与 --questions 同用；按题读取请使用 full 或 text");
            }
            if ((values.includePageHtml || values.includeJsCode) && format !== "full") {
                throw new AgentInputError("--include-page-html 和 --include-js-code 只能与 --content-format full 一起用");
            }
            return compact({ survey_id: requiredId(values.survey_id), format,
                questions: optionalString(values.questions, "--questions"), language: optionalString(values.language, "--language"),
                include_page_html: flag(values.includePageHtml), include_js_code: flag(values.includeJsCode) });
        },
    },
    {
        command: "agent.survey.content.edit",
        operation: "survey_content_edit",
        params: { path: ["survey_id"], query: [], body: ["if_match", "operations", "dry_run", "language"] },
        sources: { survey_id: "<survey_id>", if_match: "--if-match", operations: "--file", dry_run: "--validate-only", language: "--language" },
        idempotencyKey: false,
        buildArgs: (values) => compact({
            survey_id: requiredId(values.survey_id),
            if_match: requiredString(values.ifMatch, "--if-match", "最近一次建卷、复制、修改或 survey content get --content-format full 回包的 data.editing.version"),
            operations: readContentOperationsFile(values.file),
            dry_run: values.validateOnly === true ? true : undefined,
            language: optionalString(values.language, "--language"),
        }),
    },
    {
        command: "agent.survey.content.restore",
        operation: "survey_content_restore",
        params: { path: ["survey_id"], query: [], body: ["if_match", "version", "dry_run"] },
        sources: { survey_id: "<survey_id>", if_match: "--if-match", version: "--history-version", dry_run: "--validate-only" },
        idempotencyKey: false,
        buildArgs: (values) => compact({
            survey_id: requiredId(values.survey_id),
            if_match: requiredString(values.ifMatch, "--if-match", "survey content get --content-format full 回包的 data.editing.version"),
            version: requiredPositiveInt(values.historyVersion, "--history-version", "用 survey content history <survey_id> 列出的 version，或修改回包的 data.history_version"),
            dry_run: values.validateOnly === true ? true : undefined,
        }),
    },
    {
        command: "agent.survey.content.history",
        operation: "survey_content_history",
        params: { path: ["survey_id"], query: ["before_version", "page_size"], body: [] },
        sources: { survey_id: "<survey_id>", before_version: "--before-version", page_size: "--page-size" },
        idempotencyKey: false,
        buildArgs: (values) => compact({
            survey_id: requiredId(values.survey_id),
            before_version: optionalString(values.beforeVersion, "--before-version"),
            page_size: optionalString(values.pageSize, "--page-size"),
        }),
    },
    {
        command: "agent.survey.settings.get",
        operation: "survey_settings_get",
        afterResult: appearanceDisplay,
        params: { path: ["survey_id"], query: ["sections"], body: [] },
        sources: { survey_id: "<survey_id>", sections: "--sections" },
        idempotencyKey: false,
        buildArgs: (values) => {
            const sections = optionalString(values.sections, "--sections");
            if (!sections || !sections.trim()) {
                throw new AgentInputError(`必须用 --sections 指定要读取的块（逗号分隔），如 --sections time,share_query。只写和问题相关的块，可选：${SETTINGS_READ_BLOCKS.join("、")}`);
            }
            return { survey_id: requiredId(values.survey_id), sections: sections.trim() };
        },
    },
    {
        command: "agent.survey.settings.update",
        operation: "survey_settings_update",
        params: { path: ["survey_id"], query: [], body: [...SETTINGS_BLOCKS, "if_match", "dry_run", "confirm_token"] },
        sources: {
            survey_id: "<survey_id>",
            ...Object.fromEntries([...SETTINGS_BLOCKS, "if_match"].map((name) => [name, "--file"])),
            dry_run: "--validate-only",
            confirm_token: "--confirm-token",
        },
        idempotencyKey: false,
        buildArgs: (values) => {
            const surveyId = requiredId(values.survey_id);
            return {
                ...readSettingsRequestFile(values.file, surveyId),
                survey_id: surveyId,
                ...(values.confirmToken !== undefined ? { confirm_token: optionalConfirmToken(values.confirmToken) } : {}),
                ...(values.validateOnly === true ? { dry_run: true } : {}),
            };
        },
    },
    {
        command: "agent.survey.pause",
        operation: "survey_pause",
        params: { path: ["survey_id"], query: [], body: ["if_match"] },
        sources: { survey_id: "<survey_id>", if_match: "--if-match" },
        idempotencyKey: false,
        buildArgs: (values) => compact({
            survey_id: requiredId(values.survey_id),
            if_match: optionalString(values.ifMatch, "--if-match"),
        }),
    },
    {
        command: "agent.survey.delete",
        operation: "survey_delete",
        params: { path: ["survey_id"], query: [], body: ["if_match", "confirm_token", "dry_run"] },
        sources: { survey_id: "<survey_id>", if_match: "--if-match", confirm_token: "--confirm-token", dry_run: "--validate-only" },
        idempotencyKey: false,
        browserConfirmation: true,
        buildArgs: (values) => {
            const ifMatch = optionalString(values.ifMatch, "--if-match");
            const confirmToken = optionalString(values.confirmToken, "--confirm-token");
            if (confirmToken !== undefined) {
                if (!confirmToken.trim())
                    throw new AgentInputError("--confirm-token 不能为空：写预演回包的 data.confirm_token，或去掉它让命令自动预演");
                if (values.validateOnly === true)
                    throw new AgentInputError("--confirm-token 只用于正式删除，不能与 --validate-only 一起用");
                if (!ifMatch || !ifMatch.trim())
                    throw new AgentInputError("带 --confirm-token 时必须同时带 --if-match：同一次预演回包的 data.if_match");
            }
            return compact({
                survey_id: requiredId(values.survey_id),
                if_match: ifMatch,
                confirm_token: confirmToken?.trim(),
                dry_run: values.validateOnly === true ? true : undefined,
            });
        },
    },
    {
        command: "agent.survey.analysis.prepare",
        operation: "survey_analysis_prepare",
        afterResult: (envelope, _, manifest, options) => analysisFilesDisplay(envelope, {}, manifest, options),
        params: { path: ["survey_id"], query: [], body: ["mode", "refresh", "include"] },
        sources: { survey_id: "<survey_id>", mode: "--mode", refresh: "--refresh", include: "--include" },
        idempotencyKey: false,
        buildArgs: (values) => compact({
            survey_id: requiredId(values.survey_id),
            mode: optionalString(values.mode, "--mode"),
            refresh: flag(values.refresh),
            include: optionalString(values.include, "--include"),
        }),
    },
    {
        command: "agent.survey.analysis.get",
        operation: "survey_analysis_get",
        afterResult: analysisFilesDisplay,
        params: { path: ["survey_id"], query: ["task_id", "include", "q_offset", "q_limit"], body: [] },
        sources: { survey_id: "<survey_id>", task_id: "--task-id", include: "--include", q_offset: "--q-offset", q_limit: "--q-limit" },
        idempotencyKey: false,
        buildArgs: (values) => {
            const include = optionalString(values.include, "--include");
            if (values.downloadDir !== undefined) {
                if (!optionalString(values.downloadDir, "--download-dir")?.trim())
                    throw new AgentInputError("--download-dir 不能为空");
                if (include !== undefined && !include.split(",").some(k => k.trim() === "files")) {
                    throw new AgentInputError("下载文件时 --include 必须包含 files");
                }
            }
            return compact({
                survey_id: requiredId(values.survey_id),
                task_id: optionalString(values.taskId, "--task-id"), include,
                q_offset: optionalString(values.qOffset, "--q-offset"),
                q_limit: optionalString(values.qLimit, "--q-limit"),
            });
        },
    },
    {
        command: "agent.homepage.create",
        operation: "ai_homepage_create",
        params: { path: [], query: [], body: ["html_content", "title", "page_type"] },
        sources: { html_content: "--file", title: "--title", page_type: "--page-type" },
        idempotencyKey: true,
        buildArgs: (values) => compact({
            html_content: readHtmlFile(values.file),
            title: optionalString(values.title, "--title"),
            page_type: optionalString(values.pageType, "--page-type"),
        }),
        previewArgs: htmlPreview,
    },
    {
        command: "agent.homepage.get",
        operation: "ai_homepage_get",
        afterResult: homepageDisplay,
        params: { path: ["survey_id"], query: ["include_html", "version_id"], body: [] },
        sources: { survey_id: "<survey_id>", include_html: "--no-html", version_id: "--version-id" },
        idempotencyKey: false,
        buildArgs: (values) => compact({
            survey_id: requiredId(values.survey_id),
            include_html: values.html === false ? false : undefined,
            version_id: optionalString(values.versionId, "--version-id"),
        }),
    },
    {
        command: "agent.homepage.update",
        operation: "ai_homepage_update",
        params: { path: ["survey_id"], query: [], body: ["html_content", "title", "if_match"] },
        sources: { survey_id: "<survey_id>", html_content: "--file", title: "--title", if_match: "--if-match" },
        idempotencyKey: false,
        buildArgs: (values) => compact({
            survey_id: requiredId(values.survey_id),
            html_content: readHtmlFile(values.file),
            title: optionalString(values.title, "--title"),
            if_match: requiredString(values.ifMatch, "--if-match", "homepage get（可带 --no-html）、创建或上次修改回包的 data.if_match"),
        }),
        previewArgs: htmlPreview,
    },
    {
        command: "agent.homepage.publish",
        operation: "ai_homepage_publish",
        params: { path: ["survey_id"], query: [], body: ["html_content", "title", "version_id", "if_match", "confirm_token"] },
        sources: {
            survey_id: "<survey_id>", html_content: "--file", title: "--title", version_id: "--version-id", if_match: "--if-match",
            confirm_token: "--confirm-token",
        },
        idempotencyKey: false,
        buildArgs: (values) => {
            const file = optionalString(values.file, "--file");
            const versionId = optionalString(values.versionId, "--version-id");
            if (file !== undefined && versionId !== undefined)
                throw new AgentInputError("--file 与 --version-id 只能写一个：发布新页面用 --file，把历史版本放到线上用 --version-id");
            if (file === undefined && optionalString(values.title, "--title") !== undefined)
                throw new AgentInputError("--title 只能与 --file 一起用（发布新页面时改标题）");
            return compact({
                survey_id: requiredId(values.survey_id),
                html_content: file === undefined ? undefined : readHtmlFile(file),
                title: optionalString(values.title, "--title"),
                version_id: versionId,
                if_match: file === undefined
                    ? optionalString(values.ifMatch, "--if-match")
                    : requiredString(values.ifMatch, "--if-match", "带 --file 发布新页面时必填：homepage get（可带 --no-html）回包的 data.if_match"),
                confirm_token: optionalConfirmToken(values.confirmToken),
            });
        },
        previewArgs: htmlPreview,
    },
    {
        command: "agent.homepage.versions",
        operation: "ai_homepage_versions",
        afterResult: homepageVersionsDisplay,
        params: { path: ["survey_id"], query: [], body: [] },
        sources: { survey_id: "<survey_id>" },
        idempotencyKey: false,
        buildArgs: (values) => ({ survey_id: requiredId(values.survey_id) }),
    },
    {
        command: "agent.points.get",
        operation: "ai_points_get",
        params: { path: [], query: [], body: [] },
        sources: {},
        idempotencyKey: false,
        buildArgs: () => ({}),
    },
    {
        command: "agent.points.transactions",
        operation: "ai_points_transaction_list",
        afterResult: transactionDisplay,
        params: {
            path: [],
            query: ["period", "from", "to", "username", "survey_id", "feature", "keyword", "kind", "source", "view", "page", "page_size"],
            body: [],
        },
        sources: {
            period: "--period", from: "--from", to: "--to", username: "--username", survey_id: "--survey-id", feature: "--feature",
            keyword: "--keyword", kind: "--kind", source: "--source", view: "--view", page: "--page", page_size: "--page-size",
        },
        idempotencyKey: false,
        buildArgs: (values) => compact({
            period: optionalString(values.period, "--period"),
            from: optionalString(values.from, "--from"),
            to: optionalString(values.to, "--to"),
            username: optionalString(values.username, "--username"),
            survey_id: optionalString(values.surveyId, "--survey-id"),
            feature: optionalString(values.feature, "--feature"),
            keyword: optionalString(values.keyword, "--keyword"),
            kind: optionalString(values.kind, "--kind"),
            source: optionalString(values.source, "--source"),
            view: optionalString(values.view, "--view"),
            page: optionalString(values.page, "--page"),
            page_size: optionalString(values.pageSize, "--page-size"),
        }),
    },
    {
        command: "agent.points.usage",
        operation: "ai_points_usage_summary",
        afterResult: usageDisplay,
        params: {
            path: [],
            query: ["group_by", "period", "from", "to", "username", "survey_id", "feature", "source", "view", "limit"],
            body: [],
        },
        sources: {
            group_by: "--group-by", period: "--period", from: "--from", to: "--to", username: "--username", survey_id: "--survey-id",
            feature: "--feature", source: "--source", view: "--view", limit: "--limit",
        },
        idempotencyKey: false,
        buildArgs: (values) => compact({
            group_by: optionalString(values.groupBy, "--group-by"),
            period: optionalString(values.period, "--period"),
            from: optionalString(values.from, "--from"),
            to: optionalString(values.to, "--to"),
            username: optionalString(values.username, "--username"),
            survey_id: optionalString(values.surveyId, "--survey-id"),
            feature: optionalString(values.feature, "--feature"),
            source: optionalString(values.source, "--source"),
            view: optionalString(values.view, "--view"),
            limit: optionalString(values.limit, "--limit"),
        }),
    },
    {
        command: "agent.asset.upload",
        operation: "asset_upload",
        params: { path: [], query: [], body: ["file_name", "content_type", "size", "purpose", "survey_id", "experiment_type", "scene"] },
        sources: {
            file_name: "<file>", content_type: "<file>", size: "<file>", purpose: "--purpose", survey_id: "--survey-id",
            experiment_type: "--experiment-type", scene: "--scene",
        },
        idempotencyKey: true,
        buildArgs: (values) => {
            const request = { ...assetUploadRequest(values), scene: optionalString(values.scene, "--scene") };
            const file = inspectAssetFile(values.file, values.purpose, request.scene);
            values[preparedAsset] = file;
            return assetUploadArgs(file, request);
        },
        previewArgs: assetUploadPreview,
        afterResult: (envelope, values, manifest, options) => {
            const file = values[preparedAsset];
            if (!file)
                throw new AgentInputError("缺少上传前已检查的文件");
            return finishAssetUpload(envelope, file, manifest, options);
        },
    },
    {
        command: "agent.asset.complete",
        operation: "asset_upload_complete",
        params: { path: ["upload_id"], query: [], body: [] },
        sources: { upload_id: "<upload_id>" },
        idempotencyKey: true,
        buildArgs: (values) => ({ upload_id: requiredString(values.upload_id, "<upload_id>", "asset upload 回包的 data.upload.upload_id") }),
    },
    {
        command: "agent.asset.get",
        operation: "asset_get",
        params: { path: ["asset_id"], query: [], body: [] },
        sources: { asset_id: "<asset_id>" },
        idempotencyKey: false,
        buildArgs: (values) => ({ asset_id: requiredString(values.asset_id, "<asset_id>", "asset upload、asset gallery 或 asset media 回包里的 asset_id") }),
    },
    {
        command: "agent.asset.gallery",
        operation: "gallery_image_list",
        params: { path: [], query: ["before", "page_size"], body: [] },
        sources: { before: "--before", page_size: "--page-size" },
        idempotencyKey: false,
        buildArgs: (values) => compact({
            before: optionalString(values.before, "--before"),
            page_size: optionalString(values.pageSize, "--page-size"),
        }),
    },
    {
        command: "agent.asset.media",
        operation: "media_library_list",
        params: { path: [], query: ["kind", "before", "page_size"], body: [] },
        sources: { kind: "--kind", before: "--before", page_size: "--page-size" },
        idempotencyKey: false,
        buildArgs: (values) => compact({
            kind: optionalString(values.kind, "--kind"),
            before: optionalString(values.before, "--before"),
            page_size: optionalString(values.pageSize, "--page-size"),
        }),
    },
    {
        command: "agent.asset.import",
        operation: "asset_import_url",
        params: { path: [], query: [], body: ["url", "name"] },
        sources: { url: "<url>", name: "--name" },
        idempotencyKey: true,
        buildArgs: (values) => compact({
            url: requiredString(values.url, "<url>", "图片的公网 https 网址"),
            name: optionalString(values.name, "--name"),
        }),
        // Download URLs may carry a temporary signature. Only the API needs the original.
        previewArgs: args => ({ ...args, url: "<图片下载链接>" }),
    },
    {
        command: "agent.company.settings.get",
        operation: "company_settings_get",
        params: { path: [], query: [], body: [] },
        sources: {},
        idempotencyKey: false,
        buildArgs: () => ({}),
    },
    {
        command: "agent.company.settings.update",
        operation: "company_settings_update",
        params: { path: [], query: [], body: [...COMPANY_SETTINGS_BLOCKS, "if_match", "dry_run"] },
        sources: {
            ...Object.fromEntries(COMPANY_SETTINGS_BLOCKS.map((name) => [name, "--file"])),
            if_match: "--if-match",
            dry_run: "--validate-only",
        },
        idempotencyKey: false,
        buildArgs: (values) => compact({
            ...readCompanySettingsFile(values.file),
            if_match: optionalString(values.ifMatch, "--if-match")?.trim() || undefined,
            dry_run: values.validateOnly === true ? true : undefined,
        }),
    },
    {
        command: "agent.survey.logic.get",
        operation: "survey_logic_get",
        params: { path: ["survey_id"], query: [], body: [] },
        sources: { survey_id: "<survey_id>" },
        idempotencyKey: false,
        buildArgs: (values) => ({ survey_id: requiredId(values.survey_id) }),
    },
    {
        command: "agent.survey.logic.set",
        operation: "survey_logic_set",
        params: { path: ["survey_id"], query: [], body: ["logic", "if_match", "dry_run"] },
        sources: { survey_id: "<survey_id>", logic: "--file", if_match: "--if-match", dry_run: "--validate-only" },
        idempotencyKey: false,
        buildArgs: (values) => {
            const file = requiredString(values.file, "--file", "包含 logic { ... }; 的 DSL 文件");
            let logic;
            try {
                logic = readFileSync(file, "utf8").replace(/^\uFEFF/, "");
            }
            catch {
                throw new AgentInputError(`无法读取逻辑文件：${file}`);
            }
            if (!logic.trim() || logic.length > 20000)
                throw new AgentInputError("逻辑文件不能为空或超过 20000 字符");
            return compact({ survey_id: requiredId(values.survey_id), logic,
                if_match: requiredString(values.ifMatch, "--if-match", "survey logic get 返回的 version"), dry_run: flag(values.validateOnly) });
        },
    },
    {
        command: "agent.survey.source.list",
        operation: "survey_source_list",
        params: { path: ["survey_id"], query: ["page", "page_size"], body: [] },
        sources: { survey_id: "<survey_id>", page: "--page", page_size: "--page-size" },
        idempotencyKey: false,
        buildArgs: values => compact({ survey_id: requiredId(values.survey_id), page: optionalString(values.page, "--page"),
            page_size: optionalString(values.pageSize, "--page-size") }),
    },
    sourceWrite("create", ["names"]),
    sourceWrite("delete", ["source_ids"]),
    sourceWrite("handler-set", ["view_stat", "view_summary", "modify_answer", "modify_remarks"]),
    sourceWrite("password-set", ["passwords", "generate", "view_stat", "view_summary", "modify_answer", "modify_remarks"]),
    sourceWrite("features-set", ["only_from_source_link", "source_name_in_title"]),
    {
        command: "agent.survey.predefine-params.get",
        operation: "survey_predefine_params_get",
        params: { path: ["survey_id"], query: [], body: [] },
        sources: { survey_id: "<survey_id>" },
        idempotencyKey: false,
        buildArgs: values => ({ survey_id: requiredId(values.survey_id) }),
    },
    {
        command: "agent.survey.quota.get",
        operation: "survey_quota_get",
        params: { path: ["survey_id"], query: [], body: [] },
        sources: { survey_id: "<survey_id>" },
        idempotencyKey: false,
        buildArgs: (values) => ({ survey_id: requiredId(values.survey_id) }),
    },
    {
        command: "agent.survey.quota.set",
        operation: "survey_quota_set",
        params: { path: ["survey_id"], query: [], body: ["if_match", "dry_run", "quotas"] },
        sources: { survey_id: "<survey_id>", if_match: "--if-match", dry_run: "--validate-only", quotas: "--file" },
        idempotencyKey: false,
        buildArgs: (values) => {
            const { quotas } = readJsonObjectFile(values.file, "配额", "{\"quotas\":[...]}");
            if (!Array.isArray(quotas))
                throw new AgentInputError("--file 必须包含 quotas 数组");
            return compact({ survey_id: requiredId(values.survey_id), quotas,
                if_match: requiredString(values.ifMatch, "--if-match", "survey quota get 返回的 version"), dry_run: flag(values.validateOnly) });
        },
    },
    {
        command: "agent.survey.report.get",
        operation: "survey_report_get",
        params: { path: ["survey_id"], query: ["kind", "topic", "x_questions", "group_by", "y_questions", "exclude_empty", "include_jump"], body: [] },
        sources: { survey_id: "<survey_id>", kind: "--kind", topic: "--topic", x_questions: "--x-questions", group_by: "--group-by", y_questions: "--y-questions", exclude_empty: "--exclude-empty", include_jump: "--include-jump" },
        idempotencyKey: false,
        buildArgs: (values) => compact({ survey_id: requiredId(values.survey_id), kind: requiredString(values.kind, "--kind", "statistics 或 cross"),
            topic: optionalString(values.topic, "--topic"), x_questions: optionalString(values.xQuestions, "--x-questions"),
            group_by: optionalString(values.groupBy, "--group-by"), y_questions: optionalString(values.yQuestions, "--y-questions"),
            exclude_empty: flag(values.excludeEmpty), include_jump: flag(values.includeJump) }),
    },
    {
        command: "agent.response.import",
        operation: "survey_responses_import",
        params: { path: [], query: [], body: ["survey_id", "survey", "dry_run", "url"] },
        sources: { survey_id: "--survey-id", survey: "--title", dry_run: "--validate-only", url: "--url" },
        idempotencyKey: false,
        buildArgs: (values) => {
            const url = optionalString(values.url, "--url")?.trim();
            const file = optionalString(values.file, "<file>")?.trim();
            const surveyId = optionalString(values.surveyId, "--survey-id")?.trim();
            const title = optionalString(values.title, "--title")?.trim();
            const type = optionalString(values.type, "--type");
            const language = optionalString(values.language, "--language")?.trim();
            const introduction = optionalString(values.introduction, "--introduction");
            if (Boolean(url) === Boolean(file))
                throw new AgentInputError("本地文件与 --url 必须二选一");
            if (url)
                validateImportUrl(url);
            if (surveyId ? [title, type, language, introduction].some(v => v !== undefined) : !title) {
                throw new AgentInputError("--survey-id 与新建问卷的 --title、--type、--language、--introduction 二选一");
            }
            if (language === "")
                throw new AgentInputError("--language 不能为空");
            if (introduction !== undefined && introduction.length > 2000)
                throw new AgentInputError("--introduction 不能超过 2000 个字符");
            if (type && !["survey", "form"].includes(type))
                throw new AgentInputError("--type 只能是 survey 或 form");
            if (file)
                inspectAssetFile(file, undefined, "survey_responses_import");
            return compact({ survey_id: surveyId, survey: surveyId ? undefined : compact({ title, type, language, introduction }), dry_run: flag(values.validateOnly),
                url: url ?? "<asset_upload_complete 返回的下载链接>" });
        },
        previewArgs: (args) => args.url === undefined ? args : { ...args, url: "<带签名的答卷下载链接>" },
        prepareRequest: async (args, values, manifest, options) => {
            if (!values.file)
                return args;
            const upload = await uploadAssetFile(values.file, { scene: "survey_responses_import" }, manifest, { ...options, idempotencyKey: randomUUID() });
            if (!upload.ok)
                return upload;
            const url = upload.data?.asset?.url;
            if (typeof url !== "string" || !url)
                throw new AgentInputError("文件上传回包缺少 data.asset.url，未提交导入");
            return { ...args, url };
        },
    },
    {
        command: "agent.response.notes",
        operation: "survey_response_notes_get",
        params: { path: ["survey_id"], query: ["response_indexes", "response_ids"], body: [] },
        sources: { survey_id: "<survey_id>", response_indexes: "--indexes", response_ids: "--ids" },
        idempotencyKey: false,
        buildArgs: (values) => {
            const indexes = optionalString(values.indexes, "--indexes")?.trim();
            const ids = optionalString(values.ids, "--ids")?.trim();
            validateResponseNotesSelection(indexes, ids);
            return compact({ survey_id: requiredId(values.survey_id), response_indexes: indexes, response_ids: ids });
        },
    },
    {
        command: "agent.response.annotate",
        operation: "survey_response_annotate",
        params: { path: ["survey_id"], query: [], body: ["items", "dry_run", "if_match"] },
        sources: { survey_id: "<survey_id>", items: "--file", dry_run: "--validate-only", if_match: "--if-match" },
        idempotencyKey: false,
        buildArgs: (values) => {
            const { items } = readJsonObjectFile(values.file, "备注", "{\"items\":[...]}");
            if (!Array.isArray(items) || !items.length || items.length > 100)
                throw new AgentInputError("items 必须包含 1 到 100 份答卷");
            return compact({ survey_id: requiredId(values.survey_id), items, if_match: optionalString(values.ifMatch, "--if-match"), dry_run: flag(values.validateOnly) });
        },
    },
    {
        command: "agent.image.generate",
        operation: "image_generate",
        params: { path: [], query: [], body: ["action", "prompt", "ratio", "task_id"] },
        sources: { action: "--prompt", prompt: "--prompt", ratio: "--ratio", task_id: "--task-id" },
        idempotencyKey: false,
        buildArgs: (values) => {
            const prompt = optionalString(values.prompt, "--prompt")?.trim();
            const task = optionalString(values.taskId, "--task-id")?.trim();
            const ratio = optionalString(values.ratio, "--ratio")?.trim();
            if (task ? (prompt || ratio) : (!prompt || !ratio))
                throw new AgentInputError("创建请用 --prompt 和 --ratio；查询只用 --task-id");
            return task ? { action: "get", task_id: task } : { action: "create", prompt, ratio };
        },
    },
    {
        command: "agent.user.ai-themes",
        operation: "user_ai_themes_list",
        afterResult: themesDisplay,
        params: { path: [], query: [], body: [] },
        sources: {},
        idempotencyKey: false,
        buildArgs: () => ({}),
    },
]);
export function findAgentCommandBinding(command) {
    return AGENT_COMMAND_BINDINGS.find((binding) => binding.command === command);
}
const RISK_BY_MANIFEST = Object.freeze({
    read: "read",
    write_draft: "write",
    write_outward: "high-risk-write",
    destructive: "high-risk-write",
});
function sameSet(left, right) {
    return left.length === right.length && [...left].sort().join("\u0000") === [...right].sort().join("\u0000");
}
/**
 * Report every disagreement between the manifest, the command bindings, the
 * registered Commander surface and the CLI risk metadata. Empty means aligned.
 */
export function findAgentBindingDrift(manifest, surfaceOf, bindings = AGENT_COMMAND_BINDINGS) {
    const problems = [];
    for (const operation of manifest.operations) {
        const count = bindings.filter((binding) => binding.operation === operation.name).length;
        if (count !== 1)
            problems.push(`${operation.name}: expected exactly one wjx agent command, found ${count}`);
    }
    for (const binding of bindings) {
        const operation = findAgentOperation(manifest, binding.operation);
        if (!operation) {
            problems.push(`${binding.command}: manifest has no operation ${binding.operation}`);
            continue;
        }
        for (const location of ["path", "query", "body"]) {
            if (!sameSet(binding.params[location], operation.params[location])) {
                problems.push(`${binding.command}: params.${location} [${binding.params[location].join(", ")}] != manifest [${operation.params[location].join(", ")}]`);
            }
        }
        const surface = surfaceOf(binding.command);
        if (!surface) {
            problems.push(`${binding.command}: command is not registered`);
            continue;
        }
        const manifestParams = [...operation.params.path, ...operation.params.query, ...operation.params.body];
        for (const param of manifestParams) {
            const source = binding.sources[param];
            if (!source)
                problems.push(`${binding.command}: manifest parameter ${param} has no CLI source`);
            else if (source.startsWith("<") ? !surface.arguments.includes(source.slice(1, -1)) : !surface.options.includes(source)) {
                problems.push(`${binding.command}: source ${source} for ${param} is not registered on the command`);
            }
        }
        for (const param of Object.keys(binding.sources)) {
            if (!manifestParams.includes(param))
                problems.push(`${binding.command}: CLI source for ${param} is not a manifest parameter`);
        }
        const keyed = typeof operation.idempotency === "string" && operation.idempotency.startsWith("key");
        if (binding.idempotencyKey !== keyed)
            problems.push(`${binding.command}: idempotency key support differs from manifest idempotency ${operation.idempotency}`);
        if (surface.options.includes("--idempotency-key") !== binding.idempotencyKey)
            problems.push(`${binding.command}: --idempotency-key registration differs from binding`);
        // The browser flow previews with dry_run to get the token; publish gets it from a CONFIRMATION_REQUIRED reply instead.
        const tokenConfirmed = operation.name === "survey_delete" && operation.params.body.includes("confirm_token") && operation.supports_dry_run === true;
        if ((binding.browserConfirmation === true) !== tokenConfirmed)
            problems.push(`${binding.command}: browserConfirmation differs from manifest confirm_token parameter`);
        const dryRun = operation.supports_dry_run === true;
        if (surface.options.includes("--validate-only") !== dryRun)
            problems.push(`${binding.command}: --validate-only registration differs from supports_dry_run`);
        const expectedRisk = typeof operation.risk === "string" ? RISK_BY_MANIFEST[operation.risk] : undefined;
        const metadata = COMMAND_METADATA[binding.command];
        if (!metadata)
            problems.push(`${binding.command}: missing command metadata`);
        else if (!expectedRisk)
            problems.push(`${binding.command}: unknown manifest risk ${String(operation.risk)}`);
        else if (metadata.risk !== expectedRisk)
            problems.push(`${binding.command}: metadata risk ${metadata.risk} != ${expectedRisk} (manifest ${operation.risk})`);
    }
    return problems;
}
//# sourceMappingURL=bindings.js.map