type Fields = Record<string, unknown>;
export declare function parseRuleRemovals(logic: unknown): string[] | undefined;
export declare function removalPlan(statements: string[], before?: Fields): {
    operations: Fields[];
    matches(after: Fields): boolean;
};
export {};
