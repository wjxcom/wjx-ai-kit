/** Path of the unauthenticated manifest endpoint, relative to the Agent API base URL. */
export declare const AGENT_MANIFEST_PATH = "/agent/v1/manifest";
export interface AgentOperationParams {
    path: string[];
    query: string[];
    body: string[];
}
export interface AgentOperation {
    name: string;
    title?: string;
    method: string;
    path: string;
    scope?: string;
    risk?: string;
    idempotency?: string;
    supports_dry_run?: boolean;
    /** Only for clients running on the user's machine (image upload): the remote MCP endpoint does not list it. */
    local_client_only?: boolean;
    description?: string;
    params: AgentOperationParams;
    input_schema?: unknown;
    output_schema?: unknown;
    data_schema?: unknown;
    annotations?: Record<string, unknown>;
    examples?: unknown[];
    errors?: string[];
}
export interface AgentManifest {
    api_version?: string;
    min_client_version?: string;
    base_path?: string;
    operations: AgentOperation[];
    schemas: Record<string, unknown>;
    errors?: Record<string, unknown>;
    next_action_types?: string[];
}
export declare class AgentManifestError extends Error {
    constructor(message: string);
}
/** Validate the manifest structure the CLI and MCP adapters depend on. */
export declare function parseAgentManifest(value: unknown): AgentManifest;
/** The manifest snapshot shipped with the CLI (dist/capabilities/agent-api.json). */
export declare function loadBundledAgentManifest(): AgentManifest;
export declare function findAgentOperation(manifest: AgentManifest, name: string): AgentOperation | undefined;
export type AgentFetch = (url: string, init: RequestInit) => Promise<Response>;
/** Fetch the live manifest. Throws on transport, HTTP or structure failures. */
export declare function fetchAgentManifest(options: {
    baseUrl: string;
    fetchImpl?: AgentFetch;
    timeoutMs?: number;
}): Promise<AgentManifest>;
/** Prefer the live manifest; any failure silently falls back to the bundled snapshot. */
export declare function resolveAgentManifest(options: {
    baseUrl?: string;
    fetchImpl?: AgentFetch;
    timeoutMs?: number;
}): Promise<{
    manifest: AgentManifest;
    source: "remote" | "bundled";
}>;
/** Inline every `#/schemas/...` reference so MCP clients receive a self-contained schema. */
export declare function expandSchemaRefs(schema: unknown, schemas: Record<string, unknown>, seen?: readonly string[]): unknown;
/** The operation input schema as a self-contained JSON Schema object. */
export declare function operationInputSchema(operation: AgentOperation, manifest: AgentManifest): Record<string, unknown>;
