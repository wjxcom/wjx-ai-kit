import { chmodSync, readFileSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, relative } from "node:path";
import { getConfigPath } from "../config.js";
import { CliError } from "../errors.js";
import { resolveProfile } from "../profiles.js";

/** Environment variable holding an Agent API token (PAT or site access token). */
export const AGENT_TOKEN_ENV = "WJX_TOKEN";
/** Optional override for the file written by `wjx agent login`. */
export const AGENT_TOKEN_PATH_ENV = "WJX_AGENT_TOKEN_PATH";

export const MAIN_ACCOUNT_SETUP = "企业版主账号建议同时配置 AgentToken 和 ApiKey（必须属于同一企业），只使用智能体 API 或 OpenAPI 时配置对应的一种即可。免费版、专业版和子账号只配置 AgentToken。";

export const SUB_ACCOUNT_LOGIN_HINT = "子账号完整登录名可含 qw$ 前缀和 ¤企业编号 后缀。后缀是企业编号，不是密码；请原样保留完整登录名。";

const SCOPE_NAMES = new Map([
  ["account:read", "查看账号能力和 AI 点数余额"],
  ["account:settings", "管理个人账号设置"],
  ["points:read", "查看 AI 点数用量和交易明细"],
  ["survey:read", "查看问卷"],
  ["survey:write", "创建和编辑问卷"],
  ["survey:publish", "发布和暂停问卷"],
  ["survey:settings", "管理问卷设置"],
  ["survey:delete", "删除问卷"],
  ["survey:delegate", "代子账号创建问卷"],
  ["report:read", "查看统计报表"],
  ["response:export", "导出答卷数据"],
  ["company:settings", "管理企业统一设置"],
]);

export function scopeName(scope: string): string {
  return SCOPE_NAMES.get(scope) ?? scope;
}

/** Use the configured website for the user-facing link only. The API endpoint is independent. */
export function agentTokenSetup(options: { env?: NodeJS.ProcessEnv; profile?: string; baseUrl?: string; scope?: string } = {}) {
  const site = options.baseUrl ?? resolveProfile({ env: options.env, profile: options.profile }).baseUrl;
  const parsed = site && URL.canParse(site) ? new URL(site) : undefined;
  const origin = parsed && ["https:", "http:"].includes(parsed.protocol) ? parsed.origin : "https://www.wjx.cn";
  const url = origin + "/NewWjx/manage/AgentTokens.aspx";
  const permission = options.scope === "account:read" ? "查询账号能力和 AI 点数余额只需默认包含的 account:read"
    : options.scope ? `请勾选“${scopeName(options.scope)}”（${options.scope}）` : "按用途选择权限，账号能力和 AI 点数余额使用默认包含的 account:read，点数用量和交易明细需要 points:read";
  const hint = `首次使用智能体 API，请在 ${url} 创建个人访问令牌（AgentToken / PAT）。${permission}。`
    + "在本机终端运行 wjx agent login，粘贴令牌后按回车，再用 wjx agent capabilities 验证。请勿将令牌发到聊天中。"
    + "自动化环境可设置 WJX_TOKEN。子账号只使用自己的 AgentToken。";
  return { url, hint };
}

export const PAT_PREFIX = "wjx_pat_";
export const PAT_RANDOM_LENGTH = 43;
export const PAT_CHECKSUM_LENGTH = 6;
const BASE62 = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";

let crcTable: Uint32Array | undefined;

function crc32(text: string): number {
  if (!crcTable) {
    crcTable = new Uint32Array(256);
    for (let i = 0; i < 256; i += 1) {
      let c = i;
      for (let k = 0; k < 8; k += 1) c = (c & 1) !== 0 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1;
      crcTable[i] = c >>> 0;
    }
  }
  let crc = 0xFFFFFFFF;
  for (const byte of Buffer.from(text, "ascii")) crc = crcTable[(crc ^ byte) & 0xFF] ^ (crc >>> 8);
  return (crc ^ 0xFFFFFFFF) >>> 0;
}

/** PAT checksum: CRC32 of prefix + random part, base62, left-padded to 6 characters. */
export function patChecksum(body: string): string {
  let value = crc32(body);
  const chars: string[] = [];
  for (let i = 0; i < PAT_CHECKSUM_LENGTH; i += 1) {
    chars.unshift(BASE62[value % 62]);
    value = Math.floor(value / 62);
  }
  return chars.join("");
}

/** Return a reason when the value is not a well-formed PAT; never echoes the value. */
export function personalAccessTokenProblem(token: string): string | undefined {
  const expectedLength = PAT_PREFIX.length + PAT_RANDOM_LENGTH + PAT_CHECKSUM_LENGTH;
  if (!token.startsWith(PAT_PREFIX)) return `令牌必须以 ${PAT_PREFIX} 开头`;
  if (token.length !== expectedLength) return `令牌长度应为 ${expectedLength} 个字符，实际为 ${token.length} 个`;
  if (!/^[0-9A-Za-z]+$/.test(token.slice(PAT_PREFIX.length))) return `${PAT_PREFIX} 之后只能是字母和数字`;
  const body = token.slice(0, PAT_PREFIX.length + PAT_RANDOM_LENGTH);
  if (patChecksum(body) !== token.slice(body.length)) return "令牌校验码不正确，请确认复制完整";
  return undefined;
}

export function getAgentTokenPath(env: NodeJS.ProcessEnv = process.env): string {
  const configured = env[AGENT_TOKEN_PATH_ENV]?.trim();
  return configured || join(homedir(), ".wjx-agent-token");
}

/** Refuse a write or logout that would replace or remove the other credential. */
export function assertSeparateCredentialFiles(env: NodeJS.ProcessEnv = process.env): void {
  if (relative(getConfigPath(env), getAgentTokenPath(env)) === "") {
    throw new CliError("INPUT_ERROR", "WJX_CONFIG_PATH 和 WJX_AGENT_TOKEN_PATH 必须指向不同文件。");
  }
}

export type AgentTokenResolution =
  | { token: string; source: "env" | "file" }
  | { token?: undefined; source: "missing" | "invalid-file" | "unreadable-file"; path: string };

/** A configured token file needs attention; absence alone permits offline previews. */
export function savedTokenProblem(credential: AgentTokenResolution): string | undefined {
  if (credential.source === "unreadable-file") return "无法读取个人访问令牌文件；请检查 WJX_AGENT_TOKEN_PATH 和文件读取权限，或设置 WJX_TOKEN。";
  if (credential.source === "invalid-file") return "个人访问令牌文件格式无效。请运行 wjx init --token <pat> 重新保存，或设置 WJX_TOKEN。";
  return undefined;
}

/** `WJX_TOKEN` wins over the saved PAT. The OpenAPI ApiKey is never consulted. */
export function resolveAgentToken(env: NodeJS.ProcessEnv = process.env): AgentTokenResolution {
  const fromEnv = env[AGENT_TOKEN_ENV]?.trim();
  if (fromEnv) return { token: fromEnv, source: "env" };
  const path = getAgentTokenPath(env);
  let raw: string;
  try {
    raw = readFileSync(path, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return { source: "missing", path };
    return { source: "unreadable-file", path };
  }
  try {
    const parsed = JSON.parse(raw) as { token?: unknown } | null;
    const token = typeof parsed?.token === "string" ? parsed.token.trim() : "";
    if (token) return { token, source: "file" };
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error;
  }
  return { source: "invalid-file", path };
}

/** Persist the PAT with the same atomic, owner-only write used for ~/.wjxrc. */
export function saveAgentToken(token: string, env: NodeJS.ProcessEnv = process.env): string {
  assertSeparateCredentialFiles(env);
  const path = getAgentTokenPath(env);
  const temporaryPath = `${path}.${process.pid}.${Date.now()}.tmp`;
  try {
    writeFileSync(temporaryPath, `${JSON.stringify({ token }, null, 2)}\n`, { encoding: "utf8", mode: 0o600 });
    chmodSync(temporaryPath, 0o600);
    renameSync(temporaryPath, path);
  } catch (error) {
    try { unlinkSync(temporaryPath); } catch { /* preserve original error */ }
    throw error;
  }
  return path;
}

/** Delete the saved PAT. Returns false when nothing was saved. */
export function deleteAgentToken(env: NodeJS.ProcessEnv = process.env): { removed: boolean; path: string } {
  assertSeparateCredentialFiles(env);
  const path = getAgentTokenPath(env);
  try {
    unlinkSync(path);
    return { removed: true, path };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return { removed: false, path };
    throw error;
  }
}
