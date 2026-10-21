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
import { CLI_CLIENT_VERSION } from "../client-info.js";
import { executeAgentOperation, getAgentBaseUrl, getAgentTimeoutMs } from "./client.js";
import { AGENT_TOKEN_ENV, resolveAgentToken } from "./credentials.js";
import { envelopeText, type AgentEnvelope } from "./envelope.js";
import { errorEnvelope, missingTokenEnvelope } from "./failures.js";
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

/** One tool per manifest operation; names, titles, descriptions and annotations come from the manifest. */
export function buildAgentMcpTools(manifest: AgentManifest): Tool[] {
  return manifest.operations.map((operation) => ({
    name: operation.name,
    ...(operation.title ? { title: operation.title } : {}),
    description: operation.description ?? operation.title ?? operation.name,
    inputSchema: operationInputSchema(operation, manifest) as Tool["inputSchema"],
    ...(operation.annotations
      ? { annotations: { ...(operation.title ? { title: operation.title } : {}), ...operation.annotations } }
      : {}),
  }));
}

/** structuredContent is the envelope as-is; content is the message plus next-action hints and preview links. */
export function envelopeToToolResult(envelope: AgentEnvelope): CallToolResult {
  const content: CallToolResult["content"] = [{ type: "text", text: envelopeText(envelope) }];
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
  env: NodeJS.ProcessEnv,
  fetchImpl?: AgentFetch,
): Promise<AgentEnvelope> {
  const isWrite = operation.method !== "GET";
  try {
    const baseUrl = getAgentBaseUrl(env);
    const timeoutMs = getAgentTimeoutMs(env);
    const credential = resolveAgentToken(env);
    if (!credential.token) return missingTokenEnvelope(credential, isWrite);
    // No idempotency key: a host that resends the same tool call is
    // deduplicated by the API content fingerprint. No automatic retries
    // either; the model sees retryable / retry_after_seconds and decides.
    const result = await executeAgentOperation(operation, args, {
      baseUrl,
      token: credential.token,
      timeoutMs,
      fetchImpl,
      maxRetries: 0,
    });
    return result.envelope;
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
    { name: "wjx-agent", version: CLI_CLIENT_VERSION },
    { capabilities: { tools: {} } },
  );
  server.server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools }));
  server.server.setRequestHandler(CallToolRequestSchema, async (request) => {
    const operation = findAgentOperation(options.manifest, request.params.name);
    if (!operation) throw new McpError(ErrorCode.InvalidParams, `Unknown tool: ${request.params.name}`);
    const args = (request.params.arguments ?? {}) as Record<string, unknown>;
    return envelopeToToolResult(await callOperation(operation, args, env, options.fetchImpl));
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
  if (!resolveAgentToken(env).token) {
    process.stderr.write(`[wjx agent mcp] 未配置令牌：设置 ${AGENT_TOKEN_ENV} 或运行 wjx agent login；在此之前工具调用会返回 AUTH_REQUIRED。\n`);
  }
  await server.connect(new StdioServerTransport());
  const shutdown = () => { void server.close(); };
  process.once("SIGINT", shutdown);
  process.once("SIGTERM", shutdown);
}
