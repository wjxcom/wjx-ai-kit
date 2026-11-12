import type { Command } from "commander";
import { type RuntimeStreams } from "../runtime/streams.js";
import type { AgentCommandBinding } from "./bindings.js";
import { type AgentEnvelope } from "./envelope.js";
/**
 * `wjx agent` output contract: every result (success or failure) is the
 * envelope written to stdout, and the exit code is derived from it.
 */
export declare function writeAgentEnvelope(envelope: AgentEnvelope, streams?: RuntimeStreams): number;
/**
 * Lifecycle for API-backed `wjx agent` commands: parse/normalize/validate
 * (pure) → dry-run → credentials → confirmation → request with retries →
 * envelope on stdout. A binding with browserConfirmation and no --confirm-token
 * previews first and lets the user confirm on the wjx.cn page (runBrowserConfirmedWrite).
 */
export declare function runAgentOperationCommand(program: Command, actionCommand: Command, binding: AgentCommandBinding, positional?: Record<string, unknown>, env?: NodeJS.ProcessEnv): Promise<void>;
export declare function runAgentLogin(program: Command, actionCommand: Command, env?: NodeJS.ProcessEnv): Promise<void>;
export declare function runAgentLogout(program: Command, actionCommand: Command, env?: NodeJS.ProcessEnv): Promise<void>;
/** `wjx agent mcp`: stdout belongs to the MCP protocol, so startup failures go to stderr. */
export declare function runAgentMcp(program: Command, actionCommand: Command, env?: NodeJS.ProcessEnv): Promise<void>;
