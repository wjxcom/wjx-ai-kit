import type { AgentEnvelope } from "./envelope.js";
import type { AgentFetch } from "./manifest.js";
/** Image type by file header (Wjx.Bll AgentAssetService.Detect), or undefined. */
export declare function detectImageType(head: Uint8Array): string | undefined;
/** Registration and anonymous access are independent. Preserve the API result even if the CDN is down. */
export declare function checkGalleryImage(operation: string, envelope: AgentEnvelope, fetchImpl: AgentFetch, timeoutMs: number): Promise<AgentEnvelope | {
    data: {
        asset: {
            url_status: string;
            url_http_status?: undefined;
        } | {
            url_status: string;
            url_http_status: number;
        };
        assets?: unknown[];
    };
    ok: boolean;
    code: string;
    message?: string;
    write_state?: string;
    retryable?: boolean;
    retry_after_seconds?: number;
    previews?: import("./envelope.js").AgentPreview[];
    errors?: unknown[];
    warnings?: unknown[];
    next_actions?: import("./envelope.js").AgentNextAction[];
    request_id?: string;
    error_id?: string;
}>;
