import { type WjxCredentials } from "wjx-api-sdk";
/** Validate the exact PAT supplied by the caller before trusting or saving it. */
export declare function checkPersonalToken(token: string): Promise<{
    account: AgentAccount;
    scope_names: string[];
    scopes: string[];
    expires_at: string | null;
    missing_scopes: {
        scope: string;
        name: string;
        commands: string[];
    }[];
}>;
export interface AgentAccount {
    plan?: string;
    is_sub_account?: boolean;
    /** The company behind the token, 0 for a personal account. Older servers omit it. */
    company_id?: number;
    openapi_key_allowed?: boolean;
}
export declare function readCapabilities(token: string, limits?: {
    timeoutMs?: number;
    maxRetries?: number;
}): Promise<{
    account?: AgentAccount;
    token?: {
        scopes?: unknown;
        expires_at?: string;
    };
} | null>;
/** Routing uses the server's identity, including for site tokens supplied via WJX_TOKEN. */
export declare function fetchAgentAccount(token: string): Promise<AgentAccount>;
/** One read with the key. Only the server knows which company a key belongs to. */
export declare function probeApiKey(credentials: WjxCredentials): Promise<void>;
/**
 * A token and the configured ApiKey must belong to the same company. The saved token serves every
 * profile, so it is compared with the key used by default, never with a profile named in the command.
 * Reject a known mismatch or a token explicitly rejected by the Agent API. An inconclusive check
 * (e.g. an old key the edition no longer accepts) is only a warning.
 * `readAccount` runs only when a key is configured.
 */
export declare function checkConfiguredKey(readAccount: () => Promise<AgentAccount> | AgentAccount, { saving, replacingKey }?: {
    saving?: boolean;
    replacingKey?: string;
}): Promise<string | undefined>;
export declare function checkAgentToken(token: string): Promise<{
    account: AgentAccount;
    scope_names: string[];
    scopes: string[];
    expires_at: string | null;
    missing_scopes: {
        scope: string;
        name: string;
        commands: string[];
    }[];
}>;
