import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { type CallToolResult, type Tool } from "@modelcontextprotocol/sdk/types.js";
import { type AgentEnvelope } from "./envelope.js";
import { type AgentFetch, type AgentManifest } from "./manifest.js";
/** Manifest refresh must not delay MCP client initialization for long. */
export declare const MCP_MANIFEST_TIMEOUT_MS = 5000;
/**
 * The server marks file upload local_client_only (the file goes from the user's
 * machine straight to OSS, and a remote host cannot read local files). Here it is
 * a local tool taking a file path; the direct upload and asset_upload_complete are
 * internal steps of it.
 */
export declare const LOCAL_ASSET_UPLOAD_TOOL = "asset_upload";
/** One tool per manifest operation; names, titles, descriptions and annotations come from the manifest. */
export declare function buildAgentMcpTools(manifest: AgentManifest): Tool[];
/**
 * structuredContent is the envelope as-is. content mirrors the remote MCP endpoint (Wjx.AgentApi AgentMcpResult):
 * the message plus next-action hints, then the envelope JSON so hosts that only forward content still see
 * errors[] path / fix / example (MCP recommends the serialized JSON for backwards compatibility), then preview links.
 * survey_content_get / survey_settings_get put the text or the data JSON there instead when they succeed.
 * Claude Code forwards only structuredContent when it is present, so the JSON block adds nothing to its context.
 */
export declare function envelopeToToolResult(envelope: AgentEnvelope, operationName?: string): CallToolResult;
export declare function createAgentMcpServer(options: {
    manifest: AgentManifest;
    env?: NodeJS.ProcessEnv;
    fetchImpl?: AgentFetch;
}): McpServer;
/** Start the stdio server. The live manifest is tried once; failures fall back to the bundled snapshot. */
export declare function runAgentMcpServer(options: {
    env?: NodeJS.ProcessEnv;
    baseUrl?: string;
    fetchImpl?: AgentFetch;
}): Promise<void>;
