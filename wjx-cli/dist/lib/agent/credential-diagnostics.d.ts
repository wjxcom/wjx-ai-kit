/** Validate the exact PAT supplied by the caller before trusting or saving it. */
export declare function checkPersonalToken(token: string): Promise<{
    account: {
        plan?: string;
        is_sub_account?: boolean;
        openapi_key_allowed?: boolean;
    };
    scope_names: string[];
    scopes: string[];
    expires_at: string | null;
    missing_scopes: {
        scope: string;
        name: string;
        commands: string[];
    }[];
}>;
export declare function readCapabilities(token: string): Promise<{
    account?: {
        plan?: string;
        is_sub_account?: boolean;
        openapi_key_allowed?: boolean;
    };
    token?: {
        scopes?: unknown;
        expires_at?: string;
    };
} | null>;
/** Routing uses the server's identity, including for site tokens supplied via WJX_TOKEN. */
export declare function fetchAgentAccount(token: string): Promise<{
    plan?: string;
    is_sub_account?: boolean;
    openapi_key_allowed?: boolean;
}>;
export declare function checkAgentToken(token: string): Promise<{
    account: {
        plan?: string;
        is_sub_account?: boolean;
        openapi_key_allowed?: boolean;
    };
    scope_names: string[];
    scopes: string[];
    expires_at: string | null;
    missing_scopes: {
        scope: string;
        name: string;
        commands: string[];
    }[];
}>;
