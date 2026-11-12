export declare const NEXT_ACTION_TYPES: readonly ["fix_input", "retry", "call", "user_action", "reauthorize", "ask_user", "stop"];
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
export declare function isAgentEnvelope(value: unknown): value is AgentEnvelope;
/** Unknown next action types must be handled as `stop`. */
export declare function normalizeNextActionType(type: unknown): NextActionType;
/** Exit codes used only by the `wjx agent` command group. */
export declare const AGENT_EXIT_CODES: Readonly<{
    ok: 0;
    other: 1;
    fixInput: 2;
    reauthorize: 3;
    retryable: 4;
    writeUnknown: 5;
}>;
/** Precedence: write outcome unknown → reauthorize → retryable → fix input → other. */
export declare function agentExitCode(envelope: AgentEnvelope): number;
/** Build a client-side envelope (no server response). Empty fields are omitted like server envelopes. */
export declare function localEnvelope(input: {
    code: string;
    message: string;
    writeState?: "not_written" | "unknown";
    retryable?: boolean;
    data?: Record<string, unknown>;
    nextActions?: AgentNextAction[];
    warnings?: Array<{
        code: string;
        message: string;
    }>;
}): AgentEnvelope;
/** Successful client-side envelope for local commands such as login/logout. */
export declare function localSuccess(message: string, data?: Record<string, unknown>, warnings?: Array<{
    code: string;
    message: string;
}>): AgentEnvelope;
/** Reuse the CLI upgrade recognition for `UPGRADE_REQUIRED` envelopes. */
export declare function upgradeHint(envelope: AgentEnvelope): string | undefined;
/** One paragraph for humans and models: message, then each next action hint. */
export declare function envelopeText(envelope: AgentEnvelope): string;
