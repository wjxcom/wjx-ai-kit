import type { Command } from "commander";
import type { RiskLevel } from "./runtime/risk.js";

export interface CommandMetadata {
  path: string;
  risk: RiskLevel;
  identities: Array<"user" | "bot" | "unknown">;
  targetFields: string[];
  /** Agent-facing execution facts are derived here so generated contracts have one source. */
  httpRetryable?: boolean;
  /** Whether the endpoint is safe to replay after a transport failure. */
  idempotent?: boolean;
  consumesQueue?: boolean;
  preRead?: boolean;
  postVerify?: boolean;
  ambiguousTimeout?: "stop-and-report" | "read-after-write";
  maxBatch?: number | null;
  replacedBy?: string;
}

const USER_TARGETS = ["vid", "jid", "username", "uids", "subuser", "sysid", "type", "depts", "tags"];

const metadata: Record<string, CommandMetadata> = {
  "survey.list": { path: "survey.list", risk: "read", identities: ["user", "bot"], targetFields: [], httpRetryable: true, idempotent: true },
  "survey.get": { path: "survey.get", risk: "read", identities: ["user", "bot"], targetFields: ["vid"], httpRetryable: true, idempotent: true },
  "survey.update": { path: "survey.update", risk: "high-risk-write", identities: ["user", "bot"], targetFields: ["vid"], preRead: true, postVerify: true },
  "survey.create": { path: "survey.create", risk: "write", identities: ["user", "bot"], targetFields: ["title"], postVerify: true },
  "survey.create-ai-page": { path: "survey.create-ai-page", risk: "write", identities: ["user", "bot"], targetFields: ["title"], postVerify: true },
  "survey.update-ai-page": { path: "survey.update-ai-page", risk: "high-risk-write", identities: ["user"], targetFields: ["vid", "title"], preRead: true, postVerify: true },
  "survey.delete": { path: "survey.delete", risk: "high-risk-write", identities: ["user"], targetFields: ["vid", "username"], preRead: true, postVerify: true },
  "survey.status": { path: "survey.status", risk: "high-risk-write", identities: ["user"], targetFields: ["vid", "state"], preRead: true, postVerify: true },
  "survey.settings": { path: "survey.settings", risk: "read", identities: ["user", "bot"], targetFields: ["vid"], httpRetryable: true, idempotent: true },
  "survey.update-settings": { path: "survey.update-settings", risk: "high-risk-write", identities: ["user"], targetFields: ["vid"], preRead: true, postVerify: true },
  "survey.tags": { path: "survey.tags", risk: "read", identities: ["user", "bot"], targetFields: ["username"], httpRetryable: true, idempotent: true },
  "survey.tag-details": { path: "survey.tag-details", risk: "read", identities: ["user", "bot"], targetFields: ["tag_id"], httpRetryable: true, idempotent: true },
  "survey.clear-bin": { path: "survey.clear-bin", risk: "high-risk-write", identities: ["user"], targetFields: ["username", "vid"], preRead: true, postVerify: true },
  "survey.upload": { path: "survey.upload", risk: "write", identities: ["user", "bot"], targetFields: ["file_name"] },
  "survey.url": { path: "survey.url", risk: "read", identities: ["user", "bot"], targetFields: ["activity", "mode"], httpRetryable: false, idempotent: true },
  "survey.preview-url": { path: "survey.preview-url", risk: "read", identities: ["user", "bot"], targetFields: ["sid", "vid"], httpRetryable: false, idempotent: true },
  "survey.shortlink": {
    path: "survey.shortlink",
    risk: "read",
    identities: ["user", "bot"],
    targetFields: ["url"],
    httpRetryable: false,
    idempotent: true,
    // Repeating is safe, but there is no server-side post-state to read back
    // after an ambiguous response from the public short-link endpoint.
    ambiguousTimeout: "stop-and-report",
  },
  "response.count": { path: "response.count", risk: "read", identities: ["user", "bot"], targetFields: ["vid"], httpRetryable: true, idempotent: true },
  "response.query": { path: "response.query", risk: "read", identities: ["user", "bot"], targetFields: ["vid", "jid"], httpRetryable: true, idempotent: true },
  "response.realtime": { path: "response.realtime", risk: "read", identities: ["user", "bot"], targetFields: ["vid"], httpRetryable: false, idempotent: false },
  "response.download": { path: "response.download", risk: "read", identities: ["user", "bot"], targetFields: ["vid", "taskid"], httpRetryable: false, idempotent: false },
  "response.submit": { path: "response.submit", risk: "write", identities: ["user", "bot"], targetFields: ["vid"], preRead: true },
  "response.modify": {
    path: "response.modify",
    risk: "high-risk-write",
    identities: ["user"],
    targetFields: ["vid", "jid"],
    preRead: true,
    postVerify: true,
  },
  "response.clear": { path: "response.clear", risk: "high-risk-write", identities: ["user"], targetFields: ["username", "vid"], preRead: true, postVerify: true },
  "response.report": { path: "response.report", risk: "read", identities: ["user", "bot"], targetFields: ["vid", "jid"], httpRetryable: false, idempotent: false },
  "response.winners": { path: "response.winners", risk: "read", identities: ["user", "bot"], targetFields: ["vid"], httpRetryable: true, idempotent: true },
  "response.submit-template": { path: "response.submit-template", risk: "read", identities: ["user", "bot"], targetFields: ["vid"], httpRetryable: true, idempotent: true },
  "response.360-report": { path: "response.360-report", risk: "read", identities: ["user", "bot"], targetFields: ["vid", "taskid"], httpRetryable: false, idempotent: false },
  "contacts.query": { path: "contacts.query", risk: "read", identities: ["user", "bot"], targetFields: ["uid", "corpid"], httpRetryable: true, idempotent: true },
  "contacts.add": { path: "contacts.add", risk: "write", identities: ["user"], targetFields: ["corpid"] },
  "contacts.delete": { path: "contacts.delete", risk: "high-risk-write", identities: ["user"], targetFields: ["uids", "corpid"] },
  "department.list": { path: "department.list", risk: "read", identities: ["user", "bot"], targetFields: ["corpid"], httpRetryable: true, idempotent: true },
  "department.add": { path: "department.add", risk: "write", identities: ["user"], targetFields: ["corpid"] },
  "department.modify": { path: "department.modify", risk: "write", identities: ["user"], targetFields: ["corpid"] },
  "department.delete": { path: "department.delete", risk: "high-risk-write", identities: ["user"], targetFields: ["type", "depts", "corpid"] },
  "admin.add": { path: "admin.add", risk: "write", identities: ["user"], targetFields: ["corpid"] },
  "admin.delete": { path: "admin.delete", risk: "high-risk-write", identities: ["user"], targetFields: ["uids", "corpid"] },
  "admin.restore": { path: "admin.restore", risk: "write", identities: ["user"], targetFields: ["uids", "corpid"] },
  "account.list": { path: "account.list", risk: "read", identities: ["user", "bot"], targetFields: ["subuser"], httpRetryable: true, idempotent: true },
  "account.add": { path: "account.add", risk: "write", identities: ["user"], targetFields: ["subuser"] },
  "account.modify": { path: "account.modify", risk: "write", identities: ["user"], targetFields: ["subuser"] },
  "account.delete": { path: "account.delete", risk: "high-risk-write", identities: ["user"], targetFields: ["subuser"] },
  "account.restore": { path: "account.restore", risk: "write", identities: ["user"], targetFields: ["subuser"] },
  "tag.list": { path: "tag.list", risk: "read", identities: ["user", "bot"], targetFields: ["corpid"], httpRetryable: true, idempotent: true },
  "tag.add": { path: "tag.add", risk: "write", identities: ["user"], targetFields: ["corpid"] },
  "tag.modify": { path: "tag.modify", risk: "write", identities: ["user"], targetFields: ["tp_id", "corpid"] },
  "tag.delete": { path: "tag.delete", risk: "high-risk-write", identities: ["user"], targetFields: ["type", "tags", "corpid"] },
  "user-system.add-participants": { path: "user-system.add-participants", risk: "write", identities: ["user"], targetFields: ["sysid"] },
  "user-system.modify-participants": { path: "user-system.modify-participants", risk: "write", identities: ["user"], targetFields: ["sysid"] },
  "user-system.delete-participants": { path: "user-system.delete-participants", risk: "high-risk-write", identities: ["user"], targetFields: ["uids", "sysid"] },
  "user-system.bind": { path: "user-system.bind", risk: "write", identities: ["user"], targetFields: ["vid", "sysid"] },
  "user-system.query-binding": { path: "user-system.query-binding", risk: "read", identities: ["user", "bot"], targetFields: ["vid", "sysid"], httpRetryable: true, idempotent: true },
  "user-system.query-surveys": { path: "user-system.query-surveys", risk: "read", identities: ["user", "bot"], targetFields: ["uid", "sysid"], httpRetryable: true, idempotent: true },
  // Local and composite surfaces are still declared so Catalog, help and
  // policy tooling see the complete public command graph.
  "survey.jsonl-template": { path: "survey.jsonl-template", risk: "read", identities: ["user", "bot"], targetFields: ["type"] },
  "analytics.decode": { path: "analytics.decode", risk: "read", identities: ["user", "bot"], targetFields: [], httpRetryable: false, idempotent: true },
  "analytics.nps": { path: "analytics.nps", risk: "read", identities: ["user", "bot"], targetFields: [], httpRetryable: false, idempotent: true },
  "analytics.csat": { path: "analytics.csat", risk: "read", identities: ["user", "bot"], targetFields: [], httpRetryable: false, idempotent: true },
  "analytics.anomalies": { path: "analytics.anomalies", risk: "read", identities: ["user", "bot"], targetFields: [], httpRetryable: false, idempotent: true },
  "analytics.compare": { path: "analytics.compare", risk: "read", identities: ["user", "bot"], targetFields: [], httpRetryable: false, idempotent: true },
  "analytics.decode-push": { path: "analytics.decode-push", risk: "read", identities: ["user", "bot"], targetFields: [], httpRetryable: false, idempotent: true },
  "sso.subaccount-url": { path: "sso.subaccount-url", risk: "read", identities: ["user", "bot"], targetFields: ["subuser"] },
  "sso.user-system-url": { path: "sso.user-system-url", risk: "read", identities: ["user", "bot"], targetFields: ["system_id", "u"] },
  "sso.partner-url": { path: "sso.partner-url", risk: "read", identities: ["user", "bot"], targetFields: ["username"] },
  "completion.bash": { path: "completion.bash", risk: "read", identities: ["user", "bot"], targetFields: [] },
  "completion.zsh": { path: "completion.zsh", risk: "read", identities: ["user", "bot"], targetFields: [] },
  "completion.fish": { path: "completion.fish", risk: "read", identities: ["user", "bot"], targetFields: [] },
  "completion.install": { path: "completion.install", risk: "write", identities: ["user"], targetFields: [] },
  "reference": { path: "reference", risk: "read", identities: ["user", "bot"], targetFields: [] },
  "schema": { path: "schema", risk: "read", identities: ["user", "bot"], targetFields: [] },
  "api": { path: "api", risk: "write", identities: ["user", "bot"], targetFields: ["service", "action"] },
  "skill.install": { path: "skill.install", risk: "write", identities: ["user"], targetFields: ["targetDir"] },
  "skill.update": { path: "skill.update", risk: "write", identities: ["user"], targetFields: ["targetDir"] },
  "skill.install-ppt": { path: "skill.install-ppt", risk: "write", identities: ["user"], targetFields: ["targetDir"] },
  "skill.update-ppt": { path: "skill.update-ppt", risk: "write", identities: ["user"], targetFields: ["targetDir"] },
  "init": { path: "init", risk: "write", identities: ["user"], targetFields: [] },
  "update": { path: "update", risk: "write", identities: ["user"], targetFields: [] },
  // Agent API commands are not OpenAPI catalog actions: the operation contract
  // comes from the Agent API manifest. Metadata only drives confirmation and
  // policy; transport retries are implemented by the agent client.
  "agent.capabilities": { path: "agent.capabilities", risk: "read", identities: ["user", "bot"], targetFields: ["qtypes"], httpRetryable: true, idempotent: true },
  "agent.survey.create": { path: "agent.survey.create", risk: "write", identities: ["user", "bot"], targetFields: [] },
  "agent.survey.copy": { path: "agent.survey.copy", risk: "write", identities: ["user", "bot"], targetFields: ["survey_id", "title", "target_account"] },
  "agent.survey.publish": { path: "agent.survey.publish", risk: "high-risk-write", identities: ["user"], targetFields: ["survey_id"] },
  "agent.survey.get": { path: "agent.survey.get", risk: "read", identities: ["user", "bot"], targetFields: ["survey_id"], httpRetryable: true, idempotent: true },
  "agent.survey.content.get": { path: "agent.survey.content.get", risk: "read", identities: ["user", "bot"], targetFields: ["survey_id"], httpRetryable: true, idempotent: true },
  "agent.survey.content.edit": { path: "agent.survey.content.edit", risk: "high-risk-write", identities: ["user"], targetFields: ["survey_id"] },
  "agent.survey.content.restore": { path: "agent.survey.content.restore", risk: "high-risk-write", identities: ["user"], targetFields: ["survey_id"] },
  "agent.survey.settings.get": { path: "agent.survey.settings.get", risk: "read", identities: ["user", "bot"], targetFields: ["survey_id", "sections"], httpRetryable: true, idempotent: true },
  "agent.survey.settings.update": { path: "agent.survey.settings.update", risk: "high-risk-write", identities: ["user"], targetFields: ["survey_id"] },
  "agent.survey.pause": { path: "agent.survey.pause", risk: "high-risk-write", identities: ["user"], targetFields: ["survey_id"] },
  "agent.survey.delete": { path: "agent.survey.delete", risk: "high-risk-write", identities: ["user"], targetFields: ["survey_id"] },
  "agent.survey.list": { path: "agent.survey.list", risk: "read", identities: ["user", "bot"], targetFields: ["keyword", "survey_id"], httpRetryable: true, idempotent: true },
  "agent.survey.content.history": { path: "agent.survey.content.history", risk: "read", identities: ["user", "bot"], targetFields: ["survey_id"], httpRetryable: true, idempotent: true },
  "agent.survey.analysis.prepare": { path: "agent.survey.analysis.prepare", risk: "write", identities: ["user", "bot"], targetFields: ["survey_id"] },
  "agent.survey.analysis.get": { path: "agent.survey.analysis.get", risk: "read", identities: ["user", "bot"], targetFields: ["survey_id", "task_id"], httpRetryable: true, idempotent: true },
  "agent.homepage.create": { path: "agent.homepage.create", risk: "write", identities: ["user", "bot"], targetFields: ["title"] },
  "agent.homepage.get": { path: "agent.homepage.get", risk: "read", identities: ["user", "bot"], targetFields: ["survey_id", "version_id"], httpRetryable: true, idempotent: true },
  "agent.homepage.update": { path: "agent.homepage.update", risk: "high-risk-write", identities: ["user"], targetFields: ["survey_id", "title"] },
  "agent.homepage.publish": { path: "agent.homepage.publish", risk: "high-risk-write", identities: ["user"], targetFields: ["survey_id", "version_id", "title"] },
  "agent.homepage.versions": { path: "agent.homepage.versions", risk: "read", identities: ["user", "bot"], targetFields: ["survey_id"], httpRetryable: true, idempotent: true },
  "agent.points.get": { path: "agent.points.get", risk: "read", identities: ["user", "bot"], targetFields: [], httpRetryable: true, idempotent: true },
  "agent.points.transactions": { path: "agent.points.transactions", risk: "read", identities: ["user", "bot"], targetFields: ["period", "survey_id"], httpRetryable: true, idempotent: true },
  "agent.points.usage": { path: "agent.points.usage", risk: "read", identities: ["user", "bot"], targetFields: ["group_by", "period"], httpRetryable: true, idempotent: true },
  "agent.asset.upload": { path: "agent.asset.upload", risk: "write", identities: ["user", "bot"], targetFields: ["file_name", "purpose", "survey_id"] },
  "agent.asset.complete": { path: "agent.asset.complete", risk: "write", identities: ["user", "bot"], targetFields: ["upload_id"] },
  "agent.asset.get": { path: "agent.asset.get", risk: "read", identities: ["user", "bot"], targetFields: ["asset_id"], httpRetryable: true, idempotent: true },
  "agent.asset.gallery": { path: "agent.asset.gallery", risk: "read", identities: ["user", "bot"], targetFields: [], httpRetryable: true, idempotent: true },
  "agent.asset.media": { path: "agent.asset.media", risk: "read", identities: ["user", "bot"], targetFields: ["kind"], httpRetryable: true, idempotent: true },
  "agent.asset.import": { path: "agent.asset.import", risk: "write", identities: ["user", "bot"], targetFields: ["url", "name"] },
  "agent.company.settings.get": { path: "agent.company.settings.get", risk: "read", identities: ["user", "bot"], targetFields: [], httpRetryable: true, idempotent: true },
  "agent.company.settings.update": { path: "agent.company.settings.update", risk: "high-risk-write", identities: ["user"], targetFields: [] },
  "agent.login": { path: "agent.login", risk: "write", identities: ["user"], targetFields: [] },
  "agent.survey.logic.get": { path: "agent.survey.logic.get", risk: "read", identities: ["user", "bot"], targetFields: ["survey_id"] },
  "agent.survey.logic.set": { path: "agent.survey.logic.set", risk: "high-risk-write", identities: ["user"], targetFields: ["survey_id"] },
  "agent.survey.source.list": { path: "agent.survey.source.list", risk: "read", identities: ["user", "bot"], targetFields: ["survey_id"] },
  "agent.survey.source.create": { path: "agent.survey.source.create", risk: "write", identities: ["user"], targetFields: ["survey_id"] },
  "agent.survey.source.delete": { path: "agent.survey.source.delete", risk: "high-risk-write", identities: ["user"], targetFields: ["survey_id"] },
  "agent.survey.source.handler-set": { path: "agent.survey.source.handler-set", risk: "high-risk-write", identities: ["user"], targetFields: ["survey_id"] },
  "agent.survey.source.password-set": { path: "agent.survey.source.password-set", risk: "high-risk-write", identities: ["user"], targetFields: ["survey_id"] },
  "agent.survey.source.features-set": { path: "agent.survey.source.features-set", risk: "high-risk-write", identities: ["user"], targetFields: ["survey_id"] },
  "agent.survey.predefine-params.get": { path: "agent.survey.predefine-params.get", risk: "read", identities: ["user", "bot"], targetFields: ["survey_id"] },
  "agent.survey.quota.get": { path: "agent.survey.quota.get", risk: "read", identities: ["user", "bot"], targetFields: ["survey_id"] },
  "agent.survey.quota.set": { path: "agent.survey.quota.set", risk: "high-risk-write", identities: ["user"], targetFields: ["survey_id"] },
  "agent.survey.report.get": { path: "agent.survey.report.get", risk: "read", identities: ["user", "bot"], targetFields: ["survey_id", "kind"] },
  "agent.response.import": { path: "agent.response.import", risk: "high-risk-write", identities: ["user"], targetFields: ["survey_id", "title"] },
  "agent.response.notes": { path: "agent.response.notes", risk: "read", identities: ["user", "bot"], targetFields: ["survey_id"] },
  "agent.response.annotate": { path: "agent.response.annotate", risk: "high-risk-write", identities: ["user"], targetFields: ["survey_id"] },
  "agent.image.generate": { path: "agent.image.generate", risk: "write", identities: ["user", "bot"], targetFields: ["task_id"] },
  "agent.user.ai-themes": { path: "agent.user.ai-themes", risk: "read", identities: ["user", "bot"], targetFields: [] },
  "agent.logout": { path: "agent.logout", risk: "write", identities: ["user"], targetFields: [] },
  "agent.mcp": { path: "agent.mcp", risk: "write", identities: ["user", "bot"], targetFields: [] },
  "diagnostics.whoami": { path: "diagnostics.whoami", risk: "read", identities: ["user", "bot"], targetFields: [] },
  "diagnostics.doctor": { path: "diagnostics.doctor", risk: "read", identities: ["user", "bot"], targetFields: [] },
  "whoami": { path: "whoami", risk: "read", identities: ["user", "bot"], targetFields: [] },
  "doctor": { path: "doctor", risk: "read", identities: ["user", "bot"], targetFields: [] },
};

const replacements: Record<string, string> = {
  "survey.list": "survey list", "survey.get": "survey get", "survey.create": "survey create",
  "survey.update": "survey logic set", "survey.delete": "survey delete",
  "survey.status": "survey publish / pause / delete", "survey.settings": "survey settings get",
  "survey.update-settings": "survey settings update", "survey.upload": "asset upload",
  "survey.create-ai-page": "homepage create", "survey.update-ai-page": "homepage update",
  "response.count": "survey get",
};
for (const [command, replacement] of Object.entries(replacements)) metadata[command].replacedBy = `wjx agent ${replacement}`;

export const COMMAND_METADATA: Readonly<Record<string, CommandMetadata>> = Object.freeze(metadata);

export function addReplacementHelp(group: Command): void {
  for (const command of group.commands) {
    const { replacedBy } = getCommandMetadata(getCommandPath(command));
    if (replacedBy) command.addHelpText("after", `\n对应智能体 API 命令：${replacedBy}。优先使用 AgentToken。主账号在功能不支持或令牌权限不足时可自动切换到单独授权的 ApiKey。子账号仅使用 AgentToken。\n`);
  }
}

export interface AgentExecutionFacts {
  httpRetryable: boolean;
  idempotent: boolean;
  consumesQueue: boolean;
  preRead: boolean;
  postVerify: boolean;
  ambiguousTimeout: "stop-and-report" | "read-after-write";
  maxBatch: number | null;
}

/** Derive Agent facts from command ownership and existing risk annotations. */
export function getAgentExecutionFacts(entry: CommandMetadata): AgentExecutionFacts {
  const queue = entry.path === "response.realtime";
  // Facts are fail-closed when a command has not declared its transport
  // semantics. Risk alone cannot prove replay safety or verification.
  const idempotent = entry.idempotent ?? false;
  return {
    // HTTP retries are opt-in per endpoint. A read risk alone is not enough.
    httpRetryable: entry.httpRetryable ?? false,
    idempotent,
    consumesQueue: entry.consumesQueue ?? queue,
    preRead: entry.preRead ?? false,
    postVerify: entry.postVerify ?? false,
    ambiguousTimeout: entry.ambiguousTimeout ?? (idempotent ? "read-after-write" : "stop-and-report"),
    maxBatch: entry.maxBatch ?? null,
  };
}

export function getCommandMetadata(path: string, input?: Record<string, unknown>): CommandMetadata {
  // Raw catalog calls also accept untyped parameters. Only explicit false is a definite draft.
  if (input?.publish !== undefined && input.publish !== false && (path === "survey.create" || path === "survey.create-ai-page")) {
    return { ...COMMAND_METADATA[path], risk: "high-risk-write" };
  }
  return COMMAND_METADATA[path] ?? {
    path,
    // Unregistered commands are conservatively treated as ordinary writes.
    risk: "write",
    identities: ["unknown"],
    targetFields: USER_TARGETS,
  };
}

export function listHighRiskCommands(): string[] {
  return Object.values(COMMAND_METADATA)
    .filter((entry) => entry.risk === "high-risk-write")
    .map((entry) => entry.path)
    .sort();
}

export function getCommandPath(command: Command): string {
  const names: string[] = [];
  let current: Command | undefined = command;
  while (current) {
    names.unshift(current.name());
    current = current.parent ?? undefined;
  }
  return names.length > 1 ? names.slice(1).join(".") : names[0] ?? "";
}
