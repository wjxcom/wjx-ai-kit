import type { WjxCredentials } from "wjx-api-sdk";
import type { ResolvedProfile } from "./profiles.js";
export interface CredentialProvider {
    get(profile: ResolvedProfile, identity: "user" | "bot" | "unknown"): WjxCredentials;
}
/** No default key was configured; a missing named tenant credential is a hard error. */
export declare class MissingDefaultApiKey extends Error {
}
export declare class EnvCredentialProvider implements CredentialProvider {
    private readonly env;
    constructor(env?: NodeJS.ProcessEnv);
    get(profile: ResolvedProfile): WjxCredentials;
}
export declare function getCredentialProvider(): CredentialProvider;
export declare function setCredentialProvider(next: CredentialProvider): void;
