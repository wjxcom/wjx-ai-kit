import { type OutputOpts } from "../output.js";
import type { RuntimeStreams } from "../runtime/streams.js";
import { type AgentEnvelope } from "./envelope.js";
type Fields = Record<string, unknown>;
/** Cross-check an explicit JSONL title after an OpenAPI write. Never replay the update. */
export declare function checkAgentSurveyTitle(surveyId: string, title: string): Promise<string | undefined>;
/** The same eligibility predicate selects the PAT channel and the OpenAPI migration hint. */
export declare function legacyReplacement(command: string, input: Fields): string | undefined;
interface Execution {
    command: string;
    input: Fields;
    token?: string;
    siteBaseUrl?: string;
    options: OutputOpts & {
        dryRun?: boolean;
        nonInteractive?: boolean;
        yes?: boolean;
    };
    streams: RuntimeStreams;
    canSwitch: (rejected: AgentEnvelope) => Promise<boolean>;
    confirm: (request?: {
        outward?: boolean;
        afterPreview?: boolean;
        requireFresh?: boolean;
    }) => Promise<unknown>;
}
export declare function executeLegacyAgent({ command, input, options, token, siteBaseUrl, streams, confirm, canSwitch }: Execution): Promise<void | "openapi">;
export {};
