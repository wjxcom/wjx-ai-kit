import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync, rmdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, extname, join, win32 } from "node:path";
import { Writable } from "node:stream";
import { canonicalizeJsonlQtypes, EXAM_QTYPES, extractJsonlMetadata, getJsonlQuestionTypeCode, hasVoteJsonlQtype, injectDefaultRequir, JSONL_SUPPORTED_QTYPES, inferAtypeFromTitle, NON_QUESTION_QTYPE_SET, parseJsonl, validateExplicitOptionalQuestionsInJsonl } from "wjx-api-sdk";
import { prepareTitledLogicEdit, surveyLogicMatches } from "wjx-api-sdk";
import { removalPlan } from "./rule-removal.js";
import { getCommandMetadata } from "../command-metadata.js";
import { CliError, detectUpgradeRequirement, formatUpgradeHint } from "../errors.js";
import { formatOutput } from "../output.js";
import { renderDryRun } from "../runtime/dry-run.js";
import { assetUploadArgs, assetUploadPreview, finishAssetUpload, inspectAssetFile } from "./asset-upload.js";
import { runBrowserConfirmedWrite } from "./browser-confirmation.js";
import { agentTokenSetup, resolveAgentToken } from "./credentials.js";
import { withPublishGuidance } from "./failures.js";
import { AgentInputError, acceptsIdempotencyKey, buildAgentRequest, executeAgentOperation, getAgentBaseUrl, getAgentTimeoutMs, MAX_AGENT_RETRIES, toDryRunPlan } from "./client.js";
import { AGENT_EXIT_CODES, agentExitCode } from "./envelope.js";
import { findAgentOperation, loadBundledAgentManifest } from "./manifest.js";
import { LEGACY_SETTINGS_SECTIONS, mapLegacySettings } from "./legacy-settings.js";
const CREATE_TYPES = { 1: "survey", 2: "assessment", 3: "vote", 6: "exam", 7: "form", 11: "democratic_review" };
const LIST_TYPES = { ...CREATE_TYPES, 8: "user_system", 9: "teaching_evaluation" };
const EXAM_CHOICE_TYPES = new Set(["考试单选", "考试多选", "考试判断"]);
const STATES = ["", "publish", "pause", "delete"];
function object(value) {
    return value !== null && typeof value === "object" && !Array.isArray(value) ? value : {};
}
function logicQuestion(question) {
    const qtype = String(question.qtype ?? "");
    const code = getJsonlQuestionTypeCode(qtype);
    const items = (titles) => Array.isArray(titles)
        ? titles.map((title, index) => ({ item_index: index + 1, item_title: title })) : undefined;
    // Whole-question display rules only require a real question (numeric type > 2).
    // Some valid Agent types have no OpenAPI number, e.g. 考试简答.
    const isQuestion = JSONL_SUPPORTED_QTYPES.has(qtype) && !NON_QUESTION_QTYPE_SET.has(qtype);
    return {
        q_index: question.index ?? question.q_index,
        q_type: question.q_type ?? question.qType ?? code?.q_type ?? (isQuestion ? 3 : undefined),
        q_subtype: question.q_subtype ?? question.qSubtype ?? code?.q_subtype,
        items: question.items ?? items(question.select),
        item_rows: question.item_rows ?? items(question.rowtitle),
        item_right_rows: question.item_right_rows ?? items(question.right_rowtitle),
        item_columns: question.item_columns ?? items(question.columntitle),
        is_hide: question.hidden === true,
        display_condition: question.display_condition,
    };
}
function examCorrectChoice(value, select, title) {
    const choices = Array.isArray(select) ? select.map((choice) => typeof choice === "string"
        ? choice : typeof object(choice).title === "string" ? String(object(choice).title) : undefined) : [];
    if (typeof value !== "string" || !value.trim() || choices.some((choice) => choice === undefined)) {
        throw new CliError("INPUT_ERROR", `考试题「${String(title ?? "")}」的 correctselect 必须是选项文字或旧模板中的选项编号。`);
    }
    const answer = value.trim();
    if (choices.includes(answer))
        return answer;
    const letter = /^([A-Z]+)$/.exec(answer);
    const numeric = /^([1-9]\d*)$/.exec(answer);
    let index;
    if (letter) {
        index = 0;
        for (const char of letter[1])
            index = index * 26 + char.charCodeAt(0) - 64;
        index -= 1;
    }
    else if (numeric)
        index = Number(answer) - 1;
    if (index !== undefined && Number.isSafeInteger(index) && index >= 0 && index < choices.length) {
        const choice = choices[index];
        const prefix = letter ? new RegExp(`^\\s*${letter[1]}(?:[.、)）:：]\\s*|$)`, "i")
            : new RegExp(`^\\s*${answer}(?:[.、)）:：]\\s*|$)`);
        if (prefix.test(choice))
            return choice;
    }
    throw new CliError("INPUT_ERROR", `考试题「${String(title ?? "")}」的正确选项“${answer}”无法对应题目选项，请写 select 中选项的完整文字。`);
}
function mapExamCorrectAnswers(question) {
    if (!EXAM_CHOICE_TYPES.has(String(question.qtype)) || question.correctselect === undefined)
        return;
    const answers = Array.isArray(question.correctselect) ? question.correctselect : [question.correctselect];
    question.correctselect = answers.map((answer) => examCorrectChoice(answer, question.select, question.title));
}
/** Cross-check an explicit JSONL title after an OpenAPI write. Never replay the update. */
export async function checkAgentSurveyTitle(surveyId, title) {
    const { token } = resolveAgentToken();
    if (!token)
        return;
    const operation = findAgentOperation(loadBundledAgentManifest(), "survey_get");
    const unconfirmed = "未能从智能体 API 核实同一问卷的标题。请稍后重新查询，勿重复提交更新。";
    if (operation?.method !== "GET")
        return unconfirmed;
    try {
        const { envelope } = await executeAgentOperation(operation, { survey_id: surveyId }, {
            baseUrl: getAgentBaseUrl(), token, timeoutMs: Math.min(getAgentTimeoutMs(), 5000), maxRetries: 0,
        });
        // OpenAPI-only users can update a survey without granting their PAT read access.
        if (!envelope.ok && ["INSUFFICIENT_SCOPE", "PERMISSION_DENIED"].includes(envelope.code))
            return;
        const data = object(envelope.data);
        if (!envelope.ok || String(data.survey_id) !== surveyId || typeof data.title !== "string")
            return unconfirmed;
        if (data.title !== title)
            return "OpenAPI 读回成功，但智能体 API 的问卷标题与 --title 不一致。请核对问卷和站点，勿重复提交更新。";
    }
    catch {
        return unconfirmed;
    }
}
/** The same eligibility predicate selects the PAT channel and the OpenAPI migration hint. */
export function legacyReplacement(command, input) {
    const replacement = getCommandMetadata(command).replacedBy;
    if (!replacement)
        return undefined;
    // OpenAPI filters these exact database values. The Agent API either groups
    // them with other results or cannot list them, which would change pagination.
    if (command === "survey.list" &&
        ((input.atype !== undefined && !LIST_TYPES[Number(input.atype)]) || input.status === 4 ||
            input.verify_status === 1 || input.verify_status === 2))
        return undefined;
    if (command === "survey.get" &&
        (input.get_exts === true || input.get_setting === true || input.get_tags === true ||
            input.get_questions === false || input.get_items === false))
        return undefined;
    if (command === "survey.delete" && typeof input.username === "string" && input.username.trim())
        return undefined;
    if (command === "survey.create") {
        const type = input.atype ?? extractJsonlMetadata(String(input.jsonl)).atype;
        if (type !== undefined && !CREATE_TYPES[Number(type)])
            return undefined;
    }
    if (command === "survey.update" && input.jsonl === undefined && (input.removeRules || input.title !== undefined)) {
        return "wjx agent survey content edit";
    }
    if (command === "survey.update" && (!input.dsl || input.jsonl !== undefined || input.title !== undefined ||
        input.atype !== undefined || input.optionalTitles !== undefined || input.allowBreakingChanges === true || input.publish === false))
        return undefined;
    if (command === "survey.delete" && input.completely_delete === true)
        return undefined;
    if (command === "survey.update-settings") {
        const hasField = (group, names) => {
            const value = input[group];
            const patch = object(typeof value === "string" ? JSON.parse(value) : value);
            return names.some(name => Object.hasOwn(patch, name));
        };
        const urlSettings = object(typeof input.sojumpparm_setting === "string"
            ? JSON.parse(input.sojumpparm_setting) : input.sojumpparm_setting);
        if (urlSettings.global_set === true)
            return undefined;
        if (hasField("msg_setting", ["quick_post", "post_url_global"])
            || hasField("after_submit_setting", ["show_scores", "invalid_answer_words"]))
            return undefined;
    }
    if (command === "survey.create-ai-page" && input.creater !== undefined)
        return undefined;
    return command === "survey.status" ? `wjx agent survey ${STATES[Number(input.state)]}` : replacement;
}
function choice(value, names, field) {
    if (value === undefined)
        return undefined;
    const name = names[Number(value)];
    if (!name)
        throw new CliError("INPUT_ERROR", `${field}=${value} 没有对应的智能体 API 取值，请改用 wjx agent，或由主账号使用 ApiKey。`);
    return name;
}
function timestamp(value) {
    if (value === undefined || Number(value) <= 0)
        return undefined;
    const d = new Date(Number(value));
    if (!Number.isFinite(d.getTime()))
        throw new CliError("INPUT_ERROR", "筛选时间超出毫秒时间戳的范围");
    return d.toISOString();
}
function listArgs(i) {
    const time = choice(i.time_type === 0 ? undefined : i.time_type, ["", "published", "created"], "--time_type");
    return {
        page: i.page_index ?? 1, page_size: i.page_size ?? 10, keyword: i.name_like, type: choice(i.atype, LIST_TYPES, "--atype"),
        status: choice(i.status, ["draft", "collecting", "paused", "deleted", "", "blocked,pending_confirmation"], "--status"),
        sort: choice(i.sort ?? 0, ["id_asc", "id_desc", "published_asc", "published_desc", "created_asc", "created_desc"], "--sort"),
        owner: i.creater ?? (i.query_all ? "all" : undefined), folder: i.folder, starred: i.is_xingbiao,
        review_status: choice(i.verify_status, ["", "approved", "pending", "rejected", "realname_required"], "--verify_status"),
        time_field: time, from: time && timestamp(i.begin_time), to: time && timestamp(i.end_time),
    };
}
function createArgs(i) {
    const jsonl = canonicalizeJsonlQtypes(String(i.jsonl));
    const header = extractJsonlMetadata(jsonl);
    const optional = new Set((Array.isArray(i.optionalTitles) ? i.optionalTitles : [])
        .map((title) => title.trim()).filter(Boolean));
    let rows;
    try {
        validateExplicitOptionalQuestionsInJsonl(jsonl, [...optional]);
        rows = parseJsonl(injectDefaultRequir(jsonl));
    }
    catch (error) {
        throw new CliError("INPUT_ERROR", error instanceof Error ? error.message : String(error));
    }
    const questions = rows.filter((r) => r.qtype !== "问卷基础信息");
    const title = i.title ?? header.title;
    const inferred = questions.some((q) => EXAM_QTYPES.has(q.qtype)) ? 6 : hasVoteJsonlQtype(jsonl) ? 3 : inferAtypeFromTitle(String(title)) ?? 1;
    for (const row of rows.filter((q) => q.qtype === "问卷基础信息")) {
        for (const key of Object.keys(row))
            if (!["qtype", "title", "atype", "introduction", "language"].includes(key)) {
                throw new CliError("INPUT_ERROR", `问卷基础信息字段 ${key} 没有对应的智能体 API 字段，请改用 wjx agent survey create，或由主账号使用 ApiKey。`);
            }
    }
    return {
        survey: { title, type: choice(i.atype ?? header.atype ?? inferred, CREATE_TYPES, "--type"), owner: i.creater,
            ...(header.description ? { introduction: header.description } : {}), language: header.language },
        questions: questions.map((row) => {
            const q = { ...row };
            if (EXAM_QTYPES.has(row.qtype)) {
                // The OpenAPI JSONL parser consumes these legacy keys directly. The
                // Agent API accepts only its public schema: score replaces quizscore,
                // while isquiz is an internal persistence marker and is rejected.
                if (q.quizscore !== undefined) {
                    if (q.score !== undefined && String(q.score) !== String(q.quizscore)) {
                        throw new CliError("INPUT_ERROR", `考试题「${String(q.title ?? "")}」的 score 与 quizscore 冲突。`);
                    }
                    if (q.score === undefined)
                        q.score = q.quizscore;
                    delete q.quizscore;
                }
                delete q.isquiz;
                mapExamCorrectAnswers(q);
                if (row.qtype === "考试单项填空" && q.correctselect !== undefined) {
                    const answer = Array.isArray(q.correctselect) && q.correctselect.length === 1 ? q.correctselect[0] : q.correctselect;
                    if (typeof answer !== "string" || !answer.trim()) {
                        throw new CliError("INPUT_ERROR", `考试单项填空「${String(q.title ?? "")}」必须提供唯一的正确答案。`);
                    }
                    if (q.answer !== undefined && q.answer !== answer) {
                        throw new CliError("INPUT_ERROR", `考试单项填空「${String(q.title ?? "")}」的 answer 与 correctselect 冲突。`);
                    }
                    q.answer = answer;
                    delete q.correctselect;
                }
            }
            if (!NON_QUESTION_QTYPE_SET.has(row.qtype)) {
                const title = typeof q.title === "string" ? q.title.trim() : "";
                q.required = !optional.has(title) && q.requir;
                delete q.requir;
            }
            return q;
        }),
    };
}
function legacyError(e) {
    const exit = agentExitCode(e);
    let code = "API_ERROR";
    if (exit === AGENT_EXIT_CODES.writeUnknown)
        code = "API_ERROR";
    else if (e.code === "CONFIRMATION_REQUIRED")
        code = "CONFIRMATION_REQUIRED";
    else if (e.code === "UPGRADE_REQUIRED")
        code = "UPGRADE_REQUIRED";
    else if (exit === AGENT_EXIT_CODES.reauthorize)
        code = "AUTH_ERROR";
    else if (exit === AGENT_EXIT_CODES.fixInput || e.code === "FIELD_NOT_ALLOWED")
        code = "INPUT_ERROR";
    const scopes = code === "AUTH_ERROR" ? e.next_actions?.flatMap((action) => Array.isArray(action.scopes) ? action.scopes : []) : undefined;
    const upgrade = code === "UPGRADE_REQUIRED" ? detectUpgradeRequirement(e.code, e.data) : undefined;
    return new CliError(code, e.message || e.code, { agent_code: e.code, channel: "agent_api", write_state: e.write_state,
        next_actions: e.next_actions, request_id: e.request_id, error_id: e.error_id, errors: e.errors, data: e.data,
        ...(e.code === "CONFIRMATION_REQUIRED" && e.warnings?.length ? { warnings: e.warnings } : {}),
        ...(upgrade ? { upgrade_required: true, min_client_version: upgrade.minClientVersion, upgrade_command: upgrade.command, hint: formatUpgradeHint(upgrade) } : {}),
        ...(scopes?.length ? { missing_scopes: [...new Set(scopes)] } : {}),
        ...(code === "AUTH_ERROR" ? { token_url: agentTokenSetup().url } : {}) });
}
export async function executeLegacyAgent({ command, input, options, token, siteBaseUrl, streams, confirm, canSwitch }) {
    let wrote = false;
    let readOrPreview = false;
    let preserveRequestId = false;
    let preservedRequestId;
    const dry = options.dryRun === true;
    let last, createdId, step;
    const plans = [];
    const manifest = loadBundledAgentManifest();
    const id = String(input.vid ?? "");
    const interactive = options.nonInteractive !== true && streams.stdin.isTTY === true;
    try {
        const client = { baseUrl: getAgentBaseUrl(), token, timeoutMs: getAgentTimeoutMs(), maxRetries: MAX_AGENT_RETRIES };
        const dataOf = (envelope) => {
            last = envelope;
            if (!envelope.ok)
                throw legacyError(envelope);
            return object(envelope.data);
        };
        const call = async (name, args, preview = args) => {
            step = name;
            const op = findAgentOperation(manifest, name);
            if (!op)
                throw new CliError("API_ERROR", `内置清单缺少 ${name}`);
            const opts = { ...client, idempotencyKey: acceptsIdempotencyKey(op) ? dry ? "<auto-generated>" : randomUUID() : undefined };
            if (dry) {
                plans.push(toDryRunPlan(op, buildAgentRequest(op, preview, opts)));
                return {};
            }
            readOrPreview = op.method === "GET" || args.dry_run === true;
            if (name === "survey_delete") {
                const result = await runBrowserConfirmedWrite({ operation: op, execute: opts, args, siteBaseUrl, commandWords: "agent survey delete",
                    confirm: () => confirm({ outward: true }), cancelled: () => new CliError("CONFIRMATION_REQUIRED", "已取消删除"),
                    interactive, input: streams.stdin, output: interactive ? streams.stderr : new Writable({ write(_chunk, _encoding, done) { done(); } }) });
                return dataOf(result.envelope);
            }
            const { envelope } = await executeAgentOperation(op, args, opts);
            const data = dataOf(withPublishGuidance(envelope, name, { baseUrl: siteBaseUrl }));
            if (!readOrPreview)
                wrote = true;
            return data;
        };
        const version = (value, label) => {
            if (dry)
                return `<${label}>`;
            if (typeof value !== "string" || !value)
                throw new CliError("API_ERROR", `智能体 API 未返回 ${label}，不会继续写入`);
            return value;
        };
        const getLogic = async (surveyId) => {
            const state = await call("survey_logic_get", { survey_id: surveyId });
            if (!dry && (state.projection_complete !== true || state.can_set !== true || typeof state.logic !== "string")) {
                throw new CliError("INPUT_ERROR", "当前问卷逻辑不能通过接口修改，请在网页处理后重试。", { issues: state.issues });
            }
            if (!dry && String(state.survey_id ?? "") !== surveyId)
                throw new CliError("API_ERROR", "问卷逻辑读取编号不匹配");
            return state;
        };
        const getLogicVersion = async (surveyId) => version((await getLogic(surveyId)).version, "version");
        const setLogic = async (surveyId, initialVersion) => {
            let ifMatch = initialVersion;
            for (let attempt = 0;; attempt++) {
                const args = { survey_id: surveyId, if_match: ifMatch, logic: object(input.dsl).logic };
                try {
                    const preview = await call("survey_logic_set", { ...args, dry_run: true });
                    if (!dry) {
                        const summary = { changes: preview.changes, impacts: preview.impacts, if_match: ifMatch };
                        if (interactive)
                            streams.stderr.write(`逻辑预演：${JSON.stringify(summary)}\n`);
                        try {
                            await confirm({ afterPreview: true, requireFresh: attempt > 0 });
                        }
                        catch (error) {
                            if (!(error instanceof CliError))
                                throw error;
                            throw new CliError(error.code, error.message, { ...error.details, preview: summary,
                                ...(attempt > 0 ? { version_conflict: true } : {}) });
                        }
                    }
                    return await call("survey_logic_set", args);
                }
                catch (e) {
                    if (!(e instanceof CliError) || e.details?.agent_code !== "SURVEY_CHANGED" || e.details?.write_state === "unknown" || attempt > 0)
                        throw e;
                    if (interactive)
                        streams.stderr.write("问卷版本已变化，将重新读取并预演；新预演须重新确认。\n");
                    ifMatch = await getLogicVersion(surveyId);
                }
            }
        };
        const readRemainingContent = async (content) => {
            // Full format can split a large survey at a question boundary. Only join parts of the same version.
            let part = content;
            const seen = new Set();
            while (part.has_more === true) {
                const range = part.next_questions;
                if (typeof range !== "string" || !/^[1-9]\d*-(?:[1-9]\d*)?$/.test(range) || seen.has(range) || seen.size >= 100
                    || !Array.isArray(content.questions) || !object(content.editing).version) {
                    throw new CliError("API_ERROR", "问卷内容分页或版本信息不完整，无法读取整卷。");
                }
                seen.add(range);
                part = await call("survey_content_get", { survey_id: id, format: "full", questions: range });
                if (!Array.isArray(part.questions) || String(part.survey_id) !== id ||
                    object(part.editing).version !== object(content.editing).version) {
                    throw new CliError("API_ERROR", "问卷内容分页读取期间编号或版本有变化，请重新查询。");
                }
                content.questions.push(...part.questions);
            }
            if (seen.size) {
                content.has_more = false;
                delete content.next_questions;
                delete content.range;
            }
        };
        const draftId = (data) => version(data.survey_id == null ? undefined : String(data.survey_id), "survey_id");
        const confirmWrite = async (outward = false) => { if (!dry)
            await confirm({ outward }); };
        let data;
        switch (command) {
            case "survey.list":
                data = await call("survey_list", listArgs(input));
                break;
            case "survey.get": {
                const survey = await call("survey_get", { survey_id: id, response_format: "detailed" });
                const full = input.get_page_cut === true || input.showtitle === true;
                const content = await call("survey_content_get", { survey_id: id, format: full ? "full" : "create" });
                if (full && !dry) {
                    if ([survey, content].some(value => value.survey_id != null && String(value.survey_id) !== id))
                        throw new CliError("API_ERROR", "问卷基本信息与完整内容的编号不匹配。");
                    if (input.showtitle === true && typeof (object(content.survey).title ?? survey.title) !== "string")
                        throw new CliError("API_ERROR", "未读到问卷标题，无法满足 --showtitle。");
                    if (input.get_page_cut === true && !Array.isArray(content.questions))
                        throw new CliError("API_ERROR", "未读到完整题目结构，无法确认分页和段落说明。");
                    await readRemainingContent(content);
                }
                data = { survey, content, ...(input.showtitle === true ? { title: object(content.survey).title ?? survey.title } : {}) };
                break;
            }
            case "response.count": {
                const s = await call("survey_get", { survey_id: id });
                data = { response_count: s.response_count, response_total: s.response_total };
                break;
            }
            case "survey.create":
                await confirmWrite(!interactive && input.dsl !== undefined);
                data = await call("survey_create", createArgs(input));
                if (input.dsl || input.publish)
                    createdId = draftId(data);
                if (input.dsl) {
                    step = "survey_logic_set";
                    const logic = await setLogic(createdId, version(object(data.editing).version, "version"));
                    const editing = object(logic.editing);
                    const updatedVersion = version(editing.version ?? logic.version, "editing.version");
                    data = { ...data, editing: { ...object(data.editing), ...editing, version: updatedVersion } };
                }
                if (input.publish)
                    data = { ...data, ...await call("survey_publish", { survey_id: createdId }) };
                break;
            case "survey.update": {
                if (input.removeRules || input.title !== undefined) {
                    const logic = object(input.dsl).logic;
                    const statements = input.removeRules;
                    let operations;
                    try {
                        operations = statements ? removalPlan(statements).operations : prepareTitledLogicEdit(logic, input.title);
                    }
                    catch (err) {
                        throw new CliError("INPUT_ERROR", err instanceof Error ? err.message : String(err));
                    }
                    const before = await getLogic(id);
                    const plan = statements ? removalPlan(statements, dry ? undefined : before) : undefined;
                    const ifMatch = version(before.version, "version");
                    const args = { survey_id: id, if_match: ifMatch, operations };
                    const preview = await call("survey_content_edit", { ...args, dry_run: true });
                    if (!dry && String(preview.survey_id ?? "") !== id)
                        throw new CliError("API_ERROR", "编辑预演返回的问卷编号不匹配，已停止修改");
                    const previewVersion = object(preview.editing).version ?? preview.version;
                    if (!dry && (typeof previewVersion !== "string" || previewVersion !== ifMatch))
                        throw new CliError("API_ERROR", "编辑预演版本与读取版本不一致，已停止修改");
                    if (!dry) {
                        if (interactive)
                            streams.stderr.write(`编辑预演：${JSON.stringify({ changes: preview.changes, impacts: preview.impacts })}\n`);
                        await confirm({ afterPreview: true });
                    }
                    data = await call("survey_content_edit", args);
                    const writeId = last?.request_id;
                    try {
                        if (!dry && String(data.survey_id ?? "") !== id)
                            throw new CliError("API_ERROR", "编辑回包的问卷编号不匹配");
                        preserveRequestId = true;
                        preservedRequestId = writeId;
                        const after = await getLogic(id);
                        const savedVersion = object(data.editing).version ?? data.version;
                        if (!dry && (typeof savedVersion !== "string" || savedVersion !== after.version))
                            throw new CliError("API_ERROR", "编辑回包版本与问卷逻辑读回版本不一致");
                        let questions;
                        if (!dry && !plan && operations.some(operation => {
                            const set = object(operation.set);
                            return operation.op === "update" && (set.hidden === true || set.display_condition === null);
                        })) {
                            const content = await call("survey_content_get", { survey_id: id, format: "full" });
                            if (String(content.survey_id ?? "") !== id)
                                throw new CliError("API_ERROR", "题目内容读回的问卷编号不匹配");
                            const contentVersion = object(content.editing).version;
                            if (typeof contentVersion !== "string" || contentVersion !== after.version)
                                throw new CliError("API_ERROR", "题目内容与逻辑读回版本不一致");
                            if (!Array.isArray(content.questions))
                                throw new CliError("API_ERROR", "题目内容未返回，无法核实显示状态");
                            await readRemainingContent(content);
                            questions = content.questions.map(logicQuestion);
                            for (const operation of operations) {
                                const set = object(operation.set);
                                if (operation.op !== "update" || (set.hidden !== true && set.hidden !== false && set.display_condition !== null))
                                    continue;
                                const matches = content.questions.filter(question => Number(question.index) === Number(operation.index));
                                if (matches.length !== 1)
                                    throw new CliError("API_ERROR", "显示规则目标题目未能唯一读回");
                                const question = matches[0];
                                if (typeof set.hidden === "boolean" && (question.hidden === true) !== set.hidden)
                                    throw new CliError("API_ERROR", "目标题目的隐藏状态与请求不一致");
                                if (set.display_condition === null && question.display_condition != null)
                                    throw new CliError("API_ERROR", "目标题目仍有显示条件，未能核实清除结果");
                            }
                        }
                        if (!dry && (plan ? !plan.matches(after) : data.title !== String(input.title).trim() ||
                            !surveyLogicMatches(logic, after.logic, questions)))
                            throw new CliError("API_ERROR", "编辑结果与预期不一致");
                    }
                    catch {
                        throw new CliError("API_ERROR", "已提交问卷修改，但未能核实结果。请重新读取内容和逻辑，不要重复提交。", {
                            outcome: "unknown", request_id: writeId, survey_id: id, channel: "agent_api",
                        });
                    }
                    data = { ...data, outcome: "verified" };
                    break;
                }
                data = await setLogic(id, await getLogicVersion(id));
                if (input.publish) {
                    await confirmWrite(true);
                    data = { ...data, ...await call("survey_publish", { survey_id: id }) };
                }
                break;
            }
            case "survey.delete":
                data = await call("survey_delete", { survey_id: id });
                break;
            case "survey.status": {
                const status = STATES[Number(input.state)];
                if (status !== "delete")
                    await confirmWrite(true);
                data = await call(`survey_${status}`, { survey_id: id });
                break;
            }
            case "survey.settings":
                data = await call("survey_settings_get", { survey_id: id, sections: LEGACY_SETTINGS_SECTIONS });
                break;
            case "survey.update-settings": {
                const patch = mapLegacySettings(input);
                const sections = Object.keys(patch);
                const readSections = "time_limit" in object(patch.time) && !sections.includes("anti_cheat") ? [...sections, "anti_cheat"] : sections;
                const current = await call("survey_settings_get", { survey_id: id, sections: readSections.join(",") });
                const versions = object(current.versions);
                const settings = dry ? patch : mapLegacySettings(input, current);
                const matched = {};
                for (const section of Object.keys(settings)) {
                    if (!dry && current[section] === null)
                        continue; // Non-applicable sections have no version.
                    matched[section] = version(versions[section], `${section}-version`);
                }
                await confirmWrite();
                data = await call("survey_settings_update", { survey_id: id, ...settings,
                    ...(Object.keys(matched).length ? { if_match: matched } : {}) });
                break;
            }
            case "survey.create-ai-page": {
                await confirmWrite();
                const args = { title: input.title, html_content: input.html_content, page_type: choice(input.page_type, ["web", "poster", "ppt"], "--page_type") };
                data = await call("ai_homepage_create", args, { ...args, html_content: "<HTML>" });
                if (input.publish) {
                    createdId = draftId(data);
                    step = "ai_homepage_publish";
                    if (last?.warnings?.some((w) => object(w).code === "content_not_verified")) {
                        throw new CliError("API_ERROR", "AI 主页草稿已创建，但页面内容未核实。请先读取草稿核对内容，再决定是否发布。", { request_id: last.request_id });
                    }
                    data = { ...data, ...await call("ai_homepage_publish", { survey_id: createdId }) };
                }
                break;
            }
            case "survey.update-ai-page": {
                const page = await call("ai_homepage_get", { survey_id: id, include_html: false });
                const args = { survey_id: id, html_content: input.html_content, title: input.title, if_match: version(page.if_match, "if_match") };
                const preview = { ...args, html_content: "<HTML>" };
                if (dry) {
                    await call("ai_homepage_update", args, preview);
                    plans.at(-1).unresolved = ["仅未发布的草稿"];
                    await call("ai_homepage_publish", args, preview);
                    plans.at(-1).unresolved = ["仅已发布过的主页"];
                    data = {};
                }
                else {
                    // The server's updatable flag reflects whether this page ever went live.
                    // A failed first publication can leave a version id on an unpublished draft.
                    if (typeof page.updatable !== "boolean")
                        throw new CliError("API_ERROR", "未取得 AI 主页可修改状态，不会更新或发布");
                    const published = !page.updatable;
                    if (published && page.status !== "collecting" && page.status !== "paused")
                        throw new CliError("INPUT_ERROR", "当前 AI 主页不是可修改的草稿或已发布页面");
                    await confirmWrite(published);
                    data = await call(published ? "ai_homepage_publish" : "ai_homepage_update", args);
                }
                break;
            }
            case "survey.upload": {
                const name = String(input.file_name), encoded = String(input.file).replace(/\s/g, "");
                if (!name || name !== basename(name) || name !== win32.basename(name) || /[:\x00]/.test(name) || name === "." || name === "..") {
                    throw new CliError("INPUT_ERROR", "--file_name 必须是文件名，不能带路径");
                }
                const content = Buffer.from(encoded, "base64");
                if (!content.length || content.toString("base64").replace(/=+$/, "") !== encoded.replace(/={0,2}$/, ""))
                    throw new CliError("INPUT_ERROR", "--file 必须是有效的 Base64");
                const ext = extname(name).toLowerCase();
                const purpose = [".png", ".jpg", ".jpeg", ".gif", ".webp"].includes(ext) ? "image"
                    : [".mp4", ".avi", ".mov", ".wmv"].includes(ext) ? "video" : ext === ".mp3" ? "audio" : "document";
                const dir = mkdtempSync(join(tmpdir(), "wjx-legacy-upload-")), path = join(dir, `upload${ext}`);
                try {
                    writeFileSync(path, content, { mode: 0o600, flag: "wx" });
                    const file = { ...inspectAssetFile(path, purpose), fileName: name };
                    const args = assetUploadArgs(file, { purpose });
                    await confirmWrite();
                    await call("asset_upload", args, assetUploadPreview(args));
                    if (dry) {
                        plans.push({ service: "oss", action: "upload", method: "POST", url: "<upload.host>", headers: {}, body: `<${file.size} bytes>` });
                        data = await call("asset_upload_complete", { upload_id: "<upload_id>" });
                    }
                    else
                        data = dataOf(await finishAssetUpload(last, file, manifest, client));
                }
                finally {
                    rmSync(path, { force: true });
                    rmdirSync(dir);
                }
                break;
            }
            default: throw new CliError("INPUT_ERROR", `该命令没有对应的智能体 API 操作：${command}`);
        }
        if (dry)
            formatOutput({ ...renderDryRun(plans), channel: "agent_api" }, options);
        else
            formatOutput({ ok: true, channel: "agent_api", data,
                request_id: preserveRequestId ? preservedRequestId : last?.request_id,
                ...(command === "survey.upload" && last?.warnings?.length ? { warnings: last.warnings } : {}) }, options);
    }
    catch (e) {
        // Only a specific channel limitation permits switching. Account policy,
        // confirmation, version conflicts and uncertain writes retain their original error.
        if (!dry && !wrote && !createdId && last && !last.ok &&
            ["INSUFFICIENT_SCOPE", "UNSUPPORTED_OPERATION", "OPERATION_NOT_SUPPORTED"].includes(last.code) &&
            (last.write_state === "not_written" || (readOrPreview && last.write_state === undefined)) &&
            await canSwitch(last))
            return "openapi";
        const error = e instanceof AgentInputError ? new CliError("INPUT_ERROR", e.message) : e;
        if (createdId && error instanceof Error) {
            const details = error instanceof CliError ? error.details : undefined;
            const resumeOperation = error instanceof CliError && details?.agent_code === "CONFIRMATION_REQUIRED"
                ? command === "survey.create" && step === "survey_publish" ? "survey"
                    : command === "survey.create-ai-page" && step === "ai_homepage_publish" ? "homepage" : undefined
                : undefined;
            const confirmation = object(details?.data);
            const token = typeof confirmation.confirm_token === "string" ? confirmation.confirm_token : undefined;
            const resumeArgs = resumeOperation && token
                ? ["agent", resumeOperation, "publish", createdId, "--confirm-token", token] : undefined;
            const next = resumeArgs
                ? details?.next_actions?.find((action) => action?.type === "user_action")
                : undefined;
            const message = resumeArgs
                ? `草稿已创建但没有发布（survey_id: ${createdId}）。请用户在问卷星网页确认${typeof next?.url === "string" ? `：${next.url}` : ""}，然后只发布这份草稿，不要重跑创建命令：${resumeArgs.slice(0, 5).join(" ")} <data.confirm_token>。`
                : error.message;
            throw new CliError(error instanceof CliError ? error.code : "API_ERROR", message, {
                ...details, survey_id: createdId, pending_step: step,
                ...(resumeArgs ? { resume_command_args: resumeArgs, draft_retained: true } : {}),
            });
        }
        throw error;
    }
}
//# sourceMappingURL=legacy-routing.js.map