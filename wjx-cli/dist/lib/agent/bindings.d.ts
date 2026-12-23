import { type LocalAssetFile } from "./asset-upload.js";
import { type AgentExecuteOptions } from "./client.js";
import type { AgentEnvelope } from "./envelope.js";
import { type AgentManifest, type AgentOperationParams } from "./manifest.js";
declare const preparedAsset: unique symbol;
type CommandValues = Record<string, unknown> & {
    [preparedAsset]?: LocalAssetFile;
};
/**
 * Mapping from `wjx agent` commands to Agent API operations.
 *
 * `params` must equal the manifest `params` of the operation and `sources`
 * names the CLI argument (`<name>`) or option (`--flag`) feeding each
 * parameter; a contract test compares both with the bundled manifest and
 * the registered Commander options. `buildArgs` is pure apart from reading a
 * local input file: no credentials and no network.
 */
export interface AgentCommandBinding {
    command: string;
    operation: string;
    params: AgentOperationParams;
    sources: Readonly<Record<string, string>>;
    /** The command exposes --idempotency-key and auto-generates one when absent. */
    idempotencyKey: boolean;
    buildArgs: (values: CommandValues) => Record<string, unknown>;
    /**
     * Follow-up after a successful call (asset upload: a direct-upload form is
     * POSTed to OSS, then asset_upload_complete is called). Returns the envelope to print.
     */
    afterResult?: (envelope: AgentEnvelope, values: CommandValues, manifest: AgentManifest, options: AgentExecuteOptions) => Promise<AgentEnvelope>;
    prepareRequest?: (args: Record<string, unknown>, values: Record<string, unknown>, manifest: AgentManifest, options: AgentExecuteOptions) => Promise<Record<string, unknown> | AgentEnvelope>;
    /** Arguments shown by --dry-run instead of the real ones (homepage: the page is shown as its length; asset upload: adds the follow-up steps). */
    previewArgs?: (args: Record<string, unknown>) => Record<string, unknown>;
    /**
     * The formal call needs a confirm_token issued by its own dry_run, which a PAT caller's user confirms on
     * the wjx.cn page (survey_delete). Without --confirm-token the command previews, shows the link and waits
     * in a terminal, or returns the link and token. Must match the manifest body having confirm_token on an
     * operation that supports dry_run; publish gets confirm_token from a CONFIRMATION_REQUIRED reply instead
     * and only passes --confirm-token through.
     */
    browserConfirmation?: boolean;
}
/** Read the survey request file; its JSON object is sent as the request body unchanged. */
export declare function readSurveyRequestFile(value: unknown): Record<string, unknown>;
/**
 * Setting blocks accepted by survey_settings_update, in manifest order. The
 * contract test keeps this list equal to the manifest body parameters.
 */
export declare const SETTINGS_BLOCKS: readonly string[];
/**
 * Blocks accepted by survey_settings_get: the updatable blocks plus the two
 * read-only status blocks. The command help lists all of them, so a caller
 * does not have to guess a name the server rejects.
 */
export declare const SETTINGS_READ_BLOCKS: readonly string[];
/**
 * Read the settings request file: blocks to change plus an optional `if_match`
 * object, sent as the request body unchanged. The survey comes from the
 * command line; a different `survey_id` in the file is rejected.
 */
export declare function readSettingsRequestFile(value: unknown, surveyId: string): Record<string, unknown>;
/**
 * Read the content edit file: either the operations array itself or
 * {"operations": [...]}. The version comes from --if-match, not the file.
 */
export declare function readContentOperationsFile(value: unknown): unknown[];
/** Read a local HTML page (--file) for an AI homepage; the whole file is sent as html_content. */
export declare function readHtmlFile(value: unknown): string;
/**
 * Blocks accepted by company_settings_update, in manifest order. The contract
 * test keeps this list equal to the manifest body parameters.
 */
export declare const COMPANY_SETTINGS_BLOCKS: readonly string[];
/** Read the company settings file: the blocks to change, sent unchanged. The version comes from --if-match. */
export declare function readCompanySettingsFile(value: unknown): Record<string, unknown>;
export declare const AGENT_COMMAND_BINDINGS: readonly AgentCommandBinding[];
export declare function findAgentCommandBinding(command: string): AgentCommandBinding | undefined;
/** Options (long flags) and positional argument names registered on a Commander command. */
export interface AgentCommandSurface {
    options: readonly string[];
    arguments: readonly string[];
}
/**
 * Report every disagreement between the manifest, the command bindings, the
 * registered Commander surface and the CLI risk metadata. Empty means aligned.
 */
export declare function findAgentBindingDrift(manifest: AgentManifest, surfaceOf: (command: string) => AgentCommandSurface | undefined, bindings?: readonly AgentCommandBinding[]): string[];
export {};
