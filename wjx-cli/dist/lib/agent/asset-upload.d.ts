import { type AgentExecuteOptions } from "./client.js";
import { type AgentEnvelope } from "./envelope.js";
import { type AgentManifest } from "./manifest.js";
/**
 * File upload for `wjx agent asset upload` and the local MCP `asset_upload` tool.
 *
 * asset_upload only issues a direct-upload form: the file is POSTed to OSS with
 * the returned fields, then asset_upload_complete registers it. Images go to the
 * gallery (图库); video, audio and documents go to the media library (多媒体素材库);
 * experiment zips belong to one survey's experiment embed questions. The form
 * locks the content type and OSS checks the file part's Content-Type against it,
 * so the file part uses fields["Content-Type"]. An image's type is taken from the
 * file header (same rules as the server), not from the extension: a webp saved as
 * .jpg would otherwise be uploaded in full and rejected.
 */
export declare const MAX_IMAGE_BYTES: number;
export declare const MAX_EXPERIMENT_BYTES: number;
/** Online-sign documents: the same 20 MB as the web upload control (setonlinesign.js). */
export declare const MAX_ONLINE_SIGN_BYTES: number;
/** Largest size the API accepts for any purpose (media library files of enterprises on the large-file list). */
export declare const MAX_MEDIA_BYTES: number;
export declare const ASSET_PURPOSES: readonly string[];
export declare const EXPERIMENT_TYPES: readonly string[];
/** Content type of an experiment zip (the API locks the form to it). */
export declare const EXPERIMENT_CONTENT_TYPE = "application/x-zip-compressed";
export interface LocalAssetFile {
    fileName: string;
    /** image, video, audio, document or experiment */
    purpose: string;
    scene?: AssetUploadRequest["scene"];
    /** Image type by file header, the fixed zip type for experiments; undefined for media library files. */
    contentType?: string;
    size: number;
    path: string;
    /** Bytes to send instead of the file at path: an image signing document converted to PDF locally. */
    content?: Buffer;
}
/** What the caller asked for besides the file: purpose and, for an experiment zip, its survey and tool. */
export interface AssetUploadRequest {
    purpose?: string;
    scene?: string;
    surveyId?: string;
    experimentType?: string;
}
/** Image type by file header (Wjx.Bll AgentAssetService.Detect), or undefined. */
export declare function detectImageType(head: Uint8Array): string | undefined;
/** Normalize the purpose (absent means image, like the API). */
export declare function normalizeAssetPurpose(value: unknown): string;
/**
 * Check a local file for its purpose (exists, extension, size; image and zip headers).
 * Reads the first bytes only.
 */
export declare function inspectAssetFile(path: unknown, purposeValue?: unknown, scene?: string): LocalAssetFile;
/**
 * asset_upload arguments (a direct-upload application). Images send the header type;
 * media library files send purpose and size; an experiment zip also names its survey and tool.
 */
export declare function assetUploadArgs(file: LocalAssetFile, request?: AssetUploadRequest): Record<string, unknown>;
/** Dry-run view of asset_upload: the application itself plus how the file is sent afterwards. */
export declare function assetUploadPreview(args: Record<string, unknown>): Record<string, unknown>;
/**
 * Register an uploaded file. A failure keeps the upload_id in data with a next action to finish
 * later; a fresh idempotency key lets the client replay the call safely after a transport failure.
 */
export declare function completeAssetUpload(uploadId: string, manifest: AgentManifest, options: AgentExecuteOptions): Promise<AgentEnvelope>;
/**
 * After a successful asset_upload: POST the file to OSS with the returned form and call
 * asset_upload_complete. A response without a form is returned as is. Failures from here on
 * carry the upload_id: the application has already been counted against the daily quota.
 */
export declare function finishAssetUpload(envelope: AgentEnvelope, file: LocalAssetFile, manifest: AgentManifest, options: AgentExecuteOptions): Promise<AgentEnvelope>;
/**
 * Whole flow for the local MCP tool: inspect → asset_upload → direct upload → complete.
 * With upload_id only, finishes the registration of an earlier direct upload.
 */
export declare function uploadAssetFile(path: unknown, request: AssetUploadRequest, manifest: AgentManifest, options: AgentExecuteOptions, uploadId?: string): Promise<AgentEnvelope>;
