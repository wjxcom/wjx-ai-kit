/** Environment variable holding an Agent API token (PAT or site access token). */
export declare const AGENT_TOKEN_ENV = "WJX_TOKEN";
/** Optional override for the file written by `wjx agent login`. */
export declare const AGENT_TOKEN_PATH_ENV = "WJX_AGENT_TOKEN_PATH";
export declare const MAIN_ACCOUNT_SETUP = "\u4E3B\u8D26\u53F7\u5EFA\u8BAE\u540C\u65F6\u914D\u7F6E AgentToken \u548C ApiKey\u3002\u53EA\u4F7F\u7528\u667A\u80FD\u4F53 API \u6216 OpenAPI \u65F6\uFF0C\u6309\u9700\u914D\u7F6E\u5BF9\u5E94\u7684\u4E00\u79CD\u5373\u53EF\u3002";
export declare function scopeName(scope: string): string;
/** Use the configured website for the user-facing link only. The API endpoint is independent. */
export declare function agentTokenSetup(options?: {
    env?: NodeJS.ProcessEnv;
    profile?: string;
    baseUrl?: string;
    scope?: string;
}): {
    url: string;
    hint: string;
};
export declare const PAT_PREFIX = "wjx_pat_";
export declare const PAT_RANDOM_LENGTH = 43;
export declare const PAT_CHECKSUM_LENGTH = 6;
/** PAT checksum: CRC32 of prefix + random part, base62, left-padded to 6 characters. */
export declare function patChecksum(body: string): string;
/** Return a reason when the value is not a well-formed PAT; never echoes the value. */
export declare function personalAccessTokenProblem(token: string): string | undefined;
export declare function getAgentTokenPath(env?: NodeJS.ProcessEnv): string;
export type AgentTokenResolution = {
    token: string;
    source: "env" | "file";
} | {
    token?: undefined;
    source: "missing" | "invalid-file" | "unreadable-file";
    path: string;
};
/** A configured token file needs attention; absence alone permits offline previews. */
export declare function savedTokenProblem(credential: AgentTokenResolution): string | undefined;
/** `WJX_TOKEN` wins over the saved PAT. The OpenAPI ApiKey is never consulted. */
export declare function resolveAgentToken(env?: NodeJS.ProcessEnv): AgentTokenResolution;
/** Persist the PAT with the same atomic, owner-only write used for ~/.wjxrc. */
export declare function saveAgentToken(token: string, env?: NodeJS.ProcessEnv): string;
/** Delete the saved PAT. Returns false when nothing was saved. */
export declare function deleteAgentToken(env?: NodeJS.ProcessEnv): {
    removed: boolean;
    path: string;
};
