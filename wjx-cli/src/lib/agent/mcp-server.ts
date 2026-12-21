import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  CallToolRequestSchema,
  ErrorCode,
  ListToolsRequestSchema,
  McpError,
  type CallToolResult,
  type Tool,
} from "@modelcontextprotocol/sdk/types.js";
import { isAbsolute } from "node:path";
import { CLI_CLIENT_NAME, CLI_CLIENT_VERSION } from "../client-info.js";
import { uploadAssetFile } from "./asset-upload.js";
import { AgentInputError, executeAgentOperation, getAgentBaseUrl, getAgentTimeoutMs } from "./client.js";
import { agentTokenSetup, resolveAgentToken, savedTokenProblem, SUB_ACCOUNT_LOGIN_HINT } from "./credentials.js";
import { envelopeText, type AgentEnvelope } from "./envelope.js";
import { AGENT_COMMAND_BINDINGS } from "./bindings.js";
import { confirmationHint, errorEnvelope, missingTokenEnvelope, withPublishGuidance } from "./failures.js";
import {
  findAgentOperation,
  operationInputSchema,
  resolveAgentManifest,
  type AgentFetch,
  type AgentManifest,
  type AgentOperation,
} from "./manifest.js";

/** Manifest refresh must not delay MCP client initialization for long. */
export const MCP_MANIFEST_TIMEOUT_MS = 5_000;

/**
 * The server marks file upload local_client_only (the file goes from the user's
 * machine straight to OSS, and a remote host cannot read local files). Here it is
 * a local tool taking a file path; the direct upload and asset_upload_complete are
 * internal steps of it.
 */
export const LOCAL_ASSET_UPLOAD_TOOL = "asset_upload";

const LOCAL_ASSET_UPLOAD_DESCRIPTION =
  "上传本机的一个文件，直传到 OSS 后自动登记，返回 asset_id；之后在 survey_content_edit 里按 asset_id 引用。" +
  "图片（png、jpg、gif、webp，不超过 10 MB，purpose 不写或 image）进当前账号的图库。成功后只报告素材编号和查看方式。用户询问直链时，仅在 url_status 为 verified 时展示链接。" +
  "题干、段落说明写 media，选项与矩阵行写 image。" +
  "视频（mp4、avi、mov、wmv）、音频（mp3）、文档（pdf、doc、docx、xls、xlsx、ppt、pptx、txt）写 purpose 为 video、audio 或 document，进多媒体素材库" +
  "（只对企业版付费用户开放、按个数计配额），视频要转码、音频文档要客服审核，status 为 ready 后视频音频才能放进题干（文档不能放进题干）。" +
  "实验嵌入题的实验文件（jsPsych、PsychoPy 导出的 zip，根目录要有 index.html，不超过 50 MB）写 purpose=experiment、survey_id 与 experiment_type，" +
  "status 为 ready 后才能写进这份问卷的实验嵌入题，processing 时过几秒用 asset_get 再查。" +
  "在线签署题的签署文件（pdf、doc、docx、jpg、jpeg、png，不超过 20 MB）写 purpose=online_sign 与 survey_id：图片在本机先转成单页 PDF（同网页），PNG 最多 8,388,608 像素，解压后最多 40 MiB。Word 由服务端转成 PDF，回包带每页尺寸。" +
  "外观主题 CSS（.css，不超过 200 KB）写 scene=ai_theme_css 与 survey_id，省略 purpose；登记后用 data.asset.file_name 设置 ai_theme.file_name。" +
  "file_path 写本机文件的绝对路径。不修改任何问卷。";

const LOCAL_ASSET_UPLOAD_SCHEMA = {
  type: "object",
  additionalProperties: false,
  properties: {
    file_path: {
      type: "string",
      description: "本机文件的绝对路径：图片 png、jpg、jpeg、gif、webp；视频 mp4、avi、mov、wmv；音频 mp3；文档 pdf、doc、docx、xls、xlsx、ppt、pptx、txt；实验文件 zip；签署文件 pdf、doc、docx、jpg、jpeg、png",
    },
    purpose: {
      type: "string",
      enum: ["image", "video", "audio", "document", "experiment", "online_sign"],
      description: "文件类型，默认 image（进图库）；video、audio、document 进多媒体素材库；experiment 是实验嵌入题的实验文件，要写 survey_id 与 experiment_type；online_sign 是在线签署题的签署文件，要写 survey_id",
    },
    survey_id: { type: "string", description: "purpose 为 experiment、online_sign 或 scene 为 ai_theme_css 时必填：题目所在或要设置外观的问卷编号" },
    experiment_type: { type: "string", enum: ["jsPsych", "PsychoPy"], description: "purpose 为 experiment 时必填：实验的制作工具" },
    scene: {
      type: "string", enum: ["media_library", "survey_responses_import", "ai_theme_css"],
      description: "答卷 xlsx、xls、csv 用 survey_responses_import，purpose 省略或写 document。外观主题 CSS 用 ai_theme_css，须写 survey_id 并省略 purpose。",
    },
    upload_id: {
      type: "string",
      description: "只在上次上传的回包让你“用同一个 upload_id 完成登记”时写（这时不写 file_path）：只完成那次直传的登记，不重新上传",
    },
  },
};

function toolDescription(operation: AgentOperation): string {
  if (operation.name === LOCAL_ASSET_UPLOAD_TOOL) return LOCAL_ASSET_UPLOAD_DESCRIPTION;
  if (operation.name === "gallery_image_list") {
    return "分页列出当前账号的图库图片，按 asset_id 引用。链接未逐张验证，先调用 asset_get，只有 url_status 为 verified 时才展示链接。";
  }
  const text = operation.description ?? operation.title ?? operation.name;
  return operation.name === "survey_create" ? `代建时 survey.owner 填子账号登录名。${SUB_ACCOUNT_LOGIN_HINT}\n${text}` : text;
}

/** One tool per manifest operation; keep the service's schemas and annotations. */
export function buildAgentMcpTools(manifest: AgentManifest): Tool[] {
  return manifest.operations
    .map((operation) => ({
      name: operation.name,
      ...(operation.title ? { title: operation.title } : {}),
      description: toolDescription(operation),
      inputSchema: (operation.name === LOCAL_ASSET_UPLOAD_TOOL
        ? LOCAL_ASSET_UPLOAD_SCHEMA
        : operationInputSchema(operation, manifest)) as Tool["inputSchema"],
      ...(operation.annotations
        ? {
          annotations: {
            ...(operation.title ? { title: operation.title } : {}),
            ...operation.annotations,
            // The local upload tool sends a file from this machine to OSS.
            ...(operation.name === LOCAL_ASSET_UPLOAD_TOOL ? { openWorldHint: true } : {}),
          },
        }
        : {}),
    }));
}

/** Reads whose successful result carries the content itself in the second text block (remote endpoint does the same). */
const CONTENT_BODY_OPERATIONS: ReadonlySet<string> = new Set(["survey_content_get", "survey_settings_get"]);

/**
 * Second text block: the envelope JSON, except for a successful content / settings read, which carries the
 * rendered text (format=text) or the data JSON, so a host that reads content gets no escaped copy of a long text.
 */
function bodyText(envelope: AgentEnvelope, operationName?: string): string {
  const data = envelope.data;
  if (!operationName || !CONTENT_BODY_OPERATIONS.has(operationName) || envelope.ok !== true
    || !data || typeof data !== "object" || Array.isArray(data)) {
    return JSON.stringify(envelope);
  }
  if (operationName === "survey_settings_get" && envelope.appearance_display) {
    return JSON.stringify({ ...data, appearance_display: envelope.appearance_display });
  }
  const text = (data as Record<string, unknown>).text;
  return typeof text === "string" ? text : JSON.stringify(data);
}

/**
 * structuredContent is the envelope as-is. content mirrors the remote MCP endpoint (Wjx.AgentApi AgentMcpResult):
 * the message plus next-action hints, then the envelope JSON so hosts that only forward content still see
 * errors[] path / fix / example (MCP recommends the serialized JSON for backwards compatibility), then preview links.
 * survey_content_get / survey_settings_get put the text or the data JSON there instead when they succeed.
 * Claude Code forwards only structuredContent when it is present, so the JSON block adds nothing to its context.
 */
export function envelopeToToolResult(envelope: AgentEnvelope, operationName?: string): CallToolResult {
  const hint = confirmationHint(envelope, "mcp", operationName);
  const content: CallToolResult["content"] = [
    { type: "text", text: hint ? `${envelopeText(envelope)}\n${hint}` : envelopeText(envelope) },
    { type: "text", text: bodyText(envelope, operationName) },
  ];
  for (const preview of Array.isArray(envelope.previews) ? envelope.previews : []) {
    if (!preview || typeof preview.url !== "string" || !preview.url) continue;
    content.push({
      type: "resource_link",
      uri: preview.url,
      name: typeof preview.kind === "string" && preview.kind ? preview.kind : "preview",
      ...(typeof preview.label === "string" && preview.label ? { title: preview.label } : {}),
      description: preview.requires_login === true
        ? "需在已登录问卷星、且登录账号有权管理该问卷的浏览器中打开"
        : "无需登录即可打开",
      mimeType: "text/html",
    });
  }
  return { content, structuredContent: envelope as Record<string, unknown>, isError: envelope.ok !== true };
}

async function callOperation(
  operation: AgentOperation,
  args: Record<string, unknown>,
  manifest: AgentManifest,
  env: NodeJS.ProcessEnv,
  fetchImpl?: AgentFetch,
): Promise<AgentEnvelope> {
  const isWrite = operation.method !== "GET";
  try {
    const baseUrl = getAgentBaseUrl(env);
    const timeoutMs = getAgentTimeoutMs(env);
    const credential = resolveAgentToken(env);
    if (!credential.token) return missingTokenEnvelope(credential, isWrite, operation.scope, env);
    // No idempotency key: a host that resends the same tool call is
    // deduplicated by the API content fingerprint. No automatic retries
    // either; the model sees retryable / retry_after_seconds and decides.
    const options = { baseUrl, token: credential.token, timeoutMs, fetchImpl, maxRetries: 0 };
    if (operation.name === LOCAL_ASSET_UPLOAD_TOOL) {
      const text = (value: unknown) => (typeof value === "string" ? value : undefined);
      const uploadId = typeof args.upload_id === "string" && args.upload_id.trim() ? args.upload_id.trim() : undefined;
      // A relative path would resolve against the MCP host's working directory, not the user's.
      if (!uploadId && (typeof args.file_path !== "string" || !isAbsolute(args.file_path.trim()))) {
        throw new AgentInputError("file_path 要写本机文件的绝对路径");
      }
      const request = { purpose: text(args.purpose), scene: text(args.scene), surveyId: text(args.survey_id), experimentType: text(args.experiment_type) };
      return await uploadAssetFile(args.file_path, request, manifest, options, uploadId);
    }
    const result = await executeAgentOperation(operation, args, options);
    // Use the same presentation as the CLI, without forwarding local-only options
    // such as downloadDir. The homepage label lookup needs the original survey ID.
    if (!result.envelope.ok) return withPublishGuidance(result.envelope, operation.name, { env });
    const binding = AGENT_COMMAND_BINDINGS.find(item => item.operation === operation.name);
    return binding?.afterResult
      ? await binding.afterResult(result.envelope, { survey_id: args.survey_id }, manifest, options)
      : result.envelope;
  } catch (error) {
    return errorEnvelope(error, { isWrite });
  }
}

export function createAgentMcpServer(options: {
  manifest: AgentManifest;
  env?: NodeJS.ProcessEnv;
  fetchImpl?: AgentFetch;
}): McpServer {
  const env = options.env ?? process.env;
  const tools = buildAgentMcpTools(options.manifest);
  // Tools are generated from JSON Schema at runtime, so the handlers are set on
  // the underlying protocol server instead of McpServer.registerTool (zod-only).
  const server = new McpServer(
    // 握手时报给宿主的名字与请求头 X-WJX-Client 一致（wjx-cli），不用 wjx-agent：那是对话站点（星仔，客户端 id starri）的项目名
    { name: CLI_CLIENT_NAME, version: CLI_CLIENT_VERSION },
    { capabilities: { tools: {} } },
  );
  server.server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools }));
  server.server.setRequestHandler(CallToolRequestSchema, async (request) => {
    const operation = findAgentOperation(options.manifest, request.params.name);
    if (!operation) {
      throw new McpError(ErrorCode.InvalidParams, `Unknown tool: ${request.params.name}`);
    }
    const args = (request.params.arguments ?? {}) as Record<string, unknown>;
    return envelopeToToolResult(await callOperation(operation, args, options.manifest, env, options.fetchImpl), operation.name);
  });
  return server;
}

/** Start the stdio server. The live manifest is tried once; failures fall back to the bundled snapshot. */
export async function runAgentMcpServer(options: {
  env?: NodeJS.ProcessEnv;
  baseUrl?: string;
  fetchImpl?: AgentFetch;
}): Promise<void> {
  const env = options.env ?? process.env;
  const { manifest } = await resolveAgentManifest({
    baseUrl: options.baseUrl ?? getAgentBaseUrl(env),
    fetchImpl: options.fetchImpl,
    timeoutMs: MCP_MANIFEST_TIMEOUT_MS,
  });
  const server = createAgentMcpServer({ manifest, env, fetchImpl: options.fetchImpl });
  const credential = resolveAgentToken(env);
  if (!credential.token) {
    const hint = savedTokenProblem(credential) ?? agentTokenSetup({ env }).hint;
    process.stderr.write(`[wjx agent mcp] ${hint}在此之前工具调用会返回 AUTH_REQUIRED。\n`);
  }
  await server.connect(new StdioServerTransport());
  const shutdown = () => { void server.close(); };
  process.once("SIGINT", shutdown);
  process.once("SIGTERM", shutdown);
}
