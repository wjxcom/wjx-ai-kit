import { type AgentTokenResolution } from "./credentials.js";
import { type AgentEnvelope } from "./envelope.js";
/** Preserve the server's diagnosis: changing a PAT cannot grant an account management rights. */
export declare function withPublishGuidance(envelope: AgentEnvelope, operation: string, options?: {
    env?: NodeJS.ProcessEnv;
    profile?: string;
    baseUrl?: string;
}): AgentEnvelope;
/** No usable Agent API token; the OpenAPI ApiKey is deliberately not a fallback. */
export declare function missingTokenEnvelope(credential: AgentTokenResolution, isWrite: boolean, scope?: string, env?: NodeJS.ProcessEnv, profile?: string): AgentEnvelope;
export interface ErrorEnvelopeOptions {
    /** The command would have written through the API; adds write_state: not_written. */
    isWrite?: boolean;
    /** Credential commands may have already checked the account, so omit the pre-send note. */
    local?: boolean;
}
/** Convert a pre-send failure into an envelope whose code drives the agent exit code. */
export declare function errorEnvelope(error: unknown, options?: ErrorEnvelopeOptions): AgentEnvelope;
/**
 * Extra guidance for the server-side confirmation of a write (confirm_token of survey_delete, and of
 * survey_publish / ai_homepage_publish when the account requires publish confirmation):
 * CONFIRMATION_REQUIRED (the user has not confirmed on the wjx.cn page yet) and
 * CONFIRMATION_INVALID (expired, used or stale token). `cli` is the stderr line of `wjx agent`;
 * `mcp` is appended to the tool result text of `wjx agent mcp`.
 */
export declare function confirmationHint(envelope: AgentEnvelope, surface: "cli" | "mcp", operationName?: string): string | undefined;
