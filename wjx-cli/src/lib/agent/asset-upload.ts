import { openSync, readSync, closeSync, openAsBlob, readFileSync, statSync } from "node:fs";
import { basename, extname } from "node:path";
import { randomUUID } from "node:crypto";
import { AgentInputError, executeAgentOperation, type AgentExecuteOptions } from "./client.js";
import { localEnvelope, type AgentEnvelope, type AgentNextAction } from "./envelope.js";
import { findAgentOperation, type AgentFetch, type AgentManifest } from "./manifest.js";
import { ImagePdfError, imageToPdf } from "./image-pdf.js";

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

export const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
export const MAX_EXPERIMENT_BYTES = 50 * 1024 * 1024;
/** Online-sign documents: the same 20 MB as the web upload control (setonlinesign.js). */
export const MAX_ONLINE_SIGN_BYTES = 20 * 1024 * 1024;
/** Largest size the API accepts for any purpose (media library files of enterprises on the large-file list). */
export const MAX_MEDIA_BYTES = 5000 * 1024 * 1024;

export const ASSET_PURPOSES: readonly string[] = Object.freeze(["image", "video", "audio", "document", "experiment", "online_sign"]);
export const EXPERIMENT_TYPES: readonly string[] = Object.freeze(["jsPsych", "PsychoPy"]);
/** Content type of an experiment zip (the API locks the form to it). */
export const EXPERIMENT_CONTENT_TYPE = "application/x-zip-compressed";

const EXTENSIONS: Readonly<Record<string, readonly string[]>> = Object.freeze({
  image: [".png", ".jpg", ".jpeg", ".gif", ".webp"],
  video: [".mp4", ".avi", ".mov", ".wmv"],
  audio: [".mp3"],
  document: [".pdf", ".doc", ".docx", ".xls", ".xlsx", ".ppt", ".pptx", ".txt"],
  experiment: [".zip"],
  online_sign: [".pdf", ".doc", ".docx", ".jpg", ".jpeg", ".png"],
});
const PURPOSE_LABELS: Readonly<Record<string, string>> = Object.freeze({
  image: "图片", video: "视频", audio: "音频", document: "文档", experiment: "实验文件", online_sign: "签署文件",
});
const HEAD_BYTES = 16;
/** The direct-upload form expires 10 minutes after it is issued. */
const DIRECT_UPLOAD_MAX_MS = 9 * 60 * 1000;
/** Slowest upload rate budgeted for (bytes per second), on top of the API timeout. */
const DIRECT_UPLOAD_MIN_RATE = 64 * 1024;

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
export function detectImageType(head: Uint8Array): string | undefined {
  const ascii = (start: number, text: string) => [...text].every((ch, i) => head[start + i] === ch.charCodeAt(0));
  if (head.length >= 8 && head[0] === 0x89 && ascii(1, "PNG") && head[4] === 0x0d && head[5] === 0x0a && head[6] === 0x1a && head[7] === 0x0a) return "image/png";
  if (head.length >= 6 && ascii(0, "GIF8") && (head[4] === 0x37 || head[4] === 0x39) && head[5] === 0x61) return "image/gif";
  if (head.length >= 3 && head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) return "image/jpeg";
  if (head.length >= 12 && ascii(0, "RIFF") && ascii(8, "WEBP")) return "image/webp";
  return undefined;
}

function readHead(file: string): Buffer {
  const fd = openSync(file, "r");
  try {
    const head = Buffer.alloc(HEAD_BYTES);
    const read = readSync(fd, head, 0, HEAD_BYTES, 0);
    return head.subarray(0, read);
  } finally {
    closeSync(fd);
  }
}

function megabytes(size: number): string {
  return (size / 1024 / 1024).toFixed(2);
}

/** Normalize the purpose (absent means image, like the API). */
export function normalizeAssetPurpose(value: unknown): string {
  if (value === undefined || value === null || (typeof value === "string" && !value.trim())) return "image";
  const purpose = typeof value === "string" ? value.trim().toLowerCase() : "";
  if (!ASSET_PURPOSES.includes(purpose)) throw new AgentInputError(`purpose（--purpose）只能是 ${ASSET_PURPOSES.join("、")}`);
  return purpose;
}

/**
 * Check a local file for its purpose (exists, extension, size; image and zip headers).
 * Reads the first bytes only.
 */
export function inspectAssetFile(path: unknown, purposeValue?: unknown, scene?: string): LocalAssetFile {
  if (scene !== undefined && scene !== "media_library" && scene !== "survey_responses_import" && scene !== "ai_theme_css") {
    throw new AgentInputError("--scene 只能是 media_library、survey_responses_import 或 ai_theme_css");
  }
  if (scene === "survey_responses_import" || scene === "ai_theme_css") {
    const theme = scene === "ai_theme_css";
    const label = theme ? "外观主题文件" : "答卷导入文件";
    if (purposeValue !== undefined && (theme || purposeValue !== "document")) {
      throw new AgentInputError(theme ? "scene=ai_theme_css 时不要写 purpose" : "scene=survey_responses_import 时 purpose 只能省略或写 document");
    }
    if (typeof path !== "string" || !path.trim()) throw new AgentInputError(`缺少${label}`);
    const file = path.trim();
    const extension = extname(file).toLowerCase();
    const extensions = theme ? [".css"] : [".xlsx", ".xls", ".csv"];
    if (!extensions.includes(extension)) throw new AgentInputError(`${label}只能是 ${theme ? "css" : "xlsx、xls 或 csv"}`);
    let size: number;
    try { const stat = statSync(file); if (!stat.isFile()) throw new Error(); size = stat.size; }
    catch { throw new AgentInputError(`无法读取文件：${file}`); }
    const maxSize = theme ? 200 * 1024 : 4 * 1024 * 1024;
    if (size <= 0 || size > maxSize) throw new AgentInputError(`${label}必须大于 0 且不超过 ${theme ? "200 KB" : "4 MB"}`);
    return { fileName: basename(file), purpose: "document", size, path: file, scene };
  }
  const purpose = normalizeAssetPurpose(purposeValue);
  const label = PURPOSE_LABELS[purpose];
  if (typeof path !== "string" || !path.trim()) throw new AgentInputError(`缺少要上传的${label}文件路径`);
  const file = path.trim();
  const extension = extname(file).toLowerCase();
  const allowed = EXTENSIONS[purpose];
  if (!allowed.includes(extension)) {
    const other = ASSET_PURPOSES.find((item) => item !== "image" && EXTENSIONS[item].includes(extension));
    const hint = purpose === "image" && other ? `；${PURPOSE_LABELS[other]}要写 --purpose ${other}` : "";
    throw new AgentInputError(`${label}只能是 ${allowed.map((item) => item.slice(1)).join("、")} 文件${hint}`);
  }
  let size: number;
  let head: Buffer;
  try {
    const stat = statSync(file);
    if (!stat.isFile()) throw new AgentInputError(`不是文件：${file}`);
    size = stat.size;
    head = size > 0 && (purpose === "image" || purpose === "experiment") ? readHead(file) : Buffer.alloc(0);
  } catch (error) {
    if (error instanceof AgentInputError) throw error;
    throw new AgentInputError(`无法读取文件：${file}`);
  }
  if (size <= 0) throw new AgentInputError(`文件是空的：${file}`);
  if (purpose === "image") {
    if (size > MAX_IMAGE_BYTES) throw new AgentInputError(`图片不能超过 10 MB（这个文件 ${megabytes(size)} MB）`);
    const contentType = detectImageType(head);
    if (!contentType) throw new AgentInputError(`文件内容不是 png、jpg、gif、webp 图片（按文件头判断）：${file}`);
    return { fileName: basename(file), purpose, contentType, size, path: file };
  }
  if (purpose === "experiment") {
    if (size > MAX_EXPERIMENT_BYTES) throw new AgentInputError(`实验文件不能超过 50 MB（这个文件 ${megabytes(size)} MB）`);
    if (!(head.length >= 4 && head[0] === 0x50 && head[1] === 0x4b && head[2] === 0x03 && head[3] === 0x04)) {
      throw new AgentInputError(`文件内容不是 zip 压缩包（按文件头判断）：${file}`);
    }
    return { fileName: basename(file), purpose, contentType: EXPERIMENT_CONTENT_TYPE, size, path: file };
  }
  if (purpose === "online_sign") {
    if (size > MAX_ONLINE_SIGN_BYTES) throw new AgentInputError(`签署文件不能超过 20 MB（这个文件 ${megabytes(size)} MB）`);
    if (extension === ".jpg" || extension === ".jpeg" || extension === ".png") {
      // The API takes no images: like the web upload page (pdf-lib in the browser), convert to a one-page PDF
      // the size of the image here. Word is converted by the API when the upload completes.
      let pdf: Buffer;
      try {
        pdf = imageToPdf(readFileSync(file));
      } catch (error) {
        if (error instanceof ImagePdfError) throw new AgentInputError(`${file} 转成 PDF 失败：${error.message}`);
        throw new AgentInputError(`无法读取文件：${file}`);
      }
      if (pdf.length > MAX_ONLINE_SIGN_BYTES) throw new AgentInputError(`图片转成的 PDF 超过 20 MB（${megabytes(pdf.length)} MB），请压缩图片后再上传`);
      const base = basename(file);
      return { fileName: base.slice(0, base.length - extension.length) + ".pdf", purpose, size: pdf.length, path: file, content: pdf };
    }
    return { fileName: basename(file), purpose, size, path: file };
  }
  // The per-account limits (video and audio 500 MB, documents 20 MB, more on the large-file list) are the API's.
  if (size > MAX_MEDIA_BYTES) throw new AgentInputError(`${label}不能超过 5000 MB（这个文件 ${megabytes(size)} MB）`);
  return { fileName: basename(file), purpose, size, path: file };
}

function optionalText(value: unknown, name: string): string | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "string") throw new AgentInputError(`${name} 必须是字符串`);
  return value.trim() || undefined;
}

/**
 * asset_upload arguments (a direct-upload application). Images send the header type;
 * media library files send purpose and size; an experiment zip also names its survey and tool.
 */
export function assetUploadArgs(file: LocalAssetFile, request: AssetUploadRequest = {}): Record<string, unknown> {
  const scene = request.scene ?? file.scene;
  return { ...assetUploadBody(file, request), ...(scene ? { scene } : {}) };
}

function assetUploadBody(file: LocalAssetFile, request: AssetUploadRequest): Record<string, unknown> {
  const surveyId = optionalText(request.surveyId, "survey_id（--survey-id）");
  const experimentTypeText = optionalText(request.experimentType, "experiment_type（--experiment-type）");
  if ((request.scene ?? file.scene) === "ai_theme_css") {
    if (!surveyId) throw new AgentInputError("外观主题文件必须写 survey_id（--survey-id）：要设置外观的问卷编号");
    if (experimentTypeText !== undefined) throw new AgentInputError("experiment_type（--experiment-type）只用于实验文件（purpose 为 experiment）");
    return { survey_id: surveyId, file_name: file.fileName, size: file.size };
  }
  if (file.purpose === "online_sign") {
    if (experimentTypeText !== undefined) throw new AgentInputError("experiment_type（--experiment-type）只用于实验文件（purpose 为 experiment）");
    if (!surveyId) throw new AgentInputError("签署文件必须写 survey_id（--survey-id）：在线签署题所在的问卷编号");
    return { purpose: "online_sign", survey_id: surveyId, file_name: file.fileName, size: file.size };
  }
  if (file.purpose !== "experiment") {
    if (surveyId !== undefined || experimentTypeText !== undefined) {
      throw new AgentInputError("survey_id（--survey-id）只用于实验文件与签署文件，experiment_type（--experiment-type）只用于实验文件");
    }
    if (file.purpose === "image") {
      // purpose is left out unless the caller wrote it: image is the API default.
      const explicit = request.purpose !== undefined && request.purpose !== null && String(request.purpose).trim() !== "";
      return { file_name: file.fileName, content_type: file.contentType, size: file.size, ...(explicit ? { purpose: "image" } : {}) };
    }
    return { purpose: file.purpose, file_name: file.fileName, size: file.size };
  }
  if (!surveyId) throw new AgentInputError("实验文件必须写 survey_id（--survey-id）：实验嵌入题所在的问卷编号");
  const experimentType = EXPERIMENT_TYPES.find((item) => item.toLowerCase() === experimentTypeText?.toLowerCase());
  if (!experimentType) throw new AgentInputError(`实验文件必须写 experiment_type（--experiment-type）：${EXPERIMENT_TYPES.join(" 或 ")}`);
  return { purpose: "experiment", survey_id: surveyId, experiment_type: experimentType, file_name: file.fileName, size: file.size };
}

/** Dry-run view of asset_upload: the application itself plus how the file is sent afterwards. */
export function assetUploadPreview(args: Record<string, unknown>): Record<string, unknown> {
  return {
    ...args,
    note: "实际执行时：申请直传 → 把文件按回包的表单 POST 到 OSS（文件段的 Content-Type 用表单字段 Content-Type）→ 调用 asset_upload_complete 登记",
  };
}

interface UploadForm {
  upload_id: string;
  host: string;
  fields: Record<string, string>;
}

function uploadForm(envelope: AgentEnvelope): UploadForm | undefined {
  if (envelope.ok !== true || !envelope.data || typeof envelope.data !== "object") return undefined;
  const upload = (envelope.data as Record<string, unknown>).upload as Partial<UploadForm> | undefined;
  if (!upload || typeof upload.upload_id !== "string" || typeof upload.host !== "string" || !upload.fields || typeof upload.fields !== "object") {
    return undefined;
  }
  return upload as UploadForm;
}

/** How to finish the registration later with the same upload_id (CLI command or local MCP tool). */
function completeAction(uploadId: string, hint: string): AgentNextAction {
  return {
    type: "retry",
    hint: `${hint}（15 分钟内有效）：命令行用 wjx agent asset complete ${uploadId}；MCP 用 asset_upload 只写 upload_id。`,
  };
}

/** OSS error XML: keep only <Code> and <RequestId> (no signature details). */
function ossErrorDetail(text: string): Record<string, string> {
  const detail: Record<string, string> = {};
  const code = /<Code>([^<]{1,64})<\/Code>/.exec(text);
  const requestId = /<RequestId>([^<]{1,64})<\/RequestId>/.exec(text);
  if (code) detail.oss_code = code[1];
  if (requestId) detail.oss_request_id = requestId[1];
  return detail;
}

/**
 * Register an uploaded file. A failure keeps the upload_id in data with a next action to finish
 * later; a fresh idempotency key lets the client replay the call safely after a transport failure.
 */
export async function completeAssetUpload(uploadId: string, manifest: AgentManifest, options: AgentExecuteOptions): Promise<AgentEnvelope> {
  const complete = findAgentOperation(manifest, "asset_upload_complete");
  if (!complete) {
    return localEnvelope({
      code: "CLIENT_ERROR",
      message: "内置 manifest 缺少操作 asset_upload_complete，文件已传到 OSS 但还没有登记。",
      writeState: "not_written",
      data: { upload_id: uploadId },
      nextActions: [completeAction(uploadId, "升级 wjx-cli 后用同一个 upload_id 完成登记")],
    });
  }
  const result = await executeAgentOperation(complete, { upload_id: uploadId }, { ...options, idempotencyKey: randomUUID() });
  const envelope = result.envelope;
  if (envelope.ok === true) return envelope;
  const data = envelope.data && typeof envelope.data === "object" && !Array.isArray(envelope.data)
    ? { ...(envelope.data as Record<string, unknown>), upload_id: uploadId }
    : { upload_id: uploadId };
  const nextActions = Array.isArray(envelope.next_actions) ? [...envelope.next_actions] : [];
  if (envelope.code !== "ASSET_UPLOAD_EXPIRED" && envelope.code !== "ASSET_INVALID") {
    nextActions.unshift(completeAction(uploadId, "用同一个 upload_id 再完成登记，已登记的会直接返回"));
  }
  return { ...envelope, data, next_actions: nextActions };
}

/**
 * After a successful asset_upload: POST the file to OSS with the returned form and call
 * asset_upload_complete. A response without a form is returned as is. Failures from here on
 * carry the upload_id: the application has already been counted against the daily quota.
 */
export async function finishAssetUpload(
  envelope: AgentEnvelope,
  file: LocalAssetFile,
  manifest: AgentManifest,
  options: AgentExecuteOptions,
): Promise<AgentEnvelope> {
  const form = uploadForm(envelope);
  if (!form) return envelope;
  const fieldType = form.fields["Content-Type"];
  // OSS checks the file part's Content-Type against the policy: it must equal the form field.
  const contentType = typeof fieldType === "string" && fieldType ? fieldType : file.contentType ?? "application/octet-stream";
  let content: Blob;
  try {
    // File-backed: a media library file can be hundreds of MB and is not read into memory.
    content = file.content ? new Blob([new Uint8Array(file.content)], { type: contentType }) : await openAsBlob(file.path, { type: contentType });
  } catch {
    return localEnvelope({
      code: "REQUEST_INVALID",
      message: `直传已申请，但读取本机文件失败（${file.path}），没有登记任何文件。`,
      writeState: "not_written",
      data: { upload_id: form.upload_id },
      nextActions: [{ type: "fix_input", hint: "确认文件可读后重新上传这个文件（会重新申请直传）。" }],
    });
  }
  const body = new FormData();
  for (const [name, value] of Object.entries(form.fields)) body.append(name, String(value));
  // OSS PostObject reads the file from the last form field.
  body.append("file", content, file.fileName);
  const fetchImpl = options.fetchImpl ?? (fetch as AgentFetch);
  const timeoutMs = Math.min(DIRECT_UPLOAD_MAX_MS, (options.timeoutMs ?? 65_000) + Math.ceil(file.size / DIRECT_UPLOAD_MIN_RATE) * 1000);
  const label = PURPOSE_LABELS[file.purpose] ?? "文件";
  let status = 0;
  let detail: Record<string, string> = {};
  let timedOut = false;
  try {
    const response = await fetchImpl(form.host, { method: "POST", body, signal: AbortSignal.timeout(timeoutMs) });
    status = response.status;
    const text = await response.text();
    if (status < 200 || status >= 300) detail = ossErrorDetail(text);
  } catch (error) {
    timedOut = error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError");
  }
  if (timedOut) {
    // OSS may have received the whole file before the timeout: try to register first.
    return localEnvelope({
      code: "NETWORK_ERROR",
      message: `${label}直传到 OSS 超时，文件可能已经传上去了，还没有登记。`,
      writeState: "not_written",
      retryable: true,
      data: { upload_id: form.upload_id },
      nextActions: [
        completeAction(form.upload_id, `先用同一个 upload_id 完成登记；返回 ASSET_NOT_UPLOADED 再重新上传这个${label}`),
      ],
    });
  }
  if (status < 200 || status >= 300) {
    return localEnvelope({
      code: "SERVICE_UNAVAILABLE",
      message: status === 0
        ? `${label}直传到 OSS 时网络失败，没有登记任何文件。`
        : `${label}直传到 OSS 失败（HTTP ${status}${detail.oss_code ? "，" + detail.oss_code : ""}），没有登记任何文件。`,
      writeState: "not_written",
      retryable: true,
      data: { upload_id: form.upload_id, ...(status ? { oss_status: String(status) } : {}), ...detail },
      nextActions: [{ type: "retry", hint: `稍后重新上传这个${label}（会重新申请直传；不要带上次的幂等键）` }],
    });
  }
  return completeAssetUpload(form.upload_id, manifest, options);
}

/**
 * Whole flow for the local MCP tool: inspect → asset_upload → direct upload → complete.
 * With upload_id only, finishes the registration of an earlier direct upload.
 */
export async function uploadAssetFile(
  path: unknown,
  request: AssetUploadRequest,
  manifest: AgentManifest,
  options: AgentExecuteOptions,
  uploadId?: string,
): Promise<AgentEnvelope> {
  if (uploadId) return completeAssetUpload(uploadId, manifest, options);
  const file = inspectAssetFile(path, request.purpose, request.scene);
  const args = assetUploadArgs(file, request);
  const upload = findAgentOperation(manifest, "asset_upload");
  if (!upload) throw new Error("manifest 缺少操作 asset_upload");
  const result = await executeAgentOperation(upload, args, options);
  return finishAssetUpload(result.envelope, file, manifest, options);
}
