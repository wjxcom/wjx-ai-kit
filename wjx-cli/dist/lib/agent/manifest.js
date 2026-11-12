import { readFileSync } from "node:fs";
import { CLI_CLIENT_NAME, CLI_CLIENT_VERSION } from "../client-info.js";
/** Path of the unauthenticated manifest endpoint, relative to the Agent API base URL. */
export const AGENT_MANIFEST_PATH = "/agent/v1/manifest";
export class AgentManifestError extends Error {
    constructor(message) {
        super(message);
        this.name = "AgentManifestError";
    }
}
const METHODS = new Set(["GET", "POST", "PUT", "PATCH", "DELETE"]);
function isRecord(value) {
    return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}
function stringList(value, label) {
    if (value === undefined || value === null)
        return [];
    if (!Array.isArray(value) || value.some((item) => typeof item !== "string" || !item.trim())) {
        throw new AgentManifestError(`${label} must be an array of non-empty strings`);
    }
    return [...value];
}
/** Validate the manifest structure the CLI and MCP adapters depend on. */
export function parseAgentManifest(value) {
    if (!isRecord(value))
        throw new AgentManifestError("manifest must be a JSON object");
    if (!Array.isArray(value.operations) || value.operations.length === 0) {
        throw new AgentManifestError("manifest.operations must be a non-empty array");
    }
    const names = new Set();
    const operations = value.operations.map((raw, index) => {
        if (!isRecord(raw))
            throw new AgentManifestError(`operations[${index}] must be an object`);
        const name = raw.name;
        if (typeof name !== "string" || !/^[a-z][a-z0-9_]*$/.test(name)) {
            throw new AgentManifestError(`operations[${index}].name is invalid`);
        }
        if (names.has(name))
            throw new AgentManifestError(`duplicate operation ${name}`);
        names.add(name);
        const method = typeof raw.method === "string" ? raw.method.toUpperCase() : "";
        if (!METHODS.has(method))
            throw new AgentManifestError(`${name}.method is invalid`);
        if (typeof raw.path !== "string" || !raw.path.startsWith("/")) {
            throw new AgentManifestError(`${name}.path must start with /`);
        }
        const params = isRecord(raw.params) ? raw.params : {};
        const normalized = {
            path: stringList(params.path, `${name}.params.path`),
            query: stringList(params.query, `${name}.params.query`),
            body: stringList(params.body, `${name}.params.body`),
        };
        const placeholders = [...raw.path.matchAll(/\{([^}]+)\}/g)].map((match) => match[1]).sort();
        if (placeholders.join(",") !== [...normalized.path].sort().join(",")) {
            throw new AgentManifestError(`${name}.params.path does not match ${raw.path}`);
        }
        return {
            ...raw,
            name,
            method,
            path: raw.path,
            params: normalized,
            annotations: isRecord(raw.annotations) ? { ...raw.annotations } : undefined,
        };
    });
    return {
        ...value,
        operations,
        schemas: isRecord(value.schemas) ? value.schemas : {},
    };
}
let bundled;
/** The manifest snapshot shipped with the CLI (dist/capabilities/agent-api.json). */
export function loadBundledAgentManifest() {
    if (!bundled) {
        const url = new URL("../../capabilities/agent-api.json", import.meta.url);
        bundled = parseAgentManifest(JSON.parse(readFileSync(url, "utf8")));
    }
    return bundled;
}
export function findAgentOperation(manifest, name) {
    return manifest.operations.find((operation) => operation.name === name);
}
/** Fetch the live manifest. Throws on transport, HTTP or structure failures. */
export async function fetchAgentManifest(options) {
    const fetchImpl = options.fetchImpl ?? fetch;
    const response = await fetchImpl(`${options.baseUrl}${AGENT_MANIFEST_PATH}`, {
        method: "GET",
        headers: {
            Accept: "application/json",
            "X-WJX-Client": CLI_CLIENT_NAME,
            "X-WJX-Client-Version": CLI_CLIENT_VERSION,
        },
        signal: AbortSignal.timeout(options.timeoutMs ?? 5_000),
    });
    if (!response.ok)
        throw new AgentManifestError(`manifest request failed with HTTP ${response.status}`);
    return parseAgentManifest(JSON.parse(await response.text()));
}
/** Prefer the live manifest; any failure silently falls back to the bundled snapshot. */
export async function resolveAgentManifest(options) {
    if (options.baseUrl) {
        try {
            return {
                manifest: await fetchAgentManifest({ ...options, baseUrl: options.baseUrl }),
                source: "remote",
            };
        }
        catch {
            // The bundled snapshot is the documented offline fallback.
        }
    }
    return { manifest: loadBundledAgentManifest(), source: "bundled" };
}
const REF_PREFIX = "#/schemas/";
/** Inline every `#/schemas/...` reference so MCP clients receive a self-contained schema. */
export function expandSchemaRefs(schema, schemas, seen = []) {
    if (Array.isArray(schema))
        return schema.map((item) => expandSchemaRefs(item, schemas, seen));
    if (!isRecord(schema))
        return schema;
    const ref = schema.$ref;
    if (typeof ref === "string" && ref.startsWith(REF_PREFIX)) {
        const name = ref.slice(REF_PREFIX.length);
        const target = schemas[name];
        const { $ref: _ignored, ...siblings } = schema;
        // A recursive reference cannot be inlined; an open schema keeps it valid.
        if (target === undefined || seen.includes(name))
            return expandSchemaRefs(siblings, schemas, seen);
        const expanded = expandSchemaRefs(target, schemas, [...seen, name]);
        return isRecord(expanded)
            ? { ...expanded, ...expandSchemaRefs(siblings, schemas, seen) }
            : expanded;
    }
    return Object.fromEntries(Object.entries(schema).map(([key, value]) => [key, expandSchemaRefs(value, schemas, seen)]));
}
/** The operation input schema as a self-contained JSON Schema object. */
export function operationInputSchema(operation, manifest) {
    const expanded = expandSchemaRefs(operation.input_schema ?? { type: "object", properties: {} }, manifest.schemas);
    if (!isRecord(expanded))
        return { type: "object", properties: {} };
    return expanded.type === "object" ? expanded : { ...expanded, type: "object" };
}
//# sourceMappingURL=manifest.js.map