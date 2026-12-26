/** Environment variable holding an Agent API token (PAT or site access token). */
export declare const AGENT_TOKEN_ENV = "WJX_TOKEN";
/** Optional override for the file written by `wjx agent login`. */
export declare const AGENT_TOKEN_PATH_ENV = "WJX_AGENT_TOKEN_PATH";
export declare const MAIN_ACCOUNT_SETUP = "\u4F01\u4E1A\u7248\u4E3B\u8D26\u53F7\u5EFA\u8BAE\u540C\u65F6\u914D\u7F6E AgentToken \u548C ApiKey\uFF08\u5FC5\u987B\u5C5E\u4E8E\u540C\u4E00\u4F01\u4E1A\uFF09\uFF0C\u53EA\u4F7F\u7528\u667A\u80FD\u4F53 API \u6216 OpenAPI \u65F6\u914D\u7F6E\u5BF9\u5E94\u7684\u4E00\u79CD\u5373\u53EF\u3002\u514D\u8D39\u7248\u3001\u4E13\u4E1A\u7248\u548C\u5B50\u8D26\u53F7\u53EA\u914D\u7F6E AgentToken\u3002";
export declare const SUB_ACCOUNT_LOGIN_HINT = "\u5B50\u8D26\u53F7\u5B8C\u6574\u767B\u5F55\u540D\u53EF\u542B qw$ \u524D\u7F00\u548C \u00A4\u4F01\u4E1A\u7F16\u53F7 \u540E\u7F00\u3002\u540E\u7F00\u662F\u4F01\u4E1A\u7F16\u53F7\uFF0C\u4E0D\u662F\u5BC6\u7801\uFF1B\u8BF7\u539F\u6837\u4FDD\u7559\u5B8C\u6574\u767B\u5F55\u540D\u3002";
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
/** Refuse a write or logout that would replace or remove the other credential. */
export declare function assertSeparateCredentialFiles(env?: NodeJS.ProcessEnv): void;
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
