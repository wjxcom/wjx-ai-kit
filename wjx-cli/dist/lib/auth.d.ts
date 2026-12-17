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
export declare function inspectApiKey(globalOpts: CredentialOptions): {
    profile: ResolvedProfile;
    credentials?: WjxCredentials;
    source?: string;
};
/** Guard OpenAPI-only commands as well as raw API calls. A supplied key is not proof of the Agent user's role. */
export declare function getCredentials(globalOpts: CredentialOptions, supplied?: WjxCredentials): Promise<WjxCredentials>;
export {};
