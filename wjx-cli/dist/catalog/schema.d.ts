export declare function schemaFor(query: string): {
    replacedBy?: string | undefined;
    id: string;
    command: string | undefined;
    service: "default" | "subuser" | "user-system" | "contacts";
    action: string;
    input: Record<string, unknown>;
    response: Record<string, unknown>;
    risk: import("../lib/runtime/risk.js").RiskLevel;
    identities: ("unknown" | "user" | "bot")[];
    pagination: Record<string, unknown> | null;
};
