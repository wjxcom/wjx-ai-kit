import type { Readable, Writable } from "node:stream";
import { type AgentExecuteOptions, type AgentExecuteResult } from "./client.js";
import type { AgentOperation } from "./manifest.js";
/** Formal attempts after the user says the page is confirmed; then the command exits with the server's answer. */
export declare const MAX_BROWSER_CONFIRM_ATTEMPTS = 3;
export interface BrowserConfirmedWriteOptions {
    operation: AgentOperation;
    /** A configured website may differ from both the API and the account's own domain. */
    siteBaseUrl?: string;
    /** Arguments of the formal call without dry_run and confirm_token (if_match only when the user gave it). */
    args: Record<string, unknown>;
    execute: AgentExecuteOptions;
    /** `wjx agent ...` words of the command, used in the rerun hint (e.g. "agent survey delete"). */
    commandWords: string;
    /** stdin is a terminal and --non-interactive is not set: wait for the user instead of returning the link. */
    interactive: boolean;
    /** Local confirmation (--yes, or the terminal y/N prompt) and policy; throws when declined. */
    confirm: () => Promise<unknown>;
    /** Error thrown when the user cancels at the browser prompt (same as declining the y/N prompt). */
    cancelled: () => Error;
    input: Readable;
    output: Writable;
}
export interface BrowserConfirmedWriteResult extends AgentExecuteResult {
    /** The flow already told the user on stderr what to do next. */
    hinted: boolean;
}
/** The command that completes the write once the user has confirmed in the browser. */
export declare function rerunCommand(commandWords: string, surveyId: string, ifMatch: string | undefined, token: string): string;
/**
 * Formal write that needs a confirm_token issued by its own dry_run (survey_delete):
 * preview → (already in the target state: done) → local confirmation → the user confirms the
 * token on the wjx.cn page → formal call with if_match and confirm_token.
 * Without a terminal the link and token are returned instead of waiting.
 */
export declare function runBrowserConfirmedWrite(options: BrowserConfirmedWriteOptions): Promise<BrowserConfirmedWriteResult>;
