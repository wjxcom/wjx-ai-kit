import { readFileSync } from "node:fs";
import { COMMAND_METADATA } from "../command-metadata.js";
import type { RiskLevel } from "../runtime/risk.js";
import { assetUploadArgs, assetUploadPreview, finishAssetUpload, inspectAssetFile, type AssetUploadRequest } from "./asset-upload.js";
import { AgentInputError, type AgentExecuteOptions } from "./client.js";
import type { AgentEnvelope } from "./envelope.js";
import { findAgentOperation, type AgentManifest, type AgentOperationParams } from "./manifest.js";

/**
 * Mapping from `wjx agent` commands to Agent API operations.
 *
 * `params` must equal the manifest `params` of the operation and `sources`
 * names the CLI argument (`<name>`) or option (`--flag`) feeding each
 * parameter; a contract test compares both with the bundled manifest and
 * the registered Commander options. `buildArgs` is pure apart from reading a
 * local input file: no credentials and no network.
 */
export interface AgentCommandBinding {
  command: string;
  operation: string;
  params: AgentOperationParams;
  sources: Readonly<Record<string, string>>;
  /** The command exposes --idempotency-key and auto-generates one when absent. */
  idempotencyKey: boolean;
  buildArgs: (values: Record<string, unknown>) => Record<string, unknown>;
  /**
   * Follow-up after a successful call (asset upload: a direct-upload form is
   * POSTed to OSS, then asset_upload_complete is called). Returns the envelope to print.
   */
  afterResult?: (envelope: AgentEnvelope, values: Record<string, unknown>, manifest: AgentManifest, options: AgentExecuteOptions) => Promise<AgentEnvelope>;
  /** Arguments shown by --dry-run instead of the real ones (homepage: the page is shown as its length; asset upload: adds the follow-up steps). */
  previewArgs?: (args: Record<string, unknown>) => Record<string, unknown>;
  /**
   * The formal call needs a confirm_token issued by its own dry_run, which a PAT caller's user confirms on
   * the wjx.cn page (survey_delete). Without --confirm-token the command previews, shows the link and waits
   * in a terminal, or returns the link and token. Must match the manifest body having confirm_token on an
   * operation that supports dry_run; publish gets confirm_token from a CONFIRMATION_REQUIRED reply instead
   * and only passes --confirm-token through.
   */
  browserConfirmation?: boolean;
}

function optionalString(value: unknown, flag: string): string | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "string") throw new AgentInputError(`${flag} 必须是字符串`);
  return value;
}

function requiredId(value: unknown): string {
  const text = typeof value === "string" || typeof value === "number" ? String(value).trim() : "";
  if (!text) throw new AgentInputError("缺少问卷编号 <survey_id>");
  return text;
}

function compact(values: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(values).filter(([, value]) => value !== undefined));
}

/** Read a --file JSON object; `shape` is the expected shape shown in error messages. */
function readJsonObjectFile(value: unknown, what: string, shape: string): Record<string, unknown> {
  const file = optionalString(value, "--file");
  if (!file || !file.trim()) throw new AgentInputError(`必须用 --file 指定${what} JSON 文件（${shape}）`);
  let text: string;
  try {
    text = readFileSync(file, "utf8");
  } catch {
    throw new AgentInputError(`无法读取 --file 指定的文件：${file}`);
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text.replace(/^\uFEFF/, ""));
  } catch (error) {
    throw new AgentInputError(`--file 不是合法的 JSON：${error instanceof Error ? error.message : String(error)}`);
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new AgentInputError(`--file 必须是 JSON 对象，形如 ${shape}`);
  }
  return parsed as Record<string, unknown>;
}

/** Read the survey request file; its JSON object is sent as the request body unchanged. */
export function readSurveyRequestFile(value: unknown): Record<string, unknown> {
  return readJsonObjectFile(value, "问卷", "{\"survey\": {...}, \"questions\": [...]}");
}

/**
 * Setting blocks accepted by survey_settings_update, in manifest order. The
 * contract test keeps this list equal to the manifest body parameters.
 */
export const SETTINGS_BLOCKS: readonly string[] = Object.freeze([
  "publish_status", "review_status", "time", "password", "anti_cheat", "org_members", "after_submit",
  "answer_limits", "partner_limits", "submit_control", "share_query", "data_push", "exam_push", "wechat",
  "exam_mode", "score_report", "ranking", "certificate", "url_params", "rewards", "checkin", "vote_wall", "answer_mode",
  "appearance", "share_images", "result_images", "informed_consent",
]);

/**
 * Read the settings request file: blocks to change plus an optional `if_match`
 * object, sent as the request body unchanged. The survey comes from the
 * command line; a different `survey_id` in the file is rejected.
 */
export function readSettingsRequestFile(value: unknown, surveyId: string): Record<string, unknown> {
  const { survey_id: fileSurveyId, ...body } = readJsonObjectFile(value, "设置", "{\"time\": {...}, \"if_match\": {...}}");
  if (fileSurveyId !== undefined && String(fileSurveyId).trim() !== surveyId) {
    throw new AgentInputError(`--file 里的 survey_id（${String(fileSurveyId)}）与命令行的问卷编号 ${surveyId} 不一致`);
  }
  return body;
}

/**
 * Read the content edit file: either the operations array itself or
 * {"operations": [...]}. The version comes from --if-match, not the file.
 */
export function readContentOperationsFile(value: unknown): unknown[] {
  const file = optionalString(value, "--file");
  if (!file || !file.trim()) throw new AgentInputError("必须用 --file 指定修改操作 JSON 文件（[{\"op\": \"update\", ...}] 或 {\"operations\": [...]}）");
  let text: string;
  try {
    text = readFileSync(file, "utf8");
  } catch {
    throw new AgentInputError(`无法读取 --file 指定的文件：${file}`);
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text.replace(/^\uFEFF/, ""));
  } catch (error) {
    throw new AgentInputError(`--file 不是合法的 JSON：${error instanceof Error ? error.message : String(error)}`);
  }
  if (Array.isArray(parsed)) return parsed;
  if (parsed && typeof parsed === "object") {
    const { operations, ...rest } = parsed as Record<string, unknown>;
    const extra = Object.keys(rest);
    if (extra.length > 0) {
      throw new AgentInputError(`--file 里只写 operations（if_match 用 --if-match 传），不认识的字段：${extra.join("、")}`);
    }
    if (Array.isArray(operations)) return operations;
  }
  throw new AgentInputError("--file 必须是操作数组，或形如 {\"operations\": [...]} 的 JSON 对象");
}

function requiredString(value: unknown, flag: string, hint: string): string {
  const text = optionalString(value, flag);
  if (!text || !text.trim()) throw new AgentInputError(`缺少 ${flag}：${hint}`);
  return text.trim();
}

function requiredPositiveInt(value: unknown, flag: string, hint: string): number {
  const text = typeof value === "string" || typeof value === "number" ? String(value).trim() : "";
  if (!/^[1-9][0-9]{0,8}$/.test(text)) throw new AgentInputError(`${flag} 必须是正整数：${hint}`);
  return Number(text);
}

/** Read a local HTML page (--file) for an AI homepage; the whole file is sent as html_content. */
export function readHtmlFile(value: unknown): string {
  const file = optionalString(value, "--file");
  if (!file || !file.trim()) throw new AgentInputError("必须用 --file 指定页面 HTML 文件（完整页面，含 <html>、<head>、<body>）");
  let text: string;
  try {
    text = readFileSync(file, "utf8");
  } catch {
    throw new AgentInputError(`无法读取 --file 指定的文件：${file}`);
  }
  const html = text.replace(/^\uFEFF/, "");
  if (!html.trim()) throw new AgentInputError(`--file 指定的文件是空的：${file}`);
  return html;
}

/** A query flag that only switches a boolean on (--starred, --refresh): absent stays absent. */
function flag(value: unknown): true | undefined {
  return value === true ? true : undefined;
}

/** --dry-run of the AI homepage commands: the page source is shown as its length, not printed. */
function htmlPreview(args: Record<string, unknown>): Record<string, unknown> {
  const html = args.html_content;
  return typeof html === "string" ? { ...args, html_content: `<${html.length} 个字符>` } : args;
}

/** --confirm-token of publish: data.confirm_token of the CONFIRMATION_REQUIRED reply, after the user confirmed on the page. */
function optionalConfirmToken(value: unknown): string | undefined {
  const token = optionalString(value, "--confirm-token");
  if (token === undefined) return undefined;
  if (!token.trim()) throw new AgentInputError("--confirm-token 不能为空：写上次回包（CONFIRMATION_REQUIRED）的 data.confirm_token，或去掉它");
  return token.trim();
}

/** --purpose, --survey-id and --experiment-type of asset upload. */
function assetUploadRequest(values: Record<string, unknown>): AssetUploadRequest {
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
export const COMPANY_SETTINGS_BLOCKS: readonly string[] = Object.freeze(["redirect", "data_push", "hide_source", "exam_push_global"]);

/** Read the company settings file: the blocks to change, sent unchanged. The version comes from --if-match. */
export function readCompanySettingsFile(value: unknown): Record<string, unknown> {
  const body = readJsonObjectFile(value, "企业设置", "{\"hide_source\": true, \"redirect\": {...}}");
  if (Object.prototype.hasOwnProperty.call(body, "if_match")) {
    throw new AgentInputError("--file 里只写要改的设置块，if_match 用 --if-match 传");
  }
  return body;
}

export const AGENT_COMMAND_BINDINGS: readonly AgentCommandBinding[] = Object.freeze<AgentCommandBinding[]>([
  {
    command: "agent.capabilities",
    operation: "capabilities_get",
    params: { path: [], query: ["qtypes"], body: [] },
    sources: { qtypes: "--qtypes" },
    idempotencyKey: false,
    buildArgs: (values) => compact({ qtypes: optionalString(values.qtypes, "--qtypes") }),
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
    params: { path: ["survey_id"], query: ["format", "questions", "language"], body: [] },
    sources: { survey_id: "<survey_id>", format: "--content-format", questions: "--questions", language: "--language" },
    idempotencyKey: false,
    buildArgs: (values) => compact({
      survey_id: requiredId(values.survey_id),
      format: optionalString(values.contentFormat, "--content-format"),
      questions: optionalString(values.questions, "--questions"),
      language: optionalString(values.language, "--language"),
    }),
  },
  {
    command: "agent.survey.content.edit",
    operation: "survey_content_edit",
    params: { path: ["survey_id"], query: [], body: ["if_match", "operations", "dry_run", "language"] },
    sources: { survey_id: "<survey_id>", if_match: "--if-match", operations: "--file", dry_run: "--validate-only", language: "--language" },
    idempotencyKey: false,
    buildArgs: (values) => compact({
      survey_id: requiredId(values.survey_id),
      if_match: requiredString(values.ifMatch, "--if-match", "survey content get --content-format full 回包的 data.editing.version"),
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
    params: { path: ["survey_id"], query: ["sections"], body: [] },
    sources: { survey_id: "<survey_id>", sections: "--sections" },
    idempotencyKey: false,
    buildArgs: (values) => {
      const sections = optionalString(values.sections, "--sections");
      if (!sections || !sections.trim()) throw new AgentInputError("必须用 --sections 指定要读取的块（逗号分隔），如 --sections time,share_query");
      return { survey_id: requiredId(values.survey_id), sections: sections.trim() };
    },
  },
  {
    command: "agent.survey.settings.update",
    operation: "survey_settings_update",
    params: { path: ["survey_id"], query: [], body: [...SETTINGS_BLOCKS, "if_match", "dry_run"] },
    sources: {
      survey_id: "<survey_id>",
      ...Object.fromEntries([...SETTINGS_BLOCKS, "if_match"].map((name) => [name, "--file"])),
      dry_run: "--validate-only",
    },
    idempotencyKey: false,
    buildArgs: (values) => {
      const surveyId = requiredId(values.survey_id);
      return {
        ...readSettingsRequestFile(values.file, surveyId),
        survey_id: surveyId,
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
        if (!confirmToken.trim()) throw new AgentInputError("--confirm-token 不能为空：写预演回包的 data.confirm_token，或去掉它让命令自动预演");
        if (values.validateOnly === true) throw new AgentInputError("--confirm-token 只用于正式删除，不能与 --validate-only 一起用");
        if (!ifMatch || !ifMatch.trim()) throw new AgentInputError("带 --confirm-token 时必须同时带 --if-match：同一次预演回包的 data.if_match");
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
    params: { path: ["survey_id"], query: ["task_id", "include", "q_offset", "q_limit"], body: [] },
    sources: { survey_id: "<survey_id>", task_id: "--task-id", include: "--include", q_offset: "--q-offset", q_limit: "--q-limit" },
    idempotencyKey: false,
    buildArgs: (values) => compact({
      survey_id: requiredId(values.survey_id),
      task_id: optionalString(values.taskId, "--task-id"),
      include: optionalString(values.include, "--include"),
      q_offset: optionalString(values.qOffset, "--q-offset"),
      q_limit: optionalString(values.qLimit, "--q-limit"),
    }),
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
      if (file !== undefined && versionId !== undefined) throw new AgentInputError("--file 与 --version-id 只能写一个：发布新页面用 --file，把历史版本放到线上用 --version-id");
      if (file === undefined && optionalString(values.title, "--title") !== undefined) throw new AgentInputError("--title 只能与 --file 一起用（发布新页面时改标题）");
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
    params: { path: [], query: [], body: ["file_name", "content_type", "size", "purpose", "survey_id", "experiment_type"] },
    sources: {
      file_name: "<file>", content_type: "<file>", size: "<file>", purpose: "--purpose", survey_id: "--survey-id",
      experiment_type: "--experiment-type",
    },
    idempotencyKey: true,
    buildArgs: (values) => assetUploadArgs(inspectAssetFile(values.file, values.purpose), assetUploadRequest(values)),
    previewArgs: assetUploadPreview,
    afterResult: (envelope, values, manifest, options) => finishAssetUpload(envelope, inspectAssetFile(values.file, values.purpose), manifest, options),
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
]);

export function findAgentCommandBinding(command: string): AgentCommandBinding | undefined {
  return AGENT_COMMAND_BINDINGS.find((binding) => binding.command === command);
}

/** Options (long flags) and positional argument names registered on a Commander command. */
export interface AgentCommandSurface {
  options: readonly string[];
  arguments: readonly string[];
}

const RISK_BY_MANIFEST: Readonly<Record<string, RiskLevel>> = Object.freeze({
  read: "read",
  write_draft: "write",
  write_outward: "high-risk-write",
  destructive: "high-risk-write",
});

function sameSet(left: readonly string[], right: readonly string[]): boolean {
  return left.length === right.length && [...left].sort().join("\u0000") === [...right].sort().join("\u0000");
}

/**
 * Report every disagreement between the manifest, the command bindings, the
 * registered Commander surface and the CLI risk metadata. Empty means aligned.
 */
export function findAgentBindingDrift(
  manifest: AgentManifest,
  surfaceOf: (command: string) => AgentCommandSurface | undefined,
  bindings: readonly AgentCommandBinding[] = AGENT_COMMAND_BINDINGS,
): string[] {
  const problems: string[] = [];
  for (const operation of manifest.operations) {
    const count = bindings.filter((binding) => binding.operation === operation.name).length;
    if (count !== 1) problems.push(`${operation.name}: expected exactly one wjx agent command, found ${count}`);
  }
  for (const binding of bindings) {
    const operation = findAgentOperation(manifest, binding.operation);
    if (!operation) {
      problems.push(`${binding.command}: manifest has no operation ${binding.operation}`);
      continue;
    }
    for (const location of ["path", "query", "body"] as const) {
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
      if (!source) problems.push(`${binding.command}: manifest parameter ${param} has no CLI source`);
      else if (source.startsWith("<") ? !surface.arguments.includes(source.slice(1, -1)) : !surface.options.includes(source)) {
        problems.push(`${binding.command}: source ${source} for ${param} is not registered on the command`);
      }
    }
    for (const param of Object.keys(binding.sources)) {
      if (!manifestParams.includes(param)) problems.push(`${binding.command}: CLI source for ${param} is not a manifest parameter`);
    }
    const keyed = typeof operation.idempotency === "string" && operation.idempotency.startsWith("key");
    if (binding.idempotencyKey !== keyed) problems.push(`${binding.command}: idempotency key support differs from manifest idempotency ${operation.idempotency}`);
    if (surface.options.includes("--idempotency-key") !== binding.idempotencyKey) problems.push(`${binding.command}: --idempotency-key registration differs from binding`);
    // The browser flow previews with dry_run to get the token; publish gets it from a CONFIRMATION_REQUIRED reply instead.
    const tokenConfirmed = operation.params.body.includes("confirm_token") && operation.supports_dry_run === true;
    if ((binding.browserConfirmation === true) !== tokenConfirmed) problems.push(`${binding.command}: browserConfirmation differs from manifest confirm_token parameter`);
    const dryRun = operation.supports_dry_run === true;
    if (surface.options.includes("--validate-only") !== dryRun) problems.push(`${binding.command}: --validate-only registration differs from supports_dry_run`);
    const expectedRisk = typeof operation.risk === "string" ? RISK_BY_MANIFEST[operation.risk] : undefined;
    const metadata = COMMAND_METADATA[binding.command];
    if (!metadata) problems.push(`${binding.command}: missing command metadata`);
    else if (!expectedRisk) problems.push(`${binding.command}: unknown manifest risk ${String(operation.risk)}`);
    else if (metadata.risk !== expectedRisk) problems.push(`${binding.command}: metadata risk ${metadata.risk} != ${expectedRisk} (manifest ${operation.risk})`);
  }
  return problems;
}
