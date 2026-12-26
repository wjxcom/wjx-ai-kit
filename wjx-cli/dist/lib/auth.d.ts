import { type WjxCredentials } from "wjx-api-sdk";
import { type ResolvedProfile } from "./profiles.js";
export type ApiService = "default" | "user-system" | "subuser" | "contacts";
export declare function getProfileApiUrl(profile: {
    readonly baseUrl?: unknown;
}, service?: ApiService): string | undefined;
export declare function getProfileBaseUrl(profile: {
    readonly baseUrl?: unknown;
}): string | undefined;
/** Add profile-only routing defaults without mutating process-wide state. */
export declare function applyProfileDefaults<T extends Record<string, unknown>>(input: T, profile: {
    readonly corpId?: unknown;
}): T;
export declare function applyProfileCredentials(credentials: WjxCredentials, profile: {
    readonly baseUrl?: unknown;
    readonly corpId?: unknown;
}): WjxCredentials;
type CredentialOptions = {
    apiKey?: string;
    profile?: string;
};
/** Shown when an OpenAPI-only request has no usable key. A supplied key is still judged by the server. */
export declare const ENTERPRISE_ONLY_HINT = "\u6B64\u529F\u80FD\u57FA\u4E8E\u5F00\u653E\u63A5\u53E3\uFF08OpenAPI\uFF09\uFF0C\u53EA\u6709\u4F01\u4E1A\u7248\u80FD\u4F7F\u7528 ApiKey\u3002\u514D\u8D39\u7248\u3001\u4E13\u4E1A\u7248\u8BF7\u6539\u7528 wjx agent \u547D\u4EE4\uFF0C\u6216\u5347\u7EA7\u5230\u4F01\u4E1A\u7248\u540E\u4F7F\u7528\u3002";
/**
 * Let the server refuse a configured key that belongs to another company than the token, so that one
 * session never reads or writes two companies. A key or profile named in the command itself is the
 * caller's choice. Older servers do not report `company_id`; the credentials are then used as before.
 */
export declare function bindTokenCompany(credentials: WjxCredentials, account: {
    company_id?: number;
} | undefined, options: CredentialOptions): WjxCredentials;
/**
 * Added when the refused command reads response rows: `wjx agent` has no command of the same name, so
 * callers used to go back to the user empty-handed or start the analysis job unasked. It writes files
 * on the server, hence "先告诉用户". It follows the same sentence whether or not a token is configured;
 * `wjx agent` prints how to log in when there is none.
 */
export declare const RESPONSE_DATA_HINT = "\u7B54\u5377\u6570\u636E\u53EF\u7528 wjx agent survey analysis prepare \u751F\u6210\u4E0B\u8F7D\u94FE\u63A5\uFF08\u81F3\u5C11 5 \u4EFD\u6709\u6548\u7B54\u5377\uFF09\uFF0C\u8BF7\u5148\u544A\u8BC9\u7528\u6237\uFF0C\u540C\u610F\u540E\u518D\u6267\u884C\u3002";
/**
 * Wording for an OpenAPI-only request that has no key. A free or professional main account cannot
 * obtain or use a key at all, so it gets that sentence alone (RPD 第 5 节的文案); every other account
 * keeps the existing wording in `existing`. Only the server can tell, so this reads
 * `openapi_key_allowed` together with `is_sub_account` and never infers it from `account.plan`.
 *
 * This runs on a path that is about to fail, so the lookup is one read, capped at
 * `NO_API_KEY_LOOKUP_TIMEOUT_MS` and never retried: without a token, on any failure, or when the
 * account cannot be identified the existing wording is returned unchanged.
 *
 * `command` is the metadata path of the refused command; the two that read response rows also get
 * `RESPONSE_DATA_HINT`.
 */
export declare function noApiKeyMessage(token: string | undefined, existing: string, command?: string): Promise<string>;
export declare function inspectApiKey(globalOpts: CredentialOptions): {
    profile: ResolvedProfile;
    credentials?: WjxCredentials;
    source?: string;
};
/**
 * Guard OpenAPI-only commands as well as raw API calls. A supplied key is not proof of the Agent user's role.
 * `command` is the metadata path, used only to word the missing-key error.
 */
export declare function getCredentials(globalOpts: CredentialOptions, supplied?: WjxCredentials, command?: string): Promise<WjxCredentials>;
export {};
