import { readFileSync } from "node:fs";
import { COMMAND_METADATA } from "../command-metadata.js";
import type { RiskLevel } from "../runtime/risk.js";
import { AgentInputError } from "./client.js";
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

/** Read the survey request file; its JSON object is sent as the request body unchanged. */
export function readSurveyRequestFile(value: unknown): Record<string, unknown> {
  const file = optionalString(value, "--file");
  if (!file || !file.trim()) throw new AgentInputError("必须用 --file 指定问卷 JSON 文件（{\"survey\": {...}, \"questions\": [...]}）");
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
    throw new AgentInputError("--file 必须是 JSON 对象，形如 {\"survey\": {...}, \"questions\": [...]}");
  }
  return parsed as Record<string, unknown>;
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
    params: { path: ["survey_id"], query: [], body: ["title", "dry_run"] },
    sources: { survey_id: "<survey_id>", title: "--title", dry_run: "--validate-only" },
    idempotencyKey: true,
    buildArgs: (values) => compact({
      survey_id: requiredId(values.survey_id),
      title: optionalString(values.title, "--title"),
      dry_run: values.validateOnly === true ? true : undefined,
    }),
  },
  {
    command: "agent.survey.publish",
    operation: "survey_publish",
    params: { path: ["survey_id"], query: [], body: [] },
    sources: { survey_id: "<survey_id>" },
    idempotencyKey: false,
    buildArgs: (values) => ({ survey_id: requiredId(values.survey_id) }),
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
