import { readFileSync } from "node:fs";
import { CLI_CLIENT_NAME, CLI_CLIENT_VERSION } from "../client-info.js";

/** Path of the unauthenticated manifest endpoint, relative to the Agent API base URL. */
export const AGENT_MANIFEST_PATH = "/agent/v1/manifest";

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

export class AgentManifestError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AgentManifestError";
  }
}

const METHODS = new Set(["GET", "POST", "PUT", "PATCH", "DELETE"]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function stringList(value: unknown, label: string): string[] {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value) || value.some((item) => typeof item !== "string" || !item.trim())) {
    throw new AgentManifestError(`${label} must be an array of non-empty strings`);
  }
  return [...value] as string[];
}

/** Keep v1 documentation fixes in the client projection, never in the synced snapshot or request parameters. */
function clarifySettingsSchemas(schemas: Record<string, unknown>): Record<string, unknown> {
  const update = schemas.SurveySettingsUpdateInput;
  if (!isRecord(update) || !isRecord(update.properties)) return schemas;
  const fields = { ...update.properties };
  for (const name of ["ai_theme", "exam_push"]) {
    const field = fields[name];
    if (isRecord(field) && field.type === "object" && typeof field.description === "string" && field.description.includes("传 null")) {
      fields[name] = { ...field, type: ["object", "null"] };
    }
  }
  const result: Record<string, unknown> = { ...schemas, SurveySettingsUpdateInput: { ...update, properties: fields } };
  // Deployments without AI themes must not advertise them. The v1 writer explicitly points at sections=ai_theme.
  const theme = fields.ai_theme;
  if (!isRecord(theme) || typeof theme.description !== "string" || !theme.description.includes("sections=ai_theme")) return result;
  const read = schemas.SurveySettingsGetInput;
  if (isRecord(read) && isRecord(read.properties)) {
    const sections = read.properties.sections;
    if (isRecord(sections) && typeof sections.description === "string" && !sections.description.includes("ai_theme")) {
      result.SurveySettingsGetInput = { ...read, properties: { ...read.properties, sections: {
        ...sections, description: sections.description + "。读取 AI 外观主题用 ai_theme，页眉和背景图片用 appearance。",
      } } };
    }
  }
  const data = schemas.SurveySettingsGetResult;
  if (isRecord(data) && isRecord(data.properties) && !Object.hasOwn(data.properties, "ai_theme")) {
    result.SurveySettingsGetResult = { ...data, properties: { ...data.properties, ai_theme: {
      type: ["object", "null"], description: "AI 外观主题；不适用时为 null。修改前请读取 versions.ai_theme。",
      properties: {
        current_appearance: { type: "string", enum: ["official", "ai_theme"] },
        theme: { type: ["object", "null"], description: "官方主题时为 null，AI 主题包含 theme_id、name、file_name、css_url 与 editable。" },
      },
    } } };
  }
  return result;
}

/** Some v1 option examples still use text even though the editable field is title. */
function contentEditExamples(examples: unknown[]): unknown[] {
  const corrected = structuredClone(examples);
  const rename = (option: unknown) => {
    if (!isRecord(option) || typeof option.text !== "string" || Object.hasOwn(option, "title")) return;
    option.title = option.text;
    delete option.text;
  };
  for (const example of corrected) {
    if (!isRecord(example) || !isRecord(example.request) || !Array.isArray(example.request.operations)) continue;
    for (const operation of example.request.operations) {
      if (!isRecord(operation)) continue;
      if (operation.op === "update_option") rename(operation.set);
      if (operation.op === "add_options" && Array.isArray(operation.options)) operation.options.forEach(rename);
    }
  }
  return corrected;
}

/** Validate the manifest structure the CLI and MCP adapters depend on. */
export function parseAgentManifest(value: unknown): AgentManifest {
  if (!isRecord(value)) throw new AgentManifestError("manifest must be a JSON object");
  if (!Array.isArray(value.operations) || value.operations.length === 0) {
    throw new AgentManifestError("manifest.operations must be a non-empty array");
  }
  const names = new Set<string>();
  const operations = value.operations.map((raw, index): AgentOperation => {
    if (!isRecord(raw)) throw new AgentManifestError(`operations[${index}] must be an object`);
    const name = raw.name;
    if (typeof name !== "string" || !/^[a-z][a-z0-9_]*$/.test(name)) {
      throw new AgentManifestError(`operations[${index}].name is invalid`);
    }
    if (names.has(name)) throw new AgentManifestError(`duplicate operation ${name}`);
    names.add(name);
    const method = typeof raw.method === "string" ? raw.method.toUpperCase() : "";
    if (!METHODS.has(method)) throw new AgentManifestError(`${name}.method is invalid`);
    if (typeof raw.path !== "string" || !raw.path.startsWith("/")) {
      throw new AgentManifestError(`${name}.path must start with /`);
    }
    const params = isRecord(raw.params) ? raw.params : {};
    const normalized: AgentOperationParams = {
      path: stringList(params.path, `${name}.params.path`),
      query: stringList(params.query, `${name}.params.query`),
      body: stringList(params.body, `${name}.params.body`),
    };
    const placeholders = [...raw.path.matchAll(/\{([^}]+)\}/g)].map((match) => match[1]).sort();
    if (placeholders.join(",") !== [...normalized.path].sort().join(",")) {
      throw new AgentManifestError(`${name}.params.path does not match ${raw.path}`);
    }
    return {
      ...(raw as unknown as AgentOperation),
      name,
      method,
      path: raw.path,
      params: normalized,
      ...(name === "survey_content_edit" && Array.isArray(raw.examples) ? { examples: contentEditExamples(raw.examples) } : {}),
      annotations: isRecord(raw.annotations) ? { ...raw.annotations } : undefined,
    };
  });
  return {
    ...(value as unknown as AgentManifest),
    operations,
    schemas: isRecord(value.schemas) ? clarifySettingsSchemas(value.schemas) : {},
  };
}

let bundled: AgentManifest | undefined;

/** The manifest snapshot shipped with the CLI (dist/capabilities/agent-api.json). */
export function loadBundledAgentManifest(): AgentManifest {
  if (!bundled) {
    const url = new URL("../../capabilities/agent-api.json", import.meta.url);
    bundled = parseAgentManifest(JSON.parse(readFileSync(url, "utf8")) as unknown);
  }
  return bundled;
}

export function findAgentOperation(manifest: AgentManifest, name: string): AgentOperation | undefined {
  return manifest.operations.find((operation) => operation.name === name);
}

export type AgentFetch = (url: string, init: RequestInit) => Promise<Response>;

/** Fetch the live manifest. Throws on transport, HTTP or structure failures. */
export async function fetchAgentManifest(options: {
  baseUrl: string;
  fetchImpl?: AgentFetch;
  timeoutMs?: number;
}): Promise<AgentManifest> {
  const fetchImpl = options.fetchImpl ?? (fetch as AgentFetch);
  const response = await fetchImpl(`${options.baseUrl}${AGENT_MANIFEST_PATH}`, {
    method: "GET",
    headers: {
      Accept: "application/json",
      "X-WJX-Client": CLI_CLIENT_NAME,
      "X-WJX-Client-Version": CLI_CLIENT_VERSION,
    },
    signal: AbortSignal.timeout(options.timeoutMs ?? 5_000),
  });
  if (!response.ok) throw new AgentManifestError(`manifest request failed with HTTP ${response.status}`);
  return parseAgentManifest(JSON.parse(await response.text()) as unknown);
}

/** Prefer the live manifest; any failure silently falls back to the bundled snapshot. */
export async function resolveAgentManifest(options: {
  baseUrl?: string;
  fetchImpl?: AgentFetch;
  timeoutMs?: number;
}): Promise<{ manifest: AgentManifest; source: "remote" | "bundled" }> {
  if (options.baseUrl) {
    try {
      return {
        manifest: await fetchAgentManifest({ ...options, baseUrl: options.baseUrl }),
        source: "remote",
      };
    } catch {
      // The bundled snapshot is the documented offline fallback.
    }
  }
  return { manifest: loadBundledAgentManifest(), source: "bundled" };
}

const REF_PREFIX = "#/schemas/";

/** Inline every `#/schemas/...` reference so MCP clients receive a self-contained schema. */
export function expandSchemaRefs(
  schema: unknown,
  schemas: Record<string, unknown>,
  seen: readonly string[] = [],
): unknown {
  if (Array.isArray(schema)) return schema.map((item) => expandSchemaRefs(item, schemas, seen));
  if (!isRecord(schema)) return schema;
  const ref = schema.$ref;
  if (typeof ref === "string" && ref.startsWith(REF_PREFIX)) {
    const name = ref.slice(REF_PREFIX.length);
    const target = schemas[name];
    const { $ref: _ignored, ...siblings } = schema;
    // A recursive reference cannot be inlined; an open schema keeps it valid.
    if (target === undefined || seen.includes(name)) return expandSchemaRefs(siblings, schemas, seen);
    const expanded = expandSchemaRefs(target, schemas, [...seen, name]);
    return isRecord(expanded)
      ? { ...expanded, ...(expandSchemaRefs(siblings, schemas, seen) as Record<string, unknown>) }
      : expanded;
  }
  return Object.fromEntries(Object.entries(schema).map(([key, value]) => [key, expandSchemaRefs(value, schemas, seen)]));
}

/** The operation input schema as a self-contained JSON Schema object. */
export function operationInputSchema(operation: AgentOperation, manifest: AgentManifest): Record<string, unknown> {
  const expanded = expandSchemaRefs(operation.input_schema ?? { type: "object", properties: {} }, manifest.schemas);
  if (!isRecord(expanded)) return { type: "object", properties: {} };
  return expanded.type === "object" ? expanded : { ...expanded, type: "object" };
}
