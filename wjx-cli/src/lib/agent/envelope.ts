import { detectUpgradeRequirement, formatUpgradeHint } from "../errors.js";

export const NEXT_ACTION_TYPES = ["fix_input", "retry", "call", "user_action", "reauthorize", "ask_user", "stop"] as const;
export type NextActionType = typeof NEXT_ACTION_TYPES[number];

export interface AgentNextAction {
  type: string;
  hint?: string;
  [key: string]: unknown;
}

export interface AgentPreview {
  kind?: string;
  label?: string;
  url?: string;
  audience?: string;
  requires_login?: boolean;
  [key: string]: unknown;
}

/** The Agent API response envelope. Unknown fields are preserved untouched. */
export interface AgentEnvelope {
  ok: boolean;
  code: string;
  message?: string;
  write_state?: string;
  retryable?: boolean;
  retry_after_seconds?: number;
  data?: unknown;
  previews?: AgentPreview[];
  errors?: unknown[];
  warnings?: unknown[];
  next_actions?: AgentNextAction[];
  request_id?: string;
  /** Error log id when the server logged this request (server-side failures, warned successes); quote it to support. */
  error_id?: string;
  [key: string]: unknown;
}

export function isAgentEnvelope(value: unknown): value is AgentEnvelope {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value)
    && typeof (value as { ok?: unknown }).ok === "boolean"
    && typeof (value as { code?: unknown }).code === "string";
}

/** Unknown next action types must be handled as `stop`. */
export function normalizeNextActionType(type: unknown): NextActionType {
  return (NEXT_ACTION_TYPES as readonly unknown[]).includes(type) ? type as NextActionType : "stop";
}

/** Exit codes used only by the `wjx agent` command group. */
export const AGENT_EXIT_CODES = Object.freeze({
  ok: 0,
  other: 1,
  fixInput: 2,
  reauthorize: 3,
  retryable: 4,
  writeUnknown: 5,
});

const REAUTHORIZE_CODES = new Set(["AUTH_REQUIRED", "TOKEN_EXPIRED", "INSUFFICIENT_SCOPE"]);
const FIX_INPUT_CODES = new Set(["REQUEST_INVALID", "SURVEY_INVALID", "IDEMPOTENCY_KEY_REUSED", "PAYLOAD_TOO_LARGE", "UNSUPPORTED_MEDIA_TYPE"]);

/** Precedence: write outcome unknown → reauthorize → retryable → fix input → other. */
export function agentExitCode(envelope: AgentEnvelope): number {
  if (envelope.ok === true) return AGENT_EXIT_CODES.ok;
  if (envelope.write_state === "unknown") return AGENT_EXIT_CODES.writeUnknown;
  const first = Array.isArray(envelope.next_actions) && envelope.next_actions.length > 0
    ? normalizeNextActionType(envelope.next_actions[0]?.type)
    : undefined;
  if (REAUTHORIZE_CODES.has(envelope.code) || first === "reauthorize") return AGENT_EXIT_CODES.reauthorize;
  if (envelope.retryable === true) return AGENT_EXIT_CODES.retryable;
  if (FIX_INPUT_CODES.has(envelope.code) || first === "fix_input") return AGENT_EXIT_CODES.fixInput;
  return AGENT_EXIT_CODES.other;
}

/** Build a client-side envelope (no server response). Empty fields are omitted like server envelopes. */
export function localEnvelope(input: {
  code: string;
  message: string;
  writeState?: "not_written" | "unknown";
  retryable?: boolean;
  data?: Record<string, unknown>;
  nextActions?: AgentNextAction[];
  warnings?: Array<{ code: string; message: string }>;
}): AgentEnvelope {
  return {
    ok: false,
    code: input.code,
    message: input.message,
    ...(input.writeState ? { write_state: input.writeState } : {}),
    retryable: input.retryable === true,
    ...(input.data && Object.keys(input.data).length > 0 ? { data: input.data } : {}),
    ...(input.warnings && input.warnings.length > 0 ? { warnings: input.warnings } : {}),
    ...(input.nextActions && input.nextActions.length > 0 ? { next_actions: input.nextActions } : {}),
  };
}

/** Successful client-side envelope for local commands such as login/logout. */
export function localSuccess(message: string, data?: Record<string, unknown>, warnings?: Array<{ code: string; message: string }>): AgentEnvelope {
  return {
    ok: true,
    code: "OK",
    message,
    ...(data && Object.keys(data).length > 0 ? { data } : {}),
    ...(warnings && warnings.length > 0 ? { warnings } : {}),
  };
}

/** Reuse the CLI upgrade recognition for `UPGRADE_REQUIRED` envelopes. */
export function upgradeHint(envelope: AgentEnvelope): string | undefined {
  if (envelope.ok) return undefined;
  const upgrade = detectUpgradeRequirement(envelope.code, envelope.data);
  return upgrade ? formatUpgradeHint(upgrade) ?? "请升级 wjx-cli" : undefined;
}

/** One paragraph for humans and models: message, then each next action hint. */
export function envelopeText(envelope: AgentEnvelope): string {
  const lines: string[] = [];
  if (typeof envelope.message === "string" && envelope.message.trim()) lines.push(envelope.message.trim());
  else lines.push(envelope.ok ? "操作成功。" : `操作失败（${envelope.code}）。`);
  for (const action of envelope.next_actions ?? []) {
    if (!action || typeof action !== "object") continue;
    const hint = typeof action.hint === "string" ? action.hint.trim() : "";
    if (hint) lines.push(`下一步（${normalizeNextActionType(action.type)}）：${hint}`);
  }
  const upgrade = upgradeHint(envelope);
  if (upgrade && !lines.some((line) => line.includes(upgrade))) lines.push(upgrade);
  return lines.join("\n");
}
