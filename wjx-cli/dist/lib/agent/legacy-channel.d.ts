import type { Command } from "commander";
import type { WjxCredentials } from "wjx-api-sdk";
import { type CommandMetadata } from "../command-metadata.js";
import type { RuntimeContext } from "../runtime/context.js";
interface LegacyRoute {
    handled?: boolean;
    credentials?: WjxCredentials;
    warning?: string;
    channel?: "openapi";
    switched?: boolean;
}
export declare function routeLegacyCommand(metadata: CommandMetadata, input: Record<string, unknown>, options: ReturnType<Command["opts"]>, context: RuntimeContext): Promise<LegacyRoute>;
export {};
